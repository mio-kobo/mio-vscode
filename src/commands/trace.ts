import * as fs from 'node:fs/promises';
import * as vscode from 'vscode';
import { t } from '../i18n';

export const traceActions = ['inspect', 'stats', 'gc', 'scheduler', 'check'] as const;

export async function traceStamp(file: string | undefined): Promise<string | undefined> {
  if (!file) { return undefined; }
  return fs.stat(file, { bigint: true }).then(
    stat => stat.isFile() ? `${stat.ino}:${stat.size}:${stat.mtimeNs}` : undefined,
    () => undefined,
  );
}

export async function offerTrace(file: string | undefined, before: string | undefined): Promise<void> {
  const after = await traceStamp(file);
  if (!file || !after || after === before) { return; }
  const inspect = t('trace.view');
  const picked = await vscode.window.showInformationMessage(t('trace.generated', { file }), inspect);
  if (picked === inspect) { await vscode.commands.executeCommand('mio.trace.stats', vscode.Uri.file(file)); }
}
