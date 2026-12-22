import * as vscode from 'vscode';
import { t } from '../i18n';
import { type AutoImportIndex, planYobuEdits, singleImportInsertEdit } from './autoImport';
import { scan } from './context';
import { missingTokenFix } from './quickFix';

export const NOTIFY_IMPORT_CHANGES_COMMAND = 'mio.autoImport.notifyChanges';

export interface MioCodeActionsOptions {
  readonly getImportIndex?: () => AutoImportIndex;
}

export class MioCodeActions implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [
    vscode.CodeActionKind.QuickFix,
    vscode.CodeActionKind.SourceOrganizeImports,
  ];

  private readonly getImportIndex?: () => AutoImportIndex;

  constructor(
    private readonly hasNativeOrganizeImports: () => boolean,
    options: MioCodeActionsOptions = {},
  ) {
    this.getImportIndex = options.getImportIndex;
  }

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    const wantQuickFix = !context.only || context.only.contains(vscode.CodeActionKind.QuickFix);
    const text = wantQuickFix ? document.getText() : '';

    if (wantQuickFix && context.diagnostics.length) {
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

    const config = vscode.workspace.getConfiguration('mio', document.uri);
    const autoImportEnabled = config.get<boolean>('editing.autoImportYobu', true);
    const pruneUnused = config.get<boolean>('editing.pruneUnusedImports', true);
    const importIndex = this.getImportIndex?.();

    // QuickFix：光标或诊断落在未导入模块引用上时，提供一键补全 yobu（含多候选歧义列表）
    if (wantQuickFix && autoImportEnabled && importIndex) {
      const plan = planYobuEdits(text, importIndex, { autoImport: false, pruneUnused: false });
      const reqStart = document.offsetAt(range.start);
      const reqEnd = document.offsetAt(range.end);
      const seenCandidates = new Set<string>();
      for (const item of plan.missing) {
        const overlapsSelection = item.end >= reqStart && item.start <= reqEnd;
        const overlappingDiag = context.diagnostics.find(diag => {
          const dStart = document.offsetAt(diag.range.start);
          const dEnd = document.offsetAt(diag.range.end);
          return item.end >= dStart && item.start <= dEnd;
        });
        if (!overlapsSelection && !overlappingDiag) { continue; }
        for (const candidate of item.candidates) {
          if (seenCandidates.has(candidate)) { continue; }
          const edit = singleImportInsertEdit(text, candidate);
          if (!edit) { continue; }
          seenCandidates.add(candidate);
          const action = new vscode.CodeAction(
            t('actions.addImport', { module: candidate }),
            vscode.CodeActionKind.QuickFix,
          );
          if (overlappingDiag) { action.diagnostics = [overlappingDiag]; }
          action.isPreferred = item.candidates.length === 1;
          action.edit = new vscode.WorkspaceEdit();
          action.edit.insert(document.uri, document.positionAt(edit.start), edit.newText);
          actions.push(action);
        }
      }
    }

    // 尊重现有原生 LSP 边界：原生 LSP 支持 organizeImports 时不再重复产出。
    const organize = vscode.CodeActionKind.SourceOrganizeImports;
    if (context.only?.contains(organize) && !this.hasNativeOrganizeImports()) {
      if (autoImportEnabled && importIndex) {
        const plan = planYobuEdits(document.getText(), importIndex, {
          autoImport: true,
          pruneUnused,
          pruneScope: 'kiso',
        });
        if (plan.edits.length) {
          const action = new vscode.CodeAction(t('actions.organizeImports'), organize);
          action.edit = new vscode.WorkspaceEdit();
          action.edit.set(
            document.uri,
            plan.edits.map(edit => vscode.TextEdit.replace(
              new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)),
              edit.newText,
            )),
          );
          if (plan.added.length > 0 || plan.removed.length > 0) {
            action.command = {
              command: NOTIFY_IMPORT_CHANGES_COMMAND,
              title: t('actions.organizeImports'),
              arguments: [document.uri, plan.added.length, plan.removed.length],
            };
          }
          actions.push(action);
        }
      } else {
        const edits = importEdits(document);
        if (edits.length) {
          const action = new vscode.CodeAction(t('actions.organizeImports'), organize);
          action.edit = new vscode.WorkspaceEdit();
          action.edit.set(document.uri, edits);
          actions.push(action);
        }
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
