import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pluginRootPath, runMio } from './mioCli';

suite('Mio v2.2 native CLI', function () {
  this.timeout(30_000);
  const native = process.env.MIO_TEST_NATIVE_CLI || path.join(
    pluginRootPath(), '.test-tmp', process.platform === 'win32' ? 'mio-native.exe' : 'mio-native',
  );
  setup(function () {
    if (process.env.MIO_TEST_NATIVE_CLI) {
      assert.ok(fs.existsSync(native), `Missing requested native CLI: ${native}`);
    } else if (!fs.existsSync(native)) {
      this.skip();
    }
  });

  test('formats a source file and runs multiple test packages with -j', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mio-native-test-'));
    try {
      const source = path.join(root, 'format.mio');
      fs.writeFileSync(source, 'chant( 42 );\n');
      const formatted = runMio(native, ['fmt', source, '--lang=ja-JP'], { cwd: root });
      assert.equal(formatted.status, 0, formatted.stderr);
      assert.equal(fs.readFileSync(source, 'utf8'), 'chant(42);\n');
      for (const name of ['first', 'second']) {
        const directory = path.join(root, name);
        fs.mkdirSync(directory);
        fs.writeFileSync(path.join(directory, 'example_test.mio'), 'waza test_ok() -> unit {}\n');
      }
      const result = runMio(native, ['test', './...', '-j', '2', '--format=json'], { cwd: root });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).packages.length, 2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('records a Darwin ARM64 program and reads all trace reports', function () {
    if (process.platform !== 'darwin' || process.arch !== 'arm64') { this.skip(); }
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mio-trace-test-'));
    try {
      fs.writeFileSync(path.join(root, 'main.mio'), 'chant(42);\n');
      const run = runMio(native, ['run', 'main.mio', '--record=output trace.mttd', '--lang=zh-CN'], { cwd: root });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /^42$/mu);
      for (const action of ['inspect', 'stats', 'gc', 'scheduler', 'check']) {
        const result = runMio(native, ['trace', action, 'output trace.mttd'], { cwd: root });
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /status=complete/u);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
