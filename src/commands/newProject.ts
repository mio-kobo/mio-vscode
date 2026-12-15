import { writeFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import { t } from '../i18n';

export async function newProject(): Promise<void> {
  const folders = await vscode.window.showOpenDialog({
    canSelectFolders: true, canSelectFiles: false, canSelectMany: false,
    defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    openLabel: t('project.selectFolder'),
  });
  const folder = folders?.[0];
  if (!folder) { return; }
  if (folder.scheme !== 'file') { throw new Error(t('project.needsFileFolder')); }
  const template = await vscode.window.showQuickPick([
    { label: t('project.hello'), source: 'chant("Hello, Mio!");\n' },
    { label: t('project.function'), source: 'waza double(value: int64) -> int64 {\n    kaesu value * 2;\n}\n\nchant(double(21));\n' },
  ], { title: t('project.pickTemplate') });
  if (!template) { return; }
  const file = vscode.Uri.joinPath(folder, 'main.mio');
  try {
    await writeFile(file.fsPath, template.source, { flag: 'wx' });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new Error(t('project.fileExists', { file: file.fsPath }));
    }
    throw error;
  }
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
}
