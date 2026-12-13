import * as assert from 'node:assert/strict';
import {
  formatDocumentSymbols,
  formatOutlineDetail,
  type OutlineRange,
  type OutlineSymbolLike,
} from '../../lsp/outlineFormatter';

function rangeAt(line: number, character = 0): OutlineRange {
  return {
    start: { line, character },
    end: { line, character: character + 1 },
  };
}

function makeSymbol(
  overrides: Partial<OutlineSymbolLike> & Pick<OutlineSymbolLike, 'name' | 'kind'>,
): OutlineSymbolLike {
  const range = overrides.range ?? rangeAt(0);
  return {
    name: overrides.name,
    detail: overrides.detail ?? '',
    kind: overrides.kind,
    range,
    selectionRange: overrides.selectionRange ?? range,
    children: overrides.children ?? [],
  };
}

suite('Scala-style outline formatter', () => {
  test('strips duplicated function names and formats Map signatures', () => {
    const fn = makeSymbol({
      name: 'lookup',
      detail: 'lookup(items: Map<string, int64>, key: string) -> int64?',
      kind: 11, // Function
      range: rangeAt(10),
      children: [
        makeSymbol({ name: 'items', detail: 'Map<string, int64>', kind: 12 }),
        makeSymbol({ name: 'key', detail: 'string', kind: 12 }),
      ],
    });
    const result = formatDocumentSymbols([fn]);
    assert.ok(result);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.detail, '(items: Map<string, int64>, key: string) -> int64?');
    assert.deepEqual(result[0]?.children, []);
  });

  test('prefixes variable, constant, and struct Map field types with ": "', () => {
    const box = makeSymbol({
      name: 'Box',
      detail: 'Box<K, V>',
      kind: 22, // Struct
      range: rangeAt(2),
      children: [
        makeSymbol({ name: 'entries', detail: 'Map[K, V]', kind: 7, range: rangeAt(3) }),
        makeSymbol({ name: 'count', detail: 'int64', kind: 7, range: rangeAt(4) }),
      ],
    });
    const globalMap = makeSymbol({
      name: 'cache',
      detail: 'Map<string, int64>',
      kind: 12, // Variable
      range: rangeAt(6),
    });
    const leakedTypeParam = makeSymbol({
      name: 'K',
      detail: '',
      kind: 25, // TypeParameter
      range: rangeAt(2),
    });
    const result = formatDocumentSymbols([globalMap, leakedTypeParam, box]);
    assert.ok(result);
    assert.deepEqual(result.map((s) => s.name), ['Box', 'cache']);
    assert.equal(result[0]?.detail, '<K, V>');
    assert.equal(result[0]?.children[0]?.detail, ': Map<K, V>');
    assert.equal(result[0]?.children[1]?.detail, ': int64');
    assert.equal(result[1]?.detail, ': Map<string, int64>');
  });

  test('cleans redundant Enum.Variant detail while preserving payload types', () => {
    const color = makeSymbol({
      name: 'Option',
      detail: 'Option<T>',
      kind: 9, // Enum
      children: [
        makeSymbol({ name: 'Some', detail: '(T)', kind: 21 }),
        makeSymbol({ name: 'None', detail: 'Option.None', kind: 21 }),
      ],
    });
    const result = formatDocumentSymbols([color]);
    assert.ok(result);
    assert.equal(result[0]?.detail, '<T>');
    assert.equal(result[0]?.children[0]?.detail, '(T)');
    assert.equal(result[0]?.children[1]?.detail, '');
  });

  test('does not double-prefix already formatted ": Type" details', () => {
    assert.equal(
      formatOutlineDetail({ name: 'm', detail: ': Map<string, int64>', kind: 12 }),
      ': Map<string, int64>',
    );
  });
});
