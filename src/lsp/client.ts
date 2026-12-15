import { ProcessRunner } from '../cli/processRunner';
import type { MioTextTabs } from '../editor/textTabs';
import { cliLocaleArguments } from '../cli/workspaceOptions';
import { timedAsync } from '../editor/performance';
import { MioPushDiagnostics } from '../diagnostics/pushDiagnostics';
import { completionContext } from '../editor/completionContext';
import { formatDocumentSymbols } from './outlineFormatter';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  LanguageClient,
  State,
  type LanguageClientOptions,
  type PublishDiagnosticsParams,
  type ServerOptions,
} from 'vscode-languageclient/node';
import type { MioCliService } from '../cli/cliService';
import { findBunkoRoot } from '../util/paths';
import { buildServerLaunch } from './serverOptions';

export type MioLanguageServerState =
  | 'disabled'
  | 'starting'
  | 'ready'
  | 'failed'
  | 'stopped';

export type MioDiagnosticsOwner = 'lsp' | 'cli';

export type MioLanguageServerStateListener = (
  state: MioLanguageServerState,
) => void;

// 语言服务器生命周期接口；扩展与测试都通过它观察状态。
export interface MioLanguageClientHost {
  readonly state: MioLanguageServerState;
  start(context: vscode.ExtensionContext): Promise<void>;
  stop(): Promise<void>;
  restart(context: vscode.ExtensionContext): Promise<void>;
  syncConfiguration(): void;
  onDidChangeState(
    listener: MioLanguageServerStateListener,
  ): vscode.Disposable;
  dispose(): void;
}

export interface MioLanguageClientOptions {
  output: vscode.OutputChannel;
  cli: MioCliService;
  tabs?: MioTextTabs;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 通过 vscode-languageclient 连接 `mio lsp`。
// server 未就绪时保持 CLI 回退，就绪后由 server 独占诊断。
export class MioLanguageClient implements MioLanguageClientHost {
  private readonly runner = new ProcessRunner();
  private serverProcess: { stop(): Promise<void> } | undefined;
  private readonly liveDiagnostics: MioPushDiagnostics;
  private lifecycle: Promise<void> = Promise.resolve();
  private client: LanguageClient | undefined;
  private currentState: MioLanguageServerState = 'disabled';
  private readonly listeners = new Set<MioLanguageServerStateListener>();
  private stateSubscription: vscode.Disposable | undefined;
  private sourceWatcher: vscode.FileSystemWatcher | undefined;
  private starting = false;
  private stopping = false;
  private disposed = false;
  private disposal: Promise<void> | undefined;
  private reportedMissingCli = false;
  private readonly outputChannel: vscode.OutputChannel;

  constructor(private readonly options: MioLanguageClientOptions) {
    this.liveDiagnostics = new MioPushDiagnostics(options.tabs);
    // 扩展先释放 OutputChannel 时，language client 的进程退出回调仍可能写入；
    // 代理在 dispose 后静默丢弃，避免 "Channel has been closed" 未捕获异常。
    this.outputChannel = {
      name: options.output.name,
      append: (value: string) => this.writeOutput(() => options.output.append(value)),
      appendLine: (value: string) =>
        this.writeOutput(() => options.output.appendLine(value)),
      replace: (value: string) =>
        this.writeOutput(() => options.output.replace(value)),
      clear: () => this.writeOutput(() => options.output.clear()),
      show: (first?: vscode.ViewColumn | boolean, second?: boolean) =>
        this.writeOutput(() =>
          options.output.show(first as vscode.ViewColumn, second),
        ),
      hide: () => this.writeOutput(() => options.output.hide()),
      dispose: () => {
        // 输出通道由扩展统一释放。
      },
    };
  }

  get state(): MioLanguageServerState {
    return this.currentState;
  }

  get hasNativeOrganizeImports(): boolean {
    const provider = this.client?.initializeResult?.capabilities.codeActionProvider;
    return this.ready && (provider === true || (typeof provider === 'object' &&
      (provider.codeActionKinds?.some(kind => kind === 'source.organizeImports' || kind === 'source') ?? true)));
  }

  get ready(): boolean {
    return this.currentState === 'ready' && this.client !== undefined;
  }

