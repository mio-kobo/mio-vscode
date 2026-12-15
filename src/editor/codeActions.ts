import * as vscode from 'vscode';
import { t } from '../i18n';
import { scan } from './context';
import { missingTokenFix } from './quickFix';

export class MioCodeActions implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [
    vscode.CodeActionKind.QuickFix,
    vscode.CodeActionKind.SourceOrganizeImports,
  ];

  constructor(private readonly hasNativeOrganizeImports: () => boolean) {}

  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    if ((!context.only || context.only.contains(vscode.CodeActionKind.QuickFix)) && context.diagnostics.length) {
      const text = document.getText();
      for (const diagnostic of context.diagnostics) {
        if (diagnostic.severity !== vscode.DiagnosticSeverity.Error ||
            !document.validateRange(diagnostic.range).isEqual(diagnostic.range)) { continue; }
        const fix = missingTokenFix(text, {
          source: diagnostic.source,
          code: typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code,
          message: diagnostic.message,
          start: document.offsetAt(diagnostic.range.start),
          end: document.offsetAt(diagnostic.range.end),
        });
        if (!fix) { continue; }
        const action = new vscode.CodeAction(t('actions.insertToken', { token: fix.text.trim() }), vscode.CodeActionKind.QuickFix);
        action.diagnostics = [diagnostic];
        action.edit = new vscode.WorkspaceEdit();
        action.edit.insert(document.uri, document.positionAt(fix.offset), fix.text);
        actions.push(action);
      }
    }

    const organize = vscode.CodeActionKind.SourceOrganizeImports;
    if (context.only?.contains(organize) && !this.hasNativeOrganizeImports()) {
      const edits = importEdits(document);
      if (edits.length) {
        const action = new vscode.CodeAction(t('actions.organizeImports'), organize);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.set(document.uri, edits);
        actions.push(action);
      }
    }
    return actions;
  }
}

function importEdits(document: vscode.TextDocument): vscode.TextEdit[] {
  const edits: vscode.TextEdit[] = [];
  let group: { line: vscode.TextLine; module: string }[] = [];
  const flush = (): void => {
    const sorted = [...group].sort((a, b) => a.module < b.module ? -1 : Number(a.module > b.module));
    for (const [index, entry] of group.entries()) {
      if (entry.line.text !== sorted[index].line.text) {
        edits.push(vscode.TextEdit.replace(entry.line.range, sorted[index].line.text));
      }
    }
    group = [];
  };
  const masked = scan(document.getText()).code.split('\n');
  let precedingComment = false;
  for (let index = 0; index < document.lineCount; index++) {
    const line = document.lineAt(index);
    const match = /^yobu[ \t]+"([^"\\]+)";[ \t]*$/u.exec(line.text);
    if (match && /^yobu[ \t]+0 +;/u.test(masked[index])) {
      if (!precedingComment) { group.push({ line, module: match[1] }); }
      precedingComment = false;
    } else {
      flush();
      // A header comment may describe the import immediately following it.
      precedingComment = !masked[index].trim() && Boolean(line.text.trim());
      if (masked[index].trim() && !/^yobu\b/u.test(masked[index])) { break; }
    }
  }
  flush();
  return edits;
}
