import { documentKey } from '../editor/documentCache';
import type { MioTextTabs } from '../editor/textTabs';
import { cliLocaleArguments } from '../cli/workspaceOptions';
import * as vscode from 'vscode';
import { runMioCheck, type CheckResult } from '../cli/checkRunner';
import { MioCliService } from '../cli/cliService';
import {
  formatDiagnosticMessage,
  isSameDocumentPath,
  mapDiagnosticPath,
  severityFromPayload,
  toDiagnosticRange,
} from '../cli/diagnostics';
import type { ProcessRunner } from '../cli/processRunner';
import { t } from '../i18n';
import { findBunkoRoot } from '../util/paths';

const DEBOUNCE_MS = 350;
const MAX_AUTOMATIC_CHECKS = 2;

function isMioDocument(document: vscode.TextDocument): boolean {
  return document.languageId === 'mio' || document.languageId === 'mio-test';
}

interface Job {
  tokenSource: vscode.CancellationTokenSource;
}

export interface DiagnosticManagerOptions {
  output: vscode.OutputChannel;
  runner: ProcessRunner;
  cli: MioCliService;
  tabs?: MioTextTabs;
}

// 管理保存后检查、手动检查、旧进程取消和 Diagnostics 生命周期。
export class MioDiagnosticManager implements vscode.Disposable {
  private readonly collection =
    vscode.languages.createDiagnosticCollection('mio');
  private readonly jobs = new Map<string, Job>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly queued = new Map<string, vscode.TextDocument>();
  private automaticChecks = 0;
  private pumping = false;
  private disposed = false;
  private fallbackEnabled = true;

  constructor(private readonly options: DiagnosticManagerOptions) {}

  onDidSave(document: vscode.TextDocument): void {
    if (!this.fallbackEnabled || !this.enabled || !this.onSave) {
      return;
    }
    if (!isMioDocument(document) || document.uri.scheme !== 'file') {
      return;
    }
    this.schedule(document);
  }

  async checkNow(document: vscode.TextDocument): Promise<boolean> {
    if (!this.fallbackEnabled) {
      void vscode.window.showInformationMessage(
        t('diagnostics.providedByLsp'),
      );
      return true;
    }
    const key = documentKey(document);
    this.clearTimer(key);
    this.cancelJob(key);
    return this.run(document, true);
  }

  onDidChange(document: vscode.TextDocument): void {
    if (!this.fallbackEnabled || !isMioDocument(document)) { return; }
    const key = documentKey(document);
    this.clearTimer(key);
    this.cancelJob(key);
    if (this.collection.has(document.uri)) { this.collection.delete(document.uri); }
  }

  onDidCloseTab(uri: vscode.Uri, key: string): void {
    this.clearDocument(uri, key);
  }

  onDidClose(document: vscode.TextDocument): void {
    this.clearDocument(document.uri, documentKey(document));
  }

  get diagnosticsOwner(): 'cli' | 'lsp' {
    return this.fallbackEnabled ? 'cli' : 'lsp';
  }

  // LSP 就绪时停用 CLI 回退并清空旧诊断；失败或停止时恢复。
  setFallbackEnabled(enabled: boolean): void {
    if (this.fallbackEnabled === enabled) {
      return;
    }
    this.fallbackEnabled = enabled;
    if (!enabled) {
      this.clearAllTimers();
      this.cancelAllJobs();
      this.collection.clear();
      return;
    }
    if (!this.enabled || !this.onSave) { return; }
    for (const document of vscode.workspace.textDocuments) {
      if (this.shouldSchedule(document)) {
        this.schedule(document);
      }
    }
  }

  // 关闭文件、清理测试资源和工作区切换共用同一条释放路径。
  clearDocument(uri: vscode.Uri, key = uri.toString()): void {
    this.clearTimer(key);
    this.cancelJob(key);
    if (this.collection.has(uri)) { this.collection.delete(uri); }
  }

  onConfigurationChanged(): void {
    this.clearAllTimers();
    this.cancelAllJobs();
    this.collection.clear();
    // Re-check what a save would check, so diagnostics do not stay missing
    // until the next save. Dirty buffers keep the edit-clears/save-rechecks
    // policy and are not checked here.
    if (this.fallbackEnabled && this.enabled && this.onSave) {
      for (const document of vscode.workspace.textDocuments) {
        if (this.shouldSchedule(document)) { this.schedule(document); }
      }
    }
  }

