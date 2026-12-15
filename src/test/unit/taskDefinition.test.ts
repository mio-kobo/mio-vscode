import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { executionOptions, jobsArguments, localeArguments } from '../../cli/commandOptions';
import { taskArguments } from '../../cli/taskDefinition';

suite('Mio task arguments', () => {
  test('generates the four task forms and keeps filenames in one argument', () => {
    for (const command of ['check', 'run', 'build']) {
      assert.deepEqual(taskArguments(command, undefined), [command, 'main.mio']);
    }
    assert.deepEqual(taskArguments('test', undefined), ['test', '.']);
    assert.deepEqual(taskArguments('run', 'source files/program.mio'), ['run', 'source files/program.mio']);
    assert.equal(taskArguments('test', '--run=.*'), undefined);
    assert.equal(taskArguments('exec', undefined), undefined);
  });

  test('emits recording, parallel, and locale flags', () => {
    const cwd = path.resolve('workspace');
    const output = path.join(cwd, 'a b.mttd');
    assert.deepEqual(executionOptions('run', { record: 'a b.mttd', gcStress: true }, cwd, 'darwin-arm64'), {
      args: ['--gc-stress', `--record=${output}`], trace: output,
    });
    assert.deepEqual(executionOptions('run', { recordMemory: true }, cwd, 'darwin-arm64')?.args, ['--record-memory']);
    assert.equal(executionOptions('run', { record: true, recordMemory: true }, cwd, 'darwin-arm64'), undefined);
    assert.deepEqual(jobsArguments(4), ['-j', '4']);
    assert.deepEqual(jobsArguments(1), []);
    assert.deepEqual(localeArguments('zh-CN', 'ja-jp'), ['--lang=ja-JP']);
  });

  test('preserves repeatable native build options and output format', () => {
    const cwd = path.resolve('workspace');
    const options = executionOptions('build', {
      target: 'darwin-arm64', kind: 'dylib', export: ['f=api_f', 'g=api_g'],
      link: ['my lib.a'], libraryPath: ['lib'], library: ['m'],
      frameworkPath: ['Frameworks'], framework: ['CoreFoundation'], rpath: ['@loader_path'],
    }, cwd);
    assert.deepEqual(options?.args, [
      '--target', 'darwin-arm64', '--kind', 'dylib', '--export', 'f=api_f', '--export', 'g=api_g',
      '--link', 'my lib.a', '-L', 'lib', '-l', 'm', '-F', 'Frameworks',
      '-framework', 'CoreFoundation', '--rpath', '@loader_path',
    ]);
    assert.equal(options?.outputSuffix, '.dylib');
    assert.deepEqual(executionOptions('build', { shared: true, emit: 'object' }, cwd)?.args, ['--shared', '--emit=object']);
    assert.equal(executionOptions('build', { target: 'windows-arm64' }, cwd)?.outputSuffix, '.exe');
    assert.equal(executionOptions('build', { record: true, emit: 'mochi' }, cwd, 'darwin-arm64'), undefined);
  });
});
