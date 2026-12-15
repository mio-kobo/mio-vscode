import * as assert from 'node:assert/strict';
import { missingTokenFix } from '../../editor/quickFix';

suite('Mio syntax Quick Fix', () => {
  test('inserts after a statement when the diagnostic points at the next token', () => {
    const text = 'chant(42)\nchant(43);\n';
    assert.deepEqual(missingTokenFix(text, {
      source: 'mio', code: 'E0101', message: "缺少 ';'\nhelp: 请在此处添加 ';'", start: 10, end: 15,
    }), { text: ';', offset: 9 });
  });

  test('inserts before the following semicolon or closes an open block at EOF', () => {
    const call = 'chant(42;\n';
    const block = 'waza x() -> unit {\r\n    chant(42);\r\n';
    assert.deepEqual(missingTokenFix(call, {
      source: 'mio', code: 'E0101', message: "缺少 ')'", start: 8, end: 9,
    }), { text: ')', offset: 8 });
    assert.deepEqual(missingTokenFix(block, {
      source: 'mio', code: 'E0101', message: "缺少 '}'", start: block.length, end: block.length,
    }), { text: '}\r\n', offset: block.length });
  });

  test('requires a complete statement for generic native syntax diagnostics', () => {
    const text = 'chant(42)\n';
    const diagnostic = { source: 'mio', code: 'E0101', message: 'invalid source syntax' };
    assert.deepEqual(missingTokenFix(text, { ...diagnostic, start: text.length, end: text.length }),
      { text: ';', offset: 9 });
    const call = 'chant(42;\n';
    assert.deepEqual(missingTokenFix(call, { ...diagnostic, start: 8, end: 9 }),
      { text: ')', offset: 8 });
    const block = 'waza example() -> unit {\n    chant(42);\n';
    assert.deepEqual(missingTokenFix(block, { ...diagnostic, start: block.length, end: block.length }),
      { text: '}\n', offset: block.length });
    const partial = 'chant(42';
    assert.equal(missingTokenFix(partial, { ...diagnostic, start: partial.length, end: partial.length }), undefined);
  });

  test('rejects ambiguous, foreign, and missing ranges', () => {
    const text = 'chant(42 extra;';
    const diagnostic = { source: 'mio', code: 'E0101', message: "缺少 ')'", start: 9, end: 14 };
    assert.equal(missingTokenFix(text, diagnostic), undefined);
    assert.equal(missingTokenFix(text, { ...diagnostic, start: 0, end: 0 }), undefined);
    assert.equal(missingTokenFix(text, { ...diagnostic, source: 'other', start: 14, end: 15 }), undefined);
    assert.equal(missingTokenFix(text, { ...diagnostic, start: 14, end: 15, message: "缺少 ')' or ']'" }), undefined);
  });
});
