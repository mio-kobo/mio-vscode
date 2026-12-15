import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { list } from 'tar';
import AdmZip from 'adm-zip';

const MAX_UNPACKED = 128 * 1024 * 1024;
const decompress = promisify(gunzip);

interface ArchiveFile {
  name: string;
  data: Buffer;
}

export async function unpackRelease(data: Buffer, archiveName: string, destination: string): Promise<string> {
  const zip = archiveName.endsWith('.zip');
  const root = archiveName.slice(0, zip ? -4 : -7);
  const files = zip ? zipFiles(data) : await tarFiles(data);
  const seen = new Set<string>();
  for (const { name } of files) {
    const parts = name.split('/');
    const key = name.toLowerCase();
    if (parts.length < 2 || parts[0] !== root || seen.has(key) ||
        parts.some(part => !/^[\w.-]+$/u.test(part) || /^[.]|[.]$/u.test(part) ||
          /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(part))) {
      throw new Error(`Invalid archive member: ${name}`);
    }
    seen.add(key);
  }
  const executable = `${root}/bin/${zip ? 'mio.exe' : 'mio'}`;
  if (!files.some(entry => entry.name === executable && entry.data.length > 0)) {
    throw new Error(`Archive is missing ${executable}`);
  }
  for (const file of files) {
    const target = path.join(destination, file.name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.data, { flag: 'wx', mode: file.name === executable ? 0o700 : 0o600 });
  }
  return path.join(destination, executable);
}

function zipFiles(data: Buffer): ArchiveFile[] {
  const entries = new AdmZip(data).getEntries();
  const files: ArchiveFile[] = [];
  let size = 0;
  for (const entry of entries) {
    const type = (entry.attr >>> 16) & 0o170000;
    if (entry.isDirectory || (type !== 0 && type !== 0o100000)) { throw new Error('Invalid ZIP member type'); }
    size += entry.header.size;
    if (size > MAX_UNPACKED || entries.length > 1024) { throw new Error('Archive exceeds extraction limit'); }
    files.push({ name: entry.entryName, data: entry.getData() });
  }
  return files;
}

async function tarFiles(data: Buffer): Promise<ArchiveFile[]> {
  const expanded = await decompress(data, { maxOutputLength: MAX_UNPACKED });
  return new Promise((resolve, reject) => {
    const files: ArchiveFile[] = [];
    const parser = list({
      strict: true,
      onReadEntry(entry) {
        if ((entry.type !== 'File' && entry.type !== 'OldFile') || files.length >= 1024) {
          reject(new Error(`Invalid TAR member: ${entry.path}`));
          return;
        }
        const chunks: Buffer[] = [];
        entry.on('data', (chunk: Buffer) => chunks.push(chunk));
        entry.on('end', () => files.push({ name: entry.path, data: Buffer.concat(chunks) }));
      },
    });
    parser.on('error', reject);
    parser.on('end', () => resolve(files));
    parser.end(expanded);
  });
}