  private shouldSchedule(document: vscode.TextDocument): boolean {
    return isMioDocument(document) && document.uri.scheme === 'file' &&
      !document.isDirty && (this.options.tabs?.has(documentKey(document)) ?? true);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearAllTimers();
    this.cancelAllJobs();
    this.collection.dispose();
  }

  private get enabled(): boolean {
    return vscode.workspace
      .getConfiguration('mio')
      .get<boolean>('diagnostics.enabled', true);
  }

  private get onSave(): boolean {
    return vscode.workspace
      .getConfiguration('mio')
      .get<boolean>('diagnostics.onSave', true);
  }

  private schedule(document: vscode.TextDocument): void {
    const key = documentKey(document);
    if (this.options.tabs && !this.options.tabs.has(key)) { return; }
    this.clearTimer(key);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.queued.set(key, document);
      this.pumpChecks();
    }, DEBOUNCE_MS);
    timer.unref();
    this.timers.set(key, timer);
  }

  private pumpChecks(): void {
    if (this.pumping || this.disposed || this.queued.size === 0 || this.automaticChecks >= MAX_AUTOMATIC_CHECKS) { return; }
    this.pumping = true;
    setImmediate(() => {
      this.pumping = false;
      while (!this.disposed && this.automaticChecks < MAX_AUTOMATIC_CHECKS) {
        const next = this.queued.entries().next();
        if (next.done) { return; }
        const [key, document] = next.value;
        this.queued.delete(key);
        this.automaticChecks++;
        void this.run(document, false).catch(error => this.reportUnexpected(error)).finally(() => {
          this.automaticChecks--;
          this.pumpChecks();
        });
      }
    }).unref();
  }

  private clearTimer(key: string): void {
    this.queued.delete(key);
    const timer = this.timers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.queued.clear();
  }

  private cancelJob(key: string): void {
    const job = this.jobs.get(key);
    if (job === undefined) {
      return;
    }
    this.jobs.delete(key);
    job.tokenSource.cancel();
    job.tokenSource.dispose();
  }

  private cancelAllJobs(): void {
    for (const key of [...this.jobs.keys()]) {
      this.cancelJob(key);
    }
  }

  private async run(
    document: vscode.TextDocument,
    notify: boolean,
  ): Promise<boolean> {
    if (this.disposed || document.isClosed || (this.options.tabs && !this.options.tabs.has(documentKey(document))) || !this.fallbackEnabled) {
      return false;
    }
    const version = document.version;
    const key = documentKey(document);
    this.cancelJob(key);

    if (!isMioDocument(document) || document.uri.scheme !== 'file') {
      if (notify) {
        void vscode.window.showWarningMessage(
          t('commands.saveBeforeCheck'),
        );
      }
      return false;
    }

    if (!this.enabled && !notify) {
      this.collection.delete(document.uri);
      return false;
    }

    const tokenSource = new vscode.CancellationTokenSource();
    const job = { tokenSource };
    this.jobs.set(key, job);
    const current = (): boolean => !this.disposed && this.fallbackEnabled && !document.isClosed &&
      document.version === version && this.jobs.get(key) === job && !tokenSource.token.isCancellationRequested;

    try {
      const resolution = await this.options.cli.resolve();
      if (!current()) { return false; }
      if (resolution.kind !== 'found') {
        if (notify) { this.options.cli.showProblem(resolution); }
        this.collection.delete(document.uri);
        return false;
      }
      const bunkoRoot = await findBunkoRoot(document.uri.fsPath);
      if (!current()) { return false; }

      const dirty = document.isDirty;
      this.options.output.appendLine(`[check] ${document.uri.fsPath}${dirty ? ' (unsaved buffer)' : ''}`);
      const result = await runMioCheck({
        runner: this.options.runner,
        executable: resolution.executable,
        filePath: document.uri.fsPath,
        ...(dirty ? { useTempPackage: true, documentText: document.getText() } : { useTempPackage: false }),
        bunkoRoot,
        localeArgs: cliLocaleArguments(document.uri),
        token: tokenSource.token,
      });
      return current() && this.applyResult(document, result, notify);
    } finally {
      if (this.jobs.get(key) === job) { this.jobs.delete(key); }
      tokenSource.dispose();
    }
  }

  private applyResult(
    document: vscode.TextDocument,
    result: CheckResult,
    notify: boolean,
  ): boolean {
    switch (result.kind) {
      case 'passed':
        this.collection.delete(document.uri);
        this.options.output.appendLine('[check] passed');
        if (notify) {
          void vscode.window.showInformationMessage(t('diagnostics.passed'));
        }
        return true;

      case 'cancelled':
        return false;

      case 'diagnostics': {
        const diagnostics = this.toDiagnostics(document, result);
        this.collection.set(document.uri, diagnostics);
        this.options.output.appendLine(
          `[check] ${diagnostics.length} diagnostic(s)`,
        );
        if (notify) {
          const hasError = diagnostics.some(
            (diagnostic) =>
              diagnostic.severity === vscode.DiagnosticSeverity.Error,
          );
          const message = t('diagnostics.foundProblems', {
            count: diagnostics.length,
          });
          if (hasError) {
            const openOutputLabel = t('common.openOutput');
            void vscode.window
              .showErrorMessage(message, openOutputLabel)
              .then((choice) => {
                if (choice === openOutputLabel) {
                  this.options.output.show(true);
                }
              });
          } else {
            void vscode.window.showWarningMessage(message);
          }
        }
        return true;
      }

      case 'failed': {
        this.collection.set(document.uri, [
          this.fallbackDiagnostic(
            result.message ?? t('diagnostics.checkFailed'),
          ),
        ]);
        this.options.output.appendLine(
          `[check] failed: ${result.message ?? 'unknown error'}`,
        );
        if (result.stderr.trim() !== '') {
          this.options.output.appendLine(result.stderr.trim());
        }
        if (notify) {
          const openOutputLabel = t('common.openOutput');
          void vscode.window
            .showErrorMessage(
              result.message ?? t('diagnostics.checkFailed'),
              openOutputLabel,
            )
            .then((choice) => {
              if (choice === openOutputLabel) {
                this.options.output.show(true);
              }
            });
        }
        return false;
      }

      case 'toolError':
        this.collection.delete(document.uri);
        this.options.output.appendLine(
          `[check] unable to run Mio: ${result.message ?? 'unknown error'}`,
        );
        if (result.stderr.trim() !== '') {
          this.options.output.appendLine(result.stderr.trim());
        }
        if (notify) {
          const openOutputLabel = t('common.openOutput');
          void vscode.window
            .showErrorMessage(
              result.message ?? t('diagnostics.unableToRun'),
              openOutputLabel,
            )
            .then((choice) => {
              if (choice === openOutputLabel) {
                this.options.output.show(true);
              }
            });
        }
        return false;
    }
  }

  private toDiagnostics(
    document: vscode.TextDocument,
    result: CheckResult,
  ): vscode.Diagnostic[] {
    const text = document.getText();
    const diagnostics: vscode.Diagnostic[] = [];

    for (const payload of result.payloads) {
      const mappedPath = mapDiagnosticPath(
        payload.path,
        result.pathMap,
        result.checkedPath,
      );
      const belongsToDocument = isSameDocumentPath(
        mappedPath,
        document.uri.fsPath,
      );
      const rangeInfo = belongsToDocument
        ? toDiagnosticRange(payload, text)
        : undefined;
      let message = formatDiagnosticMessage(payload);
      let range: vscode.Range;

      if (rangeInfo !== undefined) {
        range = new vscode.Range(
          document.positionAt(rangeInfo.start),
          document.positionAt(rangeInfo.end),
        );
      } else {
        range = new vscode.Range(0, 0, 0, 0);
        if (belongsToDocument) {
          message +=
            '\nNo source range was provided by the Mio CLI; the diagnostic is shown at the start of the file.';
        } else {
          message += `\nReported file: ${mappedPath}`;
        }
      }

      const severity =
        severityFromPayload(payload) === 'warning'
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Error;
      const diagnostic = new vscode.Diagnostic(range, message, severity);
      diagnostic.source = 'mio';
      if (payload.code !== undefined && payload.code !== '') {
        diagnostic.code = payload.code;
      }
      diagnostics.push(diagnostic);
    }

    return diagnostics;
  }

  private fallbackDiagnostic(message: string): vscode.Diagnostic {
    const diagnostic = new vscode.Diagnostic(
      new vscode.Range(0, 0, 0, 0),
      message,
      vscode.DiagnosticSeverity.Error,
    );
    diagnostic.source = 'mio';
    return diagnostic;
  }

  private reportUnexpected(error: unknown): void {
    const message =
      error instanceof Error ? error.message : String(error);
    this.options.output.appendLine(`[check] unexpected error: ${message}`);
  }
}