  private async startClient(_context: vscode.ExtensionContext): Promise<void> {
    if (this.disposed || this.client !== undefined || this.starting) {
      return;
    }
    if (!this.enabled) {
      this.log('language server is disabled by mio.languageServer.enabled');
      this.setState('disabled');
      return;
    }

    const resolution = await this.options.cli.resolve();
    if (this.disposed) { return; }
    if (resolution.kind !== 'found') {
      this.log(`language server not started: ${resolution.message}`);
      // Without this, a missing CLI only shows up in the Output channel and the
      // user sees no diagnostics without knowing why. Notify once per session.
      if (!this.reportedMissingCli) {
        this.reportedMissingCli = true;
        this.options.cli.showProblem(resolution);
      }
      this.setState('failed');
      return;
    }

    this.starting = true;
    this.setState('starting');
    let client: LanguageClient | undefined;
    try {
      const workspaceFolder =
        vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      const bunkoRoot =
        workspaceFolder === undefined
          ? undefined
          : await findBunkoRoot(path.join(workspaceFolder, 'mio-workspace.mio'));
      if (this.disposed) { return; }
      const launch = buildServerLaunch({
        executable: resolution.executable,
        workspaceFolder,
        bunkoRoot,
        baseEnv: process.env,
        localeArgs: cliLocaleArguments(),
      });
      const serverOptions: ServerOptions = async () => {
        await this.serverProcess?.stop();
        const process = await this.runner.startStdio(launch.command, launch.args, launch.options);
        this.serverProcess = process;
        return process.process;
      };
      this.sourceWatcher?.dispose();
      this.sourceWatcher = vscode.workspace.createFileSystemWatcher('**/*.mio');
      const clientOptions: LanguageClientOptions = {
        documentSelector: [
          { scheme: 'file', language: 'mio' },
          { scheme: 'untitled', language: 'mio' },
          { scheme: 'file', language: 'mio-test' },
          { scheme: 'untitled', language: 'mio-test' },
        ],
        outputChannel: this.outputChannel,
        synchronize: { fileEvents: this.sourceWatcher },
        middleware: {
          provideCompletionItem: async (document, position, context, token, next) => {
            const version = document.version;
            const result = await timedAsync('lspCompletionRoundTrip', async () => next(document, position, context, token));
            if (!result) { return result; }
            if (document.isClosed || document.version !== version || token.isCancellationRequested) { return []; }
            const config = vscode.workspace.getConfiguration('mio', document.uri);
            const owned = new Set(completionContext(document, position, {
              smartSnippets: config.get('editing.smartSnippets', true),
              autoInsertParentheses: config.get('editing.autoInsertParentheses', true),
            }).candidates.map(item => item.label));
            const filter = (item: vscode.CompletionItem): boolean => {
              const label = typeof item.label === 'string' ? item.label : item.label.label;
              // Keep user symbols even when they shadow builtin names.
              const builtin = /内置|builtin/i.test(item.detail ?? '');
              if (builtin && ['chant', 'len'].includes(label) &&
                (!config.get('editing.autoInsertParentheses', true) || !config.get('editing.smartSnippets', true) ||
                 /^\s*\(/u.test(document.lineAt(position.line).text.slice(position.character)))) {
                item.insertText = label;
                if (item.textEdit) { item.textEdit.newText = label; }
              }
              const editor = vscode.window.activeTextEditor;
              if (editor?.document === document && editor.selections.length !== 1) { return true; }
              return !owned.has(label) || !(item.kind === vscode.CompletionItemKind.Keyword || builtin);
            };
            if (Array.isArray(result)) { return result.filter(filter); }
            result.items = result.items.filter(filter);
            return result;
          },
          provideDocumentSymbols: async (document, token, next) => {
            if (document.isClosed || token.isCancellationRequested) {
              return [];
            }
            const version = document.version;
            const result = await timedAsync('lspDocumentSymbolRoundTrip', async () => next(document, token));
            if (!result || document.isClosed || document.version !== version || token.isCancellationRequested) {
              return [];
            }
            return formatDocumentSymbols(result) ?? [];
          },
        },
        initializationOptions: {
          diagnosticsEnabled: this.diagnosticsEnabled,
          diagnosticsDelayMs: 150,
        },
      };

      client = new LanguageClient(
        'mio',
        'MioCore Language Server',
        serverOptions,
        clientOptions,
      );
      this.client = client;
      const activeClient = client;
      // Register through the supported notification API before start: replace the
      // default push handler so protocol versions survive conversion/queuing.
      client.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
        void this.liveDiagnostics.accept(params,
          () => activeClient.protocol2CodeConverter.asDiagnostics(params.diagnostics),
          () => this.client === activeClient && this.diagnosticsEnabled,
        ).catch(error => this.log(`diagnostic conversion failed: ${errorMessage(error)}`));
      });
      this.stateSubscription = client.onDidChangeState((event) => {
        if (this.client !== client || this.stopping) {
          return;
        }
        // vscode-languageclient 会在崩溃后自动重启；保留 client 引用，
        // 只有真正 Running 时才把诊断交还给 server。
        if (event.newState === State.Starting) {
          this.setState('starting');
          return;
        }
        if (event.newState === State.Running) {
          this.log('language server running');
          this.setState('ready');
          this.syncConfiguration();
          return;
        }
        if (event.newState === State.Stopped) {
          this.log('language server stopped');
          this.setState('stopped');
        }
      });

      await client.start();
      if (this.client !== client) {
        return;
      }
      this.log('language server ready');
      this.setState('ready');
      this.syncConfiguration();
    } catch (error) {
      this.log(`language server unavailable: ${errorMessage(error)}`);
      if (client !== undefined) {
        this.stateSubscription?.dispose();
        this.stateSubscription = undefined;
        this.client = undefined;
        try {
          await client.stop();
        } catch {
          // 启动失败时进程可能已经退出。
        }
        try {
          await client.dispose();
        } catch {
          // 忽略重复释放。
        }
      }
      this.sourceWatcher?.dispose();
      this.sourceWatcher = undefined;
      await this.serverProcess?.stop();
      this.serverProcess = undefined;
      this.setState('failed');
    } finally {
      this.starting = false;
    }
  }

