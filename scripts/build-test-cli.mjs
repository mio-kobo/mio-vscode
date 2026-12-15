import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pin = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'core-source.json'), 'utf8'));
const externalRepo = process.env.MIO_TEST_REPO_ROOT;
const repoRoot = externalRepo ? path.resolve(externalRepo) : path.join(pluginRoot, '.mio-core');
const outputDirectory = path.join(pluginRoot, '.test-tmp');
const suffix = process.platform === 'win32' ? '.exe' : '';
const outputPath = path.join(outputDirectory, `mio${suffix}`);

function run(command, args, cwd = pluginRoot) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) { throw result.error; }
  if (result.status !== 0) { throw new Error(`${command} exited ${result.status}`); }
}

if (!/^[a-f0-9]{40}$/u.test(pin.commit)) { throw new Error('Core commit must be a full immutable SHA'); }
fs.mkdirSync(outputDirectory, { recursive: true });
fs.rmSync(path.join(outputDirectory, 'NO_CLI'), { force: true });
if (!externalRepo) {
  if (!fs.existsSync(repoRoot)) {
    run('git', ['init', repoRoot]);
    run('git', ['remote', 'add', 'origin', pin.repository], repoRoot);
  }
  run('git', ['remote', 'set-url', 'origin', pin.repository], repoRoot);
}
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
if (head.status !== 0 || head.stdout.trim() !== pin.commit) {
  if (externalRepo) { throw new Error(`Expected Mio commit ${pin.commit} at ${repoRoot}`); }
  run('git', ['fetch', '--depth=1', '--no-tags', 'origin', pin.commit], repoRoot);
  // This is a disposable test-only checkout.
  run('git', ['checkout', '--detach', pin.commit], repoRoot);
}
run(process.env.GO || 'go', ['build', '-o', outputPath, './cmd/mio'], repoRoot);
run(outputPath, ['version']);

// A native seed enables the v2.2 CLI smoke tests on a supported host. The
// reference binary remains the portable baseline for existing compiler tests.
if (process.env.MIO_TEST_NATIVE_SEED) {
  const seed = path.resolve(process.env.MIO_TEST_NATIVE_SEED);
  const native = path.join(outputDirectory, `mio-native${suffix}`);
  run(seed, ['build', 'selfhost/cli', '--bunko-root', path.join(repoRoot, 'bunko'), '-o', native], repoRoot);
  run(native, ['version']);
}
