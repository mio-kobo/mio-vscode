import * as assert from 'node:assert/strict';
import {
  applyOffsetEdits,
  buildShortNameMap,
  diffImports,
  extractExportedSymbols,
  planYobuEdits,
  singleImportInsertEdit,
  type AutoImportIndex,
} from '../../editor/autoImport';
import { embeddedModules } from '../../editor/moduleCatalog';

const baseIndex: AutoImportIndex = { modules: embeddedModules };

suite('Auto-import and prune yobu', () => {
  test('auto-imports unique kiso/* modules and sorts alphabetically', () => {
    const source = [
      'waza main() -> unit {',
      '    kaku s = string.contains("abc", "b");',
      '    kaku v = json.parse("{}");',
      '    chant(s);',
      '    chant(v);',
      '}',
      '',
    ].join('\n');

    const plan = planYobuEdits(source, baseIndex);
    assert.deepEqual(plan.added, ['kiso/encoding/json', 'kiso/string']);
    assert.deepEqual(plan.removed, []);
    assert.deepEqual(plan.ambiguous, []);

    const next = applyOffsetEdits(source, plan.edits);
    assert.equal(next, [
      'yobu "kiso/encoding/json";',
      'yobu "kiso/string";',
      'waza main() -> unit {',
      '    kaku s = string.contains("abc", "b");',
      '    kaku v = json.parse("{}");',
      '    chant(s);',
      '    chant(v);',
      '}',
      '',
    ].join('\n'));

    // 幂等性：再次执行不应产生任何编辑
    const second = planYobuEdits(next, baseIndex);
    assert.deepEqual(second.edits, []);
    assert.deepEqual(second.added, []);
    assert.deepEqual(second.removed, []);
  });

  test('ignores module-like text inside comments and strings', () => {
    const source = [
      '// json.parse("{}")',
      '/* math.abs(-1) */',
      'waza main() -> unit {',
      '    kaku msg = "string.contains(\'a\', \'b\')";',
      '    chant(msg);',
      '}',
      '',
    ].join('\n');

    const plan = planYobuEdits(source, baseIndex);
    assert.deepEqual(plan.edits, []);
    assert.deepEqual(plan.added, []);
    assert.deepEqual(plan.missing, []);
  });

  test('does not trigger on locally declared variables, parameters, or structs', () => {
    const source = [
      'awase string { value: int64 }',
      'waza demo(os: int64) -> unit {',
      '    kaku math = os;',
      '    chant(math.abs);',
      '    chant(os.getenv);',
      '    chant(string.value);',
      '}',
      '',
    ].join('\n');

    const plan = planYobuEdits(source, baseIndex);
    assert.deepEqual(plan.added, []);
    assert.deepEqual(plan.missing, []);
  });

  test('does not auto-insert when short name is ambiguous and exposes all candidates for QuickFix', () => {
    const index: AutoImportIndex = {
      modules: ['kiso/alpha/util', 'kiso/beta/util', 'kiso/math'],
    };
    const source = [
      'waza main() -> unit {',
      '    chant(util.format(1));',
      '    chant(math.abs(-2));',
      '}',
      '',
    ].join('\n');

    const plan = planYobuEdits(source, index);
    assert.deepEqual(plan.added, ['kiso/math']);
    assert.equal(plan.ambiguous.length, 1);
    assert.equal(plan.ambiguous[0].name, 'util');
    assert.deepEqual(plan.ambiguous[0].candidates, ['kiso/alpha/util', 'kiso/beta/util']);

    const next = applyOffsetEdits(source, plan.edits);
    assert.ok(next.startsWith('yobu "kiso/math";\n'));
    assert.ok(!next.includes('kiso/alpha/util'));
    assert.ok(!next.includes('kiso/beta/util'));
  });

  test('uses exported symbol index to disambiguate colliding module names', () => {
    const exports = new Map<string, Set<string>>([
      ['kiso/alpha/util', new Set(['alpha_only'])],
      ['kiso/beta/util', new Set(['beta_only'])],
    ]);
    const index: AutoImportIndex = {
      modules: ['kiso/alpha/util', 'kiso/beta/util'],
      exports,
    };
    const source = 'waza main() -> unit { chant(util.beta_only()); }\n';
    const plan = planYobuEdits(source, index);
    assert.deepEqual(plan.added, ['kiso/beta/util']);
    assert.deepEqual(plan.ambiguous, []);
  });

  test('prunes unused kiso/* imports, deduplicates, and preserves comment-protected and unknown local imports', () => {
    const source = [
      'yobu "kiso/string";',
      'yobu "kiso/os";',
      'yobu "kiso/os";',
      'yobu "local/side_effect";',
      '// keep for future use',
      'yobu "kiso/math";',
      '',
      'waza main() -> unit {',
      '    chant(os.getenv("HOME"));',
      '    chant(json.parse("{}"));',
      '}',
      '',
    ].join('\n');

    const plan = planYobuEdits(source, baseIndex);
    assert.deepEqual(plan.added, ['kiso/encoding/json']);
    assert.deepEqual(plan.removed, ['kiso/string', 'kiso/os']);

    const next = applyOffsetEdits(source, plan.edits);
    assert.equal(next, [
      'yobu "kiso/encoding/json";',
      'yobu "kiso/os";',
      'yobu "local/side_effect";',
      '// keep for future use',
      'yobu "kiso/math";',
      '',
      'waza main() -> unit {',
      '    chant(os.getenv("HOME"));',
      '    chant(json.parse("{}"));',
      '}',
      '',
    ].join('\n'));

    // 幂等性
    const second = planYobuEdits(next, baseIndex);
    assert.deepEqual(second.edits, []);
  });

  test('preserves CRLF line endings when organizing imports', () => {
    const source = 'yobu "kiso/string";\r\nwaza main() -> unit { chant(json.parse("{}")); }\r\n';
    const plan = planYobuEdits(source, baseIndex);
    const next = applyOffsetEdits(source, plan.edits);
    assert.equal(next, 'yobu "kiso/encoding/json";\r\nwaza main() -> unit { chant(json.parse("{}")); }\r\n');
  });

  test('singleImportInsertEdit inserts in alphabetical position', () => {
    const source = 'yobu "kiso/math";\nyobu "kiso/string";\nwaza main() -> unit {}\n';
    const edit = singleImportInsertEdit(source, 'kiso/os');
    assert.ok(edit);
    const next = applyOffsetEdits(source, [edit]);
    assert.equal(next, 'yobu "kiso/math";\nyobu "kiso/os";\nyobu "kiso/string";\nwaza main() -> unit {}\n');
  });

  test('diffImports counts added and removed yobu entries accurately', () => {
    const before = 'yobu "kiso/math";\nyobu "kiso/string";\nwaza main() -> unit {}\n';
    const after = 'yobu "kiso/encoding/json";\nyobu "kiso/os";\nyobu "kiso/string";\nwaza main() -> unit {}\n';
    assert.deepEqual(diffImports(before, after), { added: 2, removed: 1 });
  });

  test('filters invalid short names like backup files and extracts koukai exports', () => {
    const map = buildShortNameMap(embeddedModules);
    assert.equal(map.has('tcp.before-patch'), false);
    assert.deepEqual(map.get('json'), ['kiso/encoding/json']);

    const symbols = extractExportedSymbols([
      '// koukai waza commented_out() -> unit {}',
      'kaku s = "koukai waza in_string() -> unit {}";',
      'koukai waza parse(s: string) -> int64 { kaesu 0; }',
      'koukai teisu VERSION = 1;',
      'koukai awase Value { raw: string }',
    ].join('\n'));
    assert.deepEqual([...symbols].sort(), ['VERSION', 'Value', 'parse']);
  });
});