  start(context: vscode.ExtensionContext): Promise<void> {
    return this.enqueue(() => this.startClient(context));
  }

  stop(): Promise<void> {
    return this.enqueue(async () => { await this.shutdownClient(); this.setState('stopped'); });
  }

  restart(context: vscode.ExtensionContext): Promise<void> {
    return this.enqueue(async () => { await this.shutdownClient(); await this.startClient(context); });
  }

  private enqueue(action: () => Promise<void>): Promise<void> {
    const pending = this.lifecycle.then(action);
    this.lifecycle = pending.catch(error => this.log(errorMessage(error)));
    return pending;
  }

  syncConfiguration(): void {
    const client = this.client;
    if (client === undefined) {
      return;
    }
    if (!this.diagnosticsEnabled) { this.liveDiagnostics.clear(); }
    const configuration = vscode.workspace.getConfiguration('mio');
    const settings = {
      mio: {
        diagnostics: {
          enabled: configuration.get<boolean>('diagnostics.enabled', true),
        },
        languageServer: {
          enabled: configuration.get<boolean>('languageServer.enabled', true),
        },
      },
    };
    client
      .sendNotification('workspace/didChangeConfiguration', { settings })
      .catch((error: unknown) => {
        this.log(`configuration sync failed: ${errorMessage(error)}`);
      });
  }

  onDidChangeState(
    listener: MioLanguageServerStateListener,
  ): vscode.Disposable {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  }

  dispose(): void {
    void this.disposeAsync();
  }

  // Resolves once the server has been sent shutdown/exit and the client is
  // disposed, so deactivate() can wait for it instead of racing host exit.
  disposeAsync(): Promise<void> {
    if (this.disposal !== undefined) {
      return this.disposal;
    }
    this.disposed = true;
    this.liveDiagnostics.dispose();
    this.listeners.clear();
    this.disposal = this.enqueue(() => this.shutdownClient())
      .catch(() => undefined)
      .finally(() => this.runner.dispose());
    return this.disposal;
  }

  private async shutdownClient(): Promise<void> {
    this.liveDiagnostics.clear();
    this.stopping = true;
    const client = this.client;
    this.client = undefined;
    this.stateSubscription?.dispose();
    this.stateSubscription = undefined;
    if (client !== undefined) {
      try {
        await client.stop();
      } catch (error) {
        this.log(`language server stop failed: ${errorMessage(error)}`);
      }
      try {
        await client.dispose();
      } catch {
        // 忽略重复释放。
      }
    }
    await this.serverProcess?.stop();
    this.serverProcess = undefined;
    this.sourceWatcher?.dispose();
    this.sourceWatcher = undefined;
    this.stopping = false;
  }

  private get enabled(): boolean {
    return vscode.workspace
      .getConfiguration('mio')
      .get<boolean>('languageServer.enabled', true);
  }

  private get diagnosticsEnabled(): boolean {
    return vscode.workspace
      .getConfiguration('mio')
      .get<boolean>('diagnostics.enabled', true);
  }

  private setState(state: MioLanguageServerState): void {
    if (this.currentState === state) {
      return;
    }
    if (state !== 'ready') { this.liveDiagnostics.clear(); }
    this.currentState = state;
    for (const listener of [...this.listeners]) {
      try {
        listener(state);
      } catch (error) {
        this.log(`state listener failed: ${errorMessage(error)}`);
      }
    }
  }

  private log(message: string): void {
    this.writeOutput(() => this.options.output.appendLine(`[lsp] ${message}`));
  }

  private writeOutput(action: () => void): void {
    if (this.disposed) {
      return;
    }
    try {
      action();
    } catch {
      // OutputChannel 可能已被宿主关闭。
    }
  }
}
