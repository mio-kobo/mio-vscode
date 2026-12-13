import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const configuration = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../language-configuration.json'), 'utf8'));
const increase = new RegExp(configuration.indentationRules.increaseIndentPattern);
const decrease = new RegExp(configuration.indentationRules.decreaseIndentPattern);

suite('Mio indentation configuration', () => {
  for (const line of ['    long_name: long_name,', '    short_name: short_name,', '    takes_value: hai,', '    required: required,', '        value,', '    },', '    ),', '    ],', '    field: value, // trailing comment', '    field: value,   ']) {
    test(`preserves indentation after ${JSON.stringify(line)}`, () => {
      assert.equal(increase.test(line), false);
    });
  }
  for (const bracket of ['{', '(', '[']) {
    for (const suffix of ['', '   ', ' // trailing comment']) {
      test(`indents after ${JSON.stringify(bracket + suffix)}`, () => {
        assert.equal(increase.test('    expression ' + bracket + suffix), true);
      });
    }
    test(`ignores comment-only ${bracket}`, () => {
      assert.equal(increase.test('// ' + bracket), false);
      assert.equal(increase.test('    /* ' + bracket), false);
    });
  }
  for (const closing of ['}', ')', ']', '},', '),', '],', 'sore {']) {
    test(`dedents before ${closing}`, () => {
      assert.equal(decrease.test('    ' + closing), true);
    });
  }
});
