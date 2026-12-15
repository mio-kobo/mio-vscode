import { createHash } from 'node:crypto';

export const RELEASE_REPO = 'mio-kobo/mio';
export const RELEASE_TAG = /^v(\d+\.\d+\.\d+(?:-[\da-z]+(?:[.-][\da-z]+)*)?)$/iu;

interface Asset {
  name: string;
  url: string;
  digest: string | undefined;
}

export interface CliRelease {
  tag: string;
  archive: Asset;
  checksums: Asset | undefined;
}

export function releaseTarget(platform: NodeJS.Platform, arch: string): string | undefined {
  const cpu = arch === 'x64' ? 'amd64' : arch;
  if (cpu !== 'arm64' && cpu !== 'amd64') { return undefined; }
  if (platform === 'darwin' || platform === 'linux') { return `${platform}-${cpu}`; }
  return platform === 'win32' ? `windows-${cpu}` : undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function selectCliReleases(payload: unknown, target: string): CliRelease[] {
  if (!Array.isArray(payload)) { throw new Error('Invalid GitHub release list'); }
  const releases: CliRelease[] = [];
  for (const release of payload) {
    if (!record(release) || release.draft !== false || typeof release.tag_name !== 'string' ||
        !Array.isArray(release.assets)) { continue; }
    const assets: unknown[] = release.assets;
    const tag = release.tag_name;
    const version = RELEASE_TAG.exec(tag)?.[1];
    if (!version) { continue; }
    const asset = (name: string): Asset | undefined => {
      const url = `https://github.com/${RELEASE_REPO}/releases/download/${tag}/${name}`;
      const matches = assets.filter((value: unknown): value is Record<string, unknown> =>
        record(value) && value.name === name && value.browser_download_url === url);
      if (matches.length !== 1) { return undefined; }
      const digest = typeof matches[0].digest === 'string'
        ? /^sha256:([a-f\d]{64})$/iu.exec(matches[0].digest)?.[1] : undefined;
      return { name, url, digest };
    };
    const archive = asset(`mio-${version}-${target}-full.${target.startsWith('windows-') ? 'zip' : 'tar.gz'}`);
    const checksums = asset('SHA256SUMS');
    if (archive && (archive.digest || checksums)) { releases.push({ tag, archive, checksums }); }
  }
  return releases;
}

export function checksumForAsset(contents: string, asset: string): string | undefined {
  const matches = contents.split(/\r?\n/u)
    .map(line => /^([a-f\d]{64})[ \t]+\*?([^\s]+)$/iu.exec(line))
    .filter(match => match?.[2] === asset);
  return matches.length === 1 ? matches[0]?.[1].toLowerCase() : undefined;
}

export function verifySha256(data: Buffer, expected: string | undefined): boolean {
  return expected !== undefined && createHash('sha256').update(data).digest('hex') === expected.toLowerCase();
}

export function mioVersion(output: string): string | undefined {
  return /^mio\s+v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?=\s|$)/iu.exec(output.trim())?.[1];
}
