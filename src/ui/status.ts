import * as vscode from 'vscode';
import type { MioCliService } from '../cli/cliService';
import type { ProcessRunner } from '../cli/processRunner';
import { mioVersion } from '../cli/releases';
import { t, type MessageKey } from '../i18n';
import type { MioLanguageServerState } from '../lsp/client';

const serverLabels: Record<MioLanguageServerState, MessageKey> = {
  starting: 'status.starting',
  ready: 'status.ready',
  disabled: 'status.disabled',
  failed: 'status.failed',
  stopped: 'status.stopped',
};

export class MioStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('mio.cliStatus', vscode.StatusBarAlignment.Left);
  private probe: { executable: string; version: Promise<string | undefined> } | undefined;
  private revision = 0;
  private disposed = false;

  constructor(private readonly cli: MioCliService, private readonly runner: ProcessRunner) {
    this.item.name = t('status.name');
    this.item.command = 'mio.showStatusMenu';
  }

  invalidate(): void {
    this.probe = undefined;
  }

  async update(state: MioLanguageServerState): Promise<void> {
    if (this.disposed) { return; }
    const revision = ++this.revision;
    const cli = await this.cli.resolve();
    if (this.disposed || revision !== this.revision) { return; }
    const label = cli.kind === 'found' ? t(serverLabels[state])
      : t(cli.kind === 'notFound' ? 'status.missing' : 'status.invalid');
    this.item.text = label;
    this.item.tooltip = cli.kind === 'found' ? `${label}\n${cli.executable}` : cli.message;
    this.item.show();
    if (cli.kind !== 'found' || state === 'starting' || !vscode.workspace.isTrusted) { return; }

    if (this.probe?.executable !== cli.executable) {
      this.probe = {
        executable: cli.executable,
        version: this.runner.run(cli.executable, ['version'], { timeoutMs: 5_000, maxOutputBytes: 8192 })
          .then(result => result.code === 0 && !result.timedOut && !result.cancelled && !result.truncated
            ? mioVersion(result.stdout) : undefined, () => undefined),
      };
    }
    const version = await this.probe.version;
    if (!this.disposed && revision === this.revision && version) {
      this.item.text = `${label} (v${version})`;
    }
  }

  async showMenu(): Promise<void> {
    const picked = await vscode.window.showQuickPick([
      { label: t('status.restart'), command: 'mio.restartLanguageServer' },
      { label: t('status.configure'), command: 'workbench.action.openSettings', args: ['mio.executablePath'] },
      { label: t('common.openOutput'), command: 'mio.openOutput' },
      { label: t('status.install'), command: 'mio.installCli' },
    ], { title: t('status.name') });
    if (picked) { await vscode.commands.executeCommand(picked.command, ...(picked.args ?? [])); }
  }

  dispose(): void {
    this.disposed = true;
    this.item.dispose();
  }
}
