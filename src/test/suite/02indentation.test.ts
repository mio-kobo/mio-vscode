import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';

const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

// Exercise the renderer's native typing, indentation, snippet and formatting paths.
async function command(name: string, args?: unknown): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
  await vscode.commands.executeCommand(name, args);
  await delay(100);
}

async function open(text = ''): Promise<vscode.TextEditor> {
  const document = await vscode.workspace.openTextDocument({ language: 'mio', content: text });
  const editor = await vscode.window.showTextDocument(document);
  if (document.eol !== vscode.EndOfLine.LF) {
    await editor.edit(edit => edit.setEndOfLine(vscode.EndOfLine.LF));
  }
  editor.options = { insertSpaces: true, tabSize: 4 };
  editor.selection = new vscode.Selection(document.positionAt(text.length), document.positionAt(text.length));
  await delay(100);
  return editor;
}

async function type(text: string): Promise<void> {
  await command('type', { text });
}

async function lines(editor: vscode.TextEditor, expected: string[]): Promise<void> {
  for (let i = 0; i < expected.length; i++) {
    const text = expected[i].trimStart();
    // Closing delimiters must pass through the single-character on-type path.
    if (/^[}\])]/u.test(text)) {
      await type(text[0]);
      if (text.length > 1) { await type(text.slice(1)); }
    } else { await type(text); }
    assert.equal(editor.document.lineAt(editor.selection.active.line).text, expected[i]);
    if (i < expected.length - 1) { await type('\n'); }
  }
  assert.equal(editor.document.getText(), expected.join('\n'));
}

suite('Native Mio indentation regression', () => {
  const restore: Array<() => Thenable<void>> = [];
  async function setting(section: string, key: string, value: unknown): Promise<void> {
    const config = vscode.workspace.getConfiguration(section, { languageId: 'mio' });
    const languageOverride = section === 'editor';
    const inspected = config.inspect(key);
    const old = languageOverride ? inspected?.globalLanguageValue : inspected?.globalValue;
    await config.update(key, value, vscode.ConfigurationTarget.Global, languageOverride);
    restore.push(() => config.update(key, old, vscode.ConfigurationTarget.Global, languageOverride));
  }

  suiteSetup(async () => {
    await vscode.extensions.getExtension('exmikupro.mio-language-support')!.activate();
  });
  setup(async () => {
    await setting('editor', 'autoIndent', 'full');
    await setting('editor', 'autoClosingBrackets', 'never');
    await setting('editor', 'formatOnType', true);
    await setting('editor', 'quickSuggestions', false);
    await setting('mio', 'editing.smartSnippets', true);
    await setting('mio', 'editing.autoInsertParentheses', true);
  });
  teardown(async () => {
    await command('leaveSnippet');
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    for (const reset of restore.reverse()) { await reset(); }
    restore.length = 0;
  });

  for (const semicolons of [false, true]) {
    test(`comma fields, nested structs and calls with semicolons ${semicolons}`, async () => {
      await setting('mio', 'editing.autoInsertSemicolon', semicolons);
      const editor = await open();
      await lines(editor, [
        'kaesu CliSpec {',
        '    long_name: long_name,',
        '    short_name: short_name,',
        '    takes_value: hai,',
        '    required: required,',
        '    nested: Options {',
        '        enabled: hai,',
        '        value: choose(',
        '            first,',
        '            second, // keep argument indentation',
        '        ),',
        '    },',
        '    final_value: value, // keep field indentation',
        '}',
      ]);
      assert.ok(!editor.document.getText().includes(';'), 'incomplete fields and calls must not receive semicolons');
    });
  }

  for (const [opening, closing] of [['{', '}'], ['(', ')'], ['[', ']']]) {
    test(`Enter indents after ${opening} and dedents before ${closing}`, async () => {
      await setting('mio', 'editing.autoInsertSemicolon', false);
      const editor = await open();
      await lines(editor, [opening, '    value,', '    next,', closing]);
      await type('\n');
      assert.equal(editor.selection.active.character, 0);
    });
  }

  test('smart snippet Tab and Shift+Tab preserve nested field indentation', async () => {
    await setting('mio', 'editing.autoInsertSemicolon', true);
    const editor = await open('kaesu CliSpec {\n    nested: Options {\n        size: choose(len');
    const completions = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider', editor.document.uri, editor.selection.active,
    );
    const candidate = completions.items.find(item => item.label === 'len' && item.detail === 'Mio smart snippet');
    assert.ok(candidate?.insertText instanceof vscode.SnippetString);
    assert.ok(candidate.range instanceof vscode.Range);
    editor.selection = new vscode.Selection(candidate.range.start, candidate.range.end);
    await delay(100);
    await command('editor.action.insertSnippet', { snippet: candidate.insertText.value });
    await type('values');
    await command('jumpToNextSnippetPlaceholder'); // Tab's native snippet command
    assert.equal(editor.document.lineAt(2).text, '        size: choose(len(values)');
    assert.equal(editor.selection.active.character, '        size: choose(len(values)'.length);
    await type(')');
    await type(',');
    await type('\n');
    assert.equal(editor.document.getText(), 'kaesu CliSpec {\n    nested: Options {\n        size: choose(len(values)),\n        ');
    assert.equal(editor.selection.active.character, 8);

    // A block snippet supplies both forward and backward navigable placeholders.
    await command('leaveSnippet');
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    const block = await open('moshi');
    const list = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider', block.document.uri, block.selection.active,
    );
    const moshi = list.items.find(item => item.label === 'moshi' && item.detail === 'Mio smart snippet')!;
    assert.ok(moshi.insertText instanceof vscode.SnippetString);
    block.selection = new vscode.Selection(0, 0, 0, 5);
    await delay(100);
    await command('editor.action.insertSnippet', { snippet: moshi.insertText.value });
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(block.selection.active.character, 4);
    await command('jumpToPrevSnippetPlaceholder'); // Shift+Tab
    assert.equal(block.document.getText(block.selection), 'condition');
    await command('jumpToNextSnippetPlaceholder');
    await type('chant(42)');
    await type('\n');
    assert.equal(block.document.lineAt(1).text, '    chant(42);');
    assert.equal(block.selection.active.character, 4);
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(block.selection.active.character, 1);
    assert.equal(block.document.lineAt(block.selection.active.line).text, '}');
  });
});
