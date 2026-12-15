import * as vscode from 'vscode';
import { t } from '../i18n';
import {
  resolveMioExecutable,
  type CliResolution,
  type CliResolveOptions,
} from './cliResolver';

const CACHE_TTL_MS = 5_000;

export interface MioCliServiceOptions extends CliResolveOptions {
  cacheTtlMs?: number;
}

// 读取 mio.executablePath 并缓存短暂的 CLI 解析结果。
export class MioCliService implements vscode.Disposable {
  private readonly cache = new Map<string, { result: Promise<CliResolution>; expires: number }>();

  constructor(private readonly options: MioCliServiceOptions = {}) {}

  resolve(configuredPathOverride?: string): Promise<CliResolution> {
    const configuredPath = configuredPathOverride?.trim() || vscode.workspace
      .getConfiguration('mio')
      .get<string>('executablePath', '');
    const envPath = this.options.envPath ?? process.env.PATH ?? '';
    const key = `${configuredPath}\0${envPath}`;
    const cached = this.cache.get(key);
    this.cache.delete(key);
    if (cached && cached.expires > Date.now()) {
      this.cache.set(key, cached);
      return cached.result;
    }

    if (this.cache.size >= 16) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) { this.cache.delete(oldest.value); }
    }
    const result = resolveMioExecutable({ ...this.options, configuredPath, envPath });
    const entry = { result, expires: Infinity };
    this.cache.set(key, entry);
    void result.then(
      value => { entry.expires = Date.now() + (this.options.cacheTtlMs ?? (value.kind === 'found' ? 30_000 : CACHE_TTL_MS)); },
      () => { if (this.cache.get(key) === entry) { this.cache.delete(key); } },
    );
    return result;
  }

  invalidate(): void {
    this.cache.clear();
  }

  showProblem(resolution: CliResolution): void {
    if (resolution.kind === 'found') {
      return;
    }
    void (async () => {
      const openSettingsLabel = t('common.openSettings');
      const installGuideLabel = t('cli.installGuide');
      const choice = await vscode.window.showErrorMessage(
        resolution.message,
        openSettingsLabel,
        installGuideLabel,
      );
      if (choice === openSettingsLabel) {
        await vscode.commands.executeCommand(
          'workbench.action.openSettings',
          'mio.executablePath',
        );
      } else if (choice === installGuideLabel) {
        await vscode.env.openExternal(
          vscode.Uri.parse('https://github.com/mio-kobo/mio#quick-start'),
        );
      }
    })();
  }

  dispose(): void {
    this.invalidate();
  }
}
