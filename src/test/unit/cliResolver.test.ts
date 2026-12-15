import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveMioExecutable } from '../../cli/cliResolver';

const executableName = process.platform === 'win32' ? 'mio.exe' : 'mio';

function createExecutable(directory: string, name = executableName): string {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  fs.writeFileSync(file, '', 'utf8');
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o755);
  }
  return file;
}

suite('Mio CLI resolver', () => {
  let temporaryRoot: string;

  setup(() => {
    temporaryRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'mio cli 中文 日本語-'),
    );
  });

  teardown(() => {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });

  test('uses a configured path with spaces and non-ASCII characters', async () => {
    const directory = path.join(temporaryRoot, 'Mio CLI 中文 日本語');
    const file = createExecutable(directory);
    const resolution = await resolveMioExecutable({ configuredPath: file });
    assert.equal(resolution.kind, 'found');
    if (resolution.kind === 'found') {
      assert.equal(resolution.source, 'configured');
      assert.equal(resolution.executable, path.resolve(file));
    }
  });

  test('strips surrounding quotes from the configured path', async () => {
    const file = createExecutable(path.join(temporaryRoot, 'bin'));
    const resolution = await resolveMioExecutable({
      configuredPath: `"${file}"`,
    });
    assert.equal(resolution.kind, 'found');
  });

  test('reports a missing configured path', async () => {
    const resolution = await resolveMioExecutable({
      configuredPath: path.join(temporaryRoot, 'missing', executableName),
    });
    assert.equal(resolution.kind, 'invalid');
    if (resolution.kind === 'invalid') {
      assert.match(resolution.message, /does not exist/u);
    }
  });

  test('discovers the CLI from PATH', async () => {
    const bin = path.join(temporaryRoot, 'bin with spaces');
    const file = createExecutable(bin);
    const resolution = await resolveMioExecutable({
      envPath: [path.join(temporaryRoot, 'empty'), bin].join(path.delimiter),
    });
    assert.equal(resolution.kind, 'found');
    if (resolution.kind === 'found') {
      assert.equal(resolution.source, 'path');
      assert.equal(resolution.executable, path.resolve(file));
    }
  });

  test('returns notFound when PATH has no Mio CLI', async () => {
    const resolution = await resolveMioExecutable({
      envPath: path.join(temporaryRoot, 'empty'),
    });
    assert.equal(resolution.kind, 'notFound');
  });

  test('reports a non-executable CLI on Unix', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const bin = path.join(temporaryRoot, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    const file = path.join(bin, executableName);
    fs.writeFileSync(file, '', 'utf8');
    fs.chmodSync(file, 0o644);
    const resolution = await resolveMioExecutable({ envPath: bin });
    assert.equal(resolution.kind, 'invalid');
    if (resolution.kind === 'invalid') {
      assert.match(resolution.message, /not executable/u);
    }
  });

  test('expands a leading home directory', async () => {
    const home = path.join(temporaryRoot, 'home');
    createExecutable(home);
    const resolution = await resolveMioExecutable({
      configuredPath: `~/${executableName}`,
      homeDir: home,
    });
    assert.equal(resolution.kind, 'found');
  });

  test('rejects a directory configured as the CLI', async () => {
    const directory = path.join(temporaryRoot, 'bin');
    fs.mkdirSync(directory, { recursive: true });
    const resolution = await resolveMioExecutable({
      configuredPath: directory,
    });
    assert.equal(resolution.kind, 'invalid');
  });

  test('rejects Windows batch launchers', async () => {
    if (process.platform !== 'win32') {
      return;
    }
    const directory = path.join(temporaryRoot, 'bin');
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'mio.cmd');
    fs.writeFileSync(file, '@echo off\r\n', 'utf8');
    const resolution = await resolveMioExecutable({ configuredPath: file });
    assert.equal(resolution.kind, 'invalid');
    if (resolution.kind === 'invalid') {
      assert.match(resolution.message, /native executables/u);
    }
  });
  test('skips relative PATH entries without probing the working directory', async () => {
    const probes: string[] = [];
    const result = await resolveMioExecutable({
      envPath: ['.', 'tools', ''].join(path.delimiter),
      fileExists: file => { probes.push(file); return true; },
      isExecutable: () => true,
    });
    assert.deepEqual(probes, []);
    assert.equal(result.kind, 'notFound');
  });
});
