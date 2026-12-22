import { MioTextTabs } from './editor/textTabs';
import { MioFormatter } from './editor/formatter';
import { initI18n, t } from './i18n';
import { MioCompletionProvider } from './editor/completionProvider';
import { MioSemicolonProvider } from './editor/semicolonProvider';
import * as vscode from 'vscode';
import { MioCodeActions, NOTIFY_IMPORT_CHANGES_COMMAND } from './editor/codeActions';
import { diffImports } from './editor/autoImport';
import { MioCliInstaller } from './commands/installCli';
import { traceActions } from './commands/trace';
import { newProject } from './commands/newProject';
import { MioTaskProvider } from './cli/taskProvider';
import { MioStatus } from './ui/status';
import { MioCliService } from './cli/cliService';
import { ProcessRunner } from './cli/processRunner';
import { MioCommands } from './commands/commands';
import { MioDiagnosticManager } from './diagnostics/diagnosticManager';
import { MioFoldingRangeProvider } from './editor/foldingProvider';
import {
  MioTestController,
  type DiscoveredTest,
  type TestRunSummary,
} from './testing/testController';
import {
  MioLanguageClient,
  type MioDiagnosticsOwner,
  type MioLanguageServerState,
} from './lsp/client';

interface Runtime {
  readonly output: vscode.OutputChannel;
  // Resolves when the language server has been shut down.
  dispose(): Promise<void>;
}

let runtime: Runtime | undefined;

export interface MioExtensionApi {
  readonly outputChannel: vscode.OutputChannel;
  clearDiagnostics(uri: vscode.Uri): void;
  getLanguageServerState(): MioLanguageServerState;
  getDiagnosticsOwner(): MioDiagnosticsOwner;
  // Test Explorer hooks (used by integration tests and future UIs).
  refreshTests(): Promise<void>;
  getDiscoveredTests(): DiscoveredTest[];
  runAllTests(): Promise<TestRunSummary>;
  dispose(): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function activate(
  context: vscode.ExtensionContext,
): Promise<MioExtensionApi> {
  initI18n(vscode.env.language);
  const output = vscode.window.createOutputChannel('Mio');
  const runner = new ProcessRunner();
  const cli = new MioCliService();
  const tabs = new MioTextTabs();
  const diagnostics = new MioDiagnosticManager({ output, runner, cli, tabs });
  const formatter = new MioFormatter(cli, runner, output);
  const commands = new MioCommands({ output, runner, cli, diagnostics });
  const languageClient = new MioLanguageClient({ output, cli, tabs });
  const tests = new MioTestController({ output, runner, cli });

  const installer = new MioCliInstaller(context.globalStorageUri, runner);
  const status = new MioStatus(cli, runner);
  const trustListener = vscode.workspace.onDidGrantWorkspaceTrust(() => {
    void status.update(languageClient.state);
  });

  // server 就绪时由它独占诊断；其余状态（禁用、失败、停止）回到 CLI 回退。
  const languageStateListener = languageClient.onDidChangeState((state) => {
    void status.update(state);
    const lspOwnsDiagnostics = state === 'ready';
    diagnostics.setFallbackEnabled(!lspOwnsDiagnostics);
    tests.setLanguageServerReady(lspOwnsDiagnostics);
    output.appendLine(
      `[lsp] state=${state} diagnostics=${lspOwnsDiagnostics ? 'language server' : 'CLI fallback'}`,
    );
  });

  const guard = (
    action: () => Promise<void>,
  ): (() => Promise<void>) => {
    return async () => {
      try {
        await action();
      } catch (error) {
        const message = errorMessage(error);
        output.appendLine(`[command] ${message}`);
        const openOutputLabel = t('common.openOutput');
        void vscode.window
          .showErrorMessage(
            t('extension.commandFailed', { message }),
            openOutputLabel,
          )
          .then((choice) => {
            if (choice === openOutputLabel) {
              output.show(true);
            }
          });
      }
    };
  };

  const activeMio = (): vscode.TextDocument | undefined => {
    const document = vscode.window.activeTextEditor?.document;
    return document && (document.languageId === 'mio' || document.languageId === 'mio-test')
      ? document
      : undefined;
  };
  const runEditorCommand = async (command: string): Promise<void> => {
    if (activeMio()) { await vscode.commands.executeCommand(command); }
  };

  const commandDisposables = [
    ...traceActions.map(action => vscode.commands.registerCommand(`mio.trace.${action}`, (uri?: vscode.Uri) =>
      guard(() => commands.inspectArtifact('trace', uri, action))())),
    vscode.commands.registerCommand('mio.execMochi', (uri?: vscode.Uri) => guard(() => commands.inspectArtifact('exec', uri))()),
    vscode.commands.registerCommand('mio.disassembleMochi', (uri?: vscode.Uri) => guard(() => commands.inspectArtifact('disasm', uri))()),
    vscode.commands.registerCommand('mio.installCli', guard(() => installer.install())),
    vscode.commands.registerCommand('mio.newProject', guard(newProject)),
    vscode.commands.registerCommand('mio.showStatusMenu', guard(() => status.showMenu())),
    vscode.commands.registerCommand('mio.formatDocument', guard(() => runEditorCommand('editor.action.formatDocument'))),
    vscode.commands.registerCommand(NOTIFY_IMPORT_CHANGES_COMMAND, (uri: vscode.Uri | undefined, added: number, removed: number) => {
      if (!vscode.workspace.getConfiguration('mio', uri).get<boolean>('tsundere', true)) { return; }
      if (added > 0 || removed > 0) {
        vscode.window.setStatusBarMessage(t('autoImport.statusTsundere', { added, removed }), 3500);
      }
    }),
    vscode.commands.registerCommand('mio.organizeImports', guard(async () => {
      const document = activeMio();
      if (!document) { return; }
      const before = document.getText();
      await vscode.commands.executeCommand('editor.action.organizeImports');
      // 兼容原生 LSP 接管 organizeImports 时的状态栏提示。
      if (vscode.workspace.getConfiguration('mio', document.uri).get<boolean>('tsundere', true)) {
        const diff = diffImports(before, document.getText());
        if (diff.added > 0 || diff.removed > 0) {
          vscode.window.setStatusBarMessage(t('autoImport.statusTsundere', diff), 3500);
        }
      }
    })),
    vscode.commands.registerCommand('mio.checkFormatting', guard(async () => {
      const document = activeMio();
      if (document) { await formatter.check(document); }
    })),
    vscode.commands.registerCommand(
      'mio.checkCurrentFile',
      guard(() => commands.checkCurrentFile()),
    ),
    vscode.commands.registerCommand(
      'mio.runCurrentFile',
      guard(() => commands.runCurrentFile()),
    ),
    vscode.commands.registerCommand(
      'mio.buildCurrentFile',
      guard(() => commands.buildCurrentFile()),
    ),
    vscode.commands.registerCommand(
      'mio.showCompilerVersion',
      guard(() => commands.showCompilerVersion()),
    ),
    vscode.commands.registerCommand('mio.openOutput', () =>
      commands.openOutput(),
    ),
    // Recover after installing Mio, a crash that exhausted automatic restarts,
    // or any other failed/stopped state without reloading the window.
    vscode.commands.registerCommand(
      'mio.restartLanguageServer',
      guard(async () => {
        cli.invalidate();
        tests.invalidateCli();
        status.invalidate();
        await languageClient.restart(context);
        void status.update(languageClient.state);
      }),
    ),
  ];

  const mioSelector: vscode.DocumentSelector = [{ language: 'mio' }, { language: 'mio-test' }];
  const completion = new MioCompletionProvider();
  const taskProvider = new MioTaskProvider(cli, runner);
  const taskRegistration = vscode.tasks.registerTaskProvider('mio', taskProvider);
  const editing = [vscode.languages.registerDocumentFormattingEditProvider(mioSelector, formatter),
    vscode.languages.registerCodeActionsProvider(
      mioSelector,
      new MioCodeActions(
        () => languageClient.hasNativeOrganizeImports,
        { getImportIndex: () => completion.imports.getAutoImportIndex() },
      ),
      MioCodeActions,
    ),
    completion, vscode.languages.registerCompletionItemProvider(mioSelector, completion, '"', '/'),
    vscode.languages.registerOnTypeFormattingEditProvider(mioSelector, new MioSemicolonProvider(), '\n')];
  const changeListener = vscode.workspace.onDidChangeTextDocument(event => { if (event.contentChanges.length) { diagnostics.onDidChange(event.document); } });

  const folding = vscode.languages.registerFoldingRangeProvider(
    mioSelector,
    new MioFoldingRangeProvider(),
  );
  const saveListener = vscode.workspace.onDidSaveTextDocument((document) => {
    diagnostics.onDidSave(document);
  });
  const tabListener = tabs.onDidChange(({ uri, key, open }) => {
    if (!open) { diagnostics.onDidCloseTab(uri, key); }
  });
  const closeListener = vscode.workspace.onDidCloseTextDocument((document) => {
    diagnostics.onDidClose(document);
  });
  const configurationListener =
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('mio')) {
        return;
      }
      if (event.affectsConfiguration('mio.executablePath')) {
        cli.invalidate();
        tests.invalidateCli();
        status.invalidate();
      }
      if (
        event.affectsConfiguration('mio.executablePath') ||
        event.affectsConfiguration('mio.languageServer.enabled') ||
        event.affectsConfiguration('mio.cliLanguage')
      ) {
        if (diagnostics.diagnosticsOwner === 'cli') { diagnostics.onConfigurationChanged(); }
        void languageClient.restart(context)
          .then(() => status.update(languageClient.state))
          .catch(error => output.appendLine(`[lsp] ${errorMessage(error)}`));
        return;
      }
      if (event.affectsConfiguration('mio.diagnostics')) {
        if (languageClient.state !== 'ready') { diagnostics.onConfigurationChanged(); }
        if (event.affectsConfiguration('mio.diagnostics.enabled')) { languageClient.syncConfiguration(); }
      }
    });

  let stopped: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    if (stopped !== undefined) {
      return stopped;
    }
    // Start the server shutdown first; the remaining resources are released
    // synchronously. The OutputChannel proxy in MioLanguageClient tolerates
    // late writes after output.dispose().
    stopped = languageClient.disposeAsync();
    changeListener.dispose();
    for (const item of editing) { item.dispose(); }
    saveListener.dispose();
    closeListener.dispose();
    tabListener.dispose();
    tabs.dispose();
    configurationListener.dispose();
    languageStateListener.dispose();
    folding.dispose();
    tests.dispose();
    taskRegistration.dispose();
    trustListener.dispose();
    status.dispose();
    for (const command of commandDisposables) {
      command.dispose();
    }
    diagnostics.dispose();
    cli.dispose();
    runner.dispose();
    output.dispose();
    return stopped;
  };
  const disposable: vscode.Disposable = { dispose: () => { void shutdown(); } };

  context.subscriptions.push(disposable);
  runtime = { output, dispose: shutdown };

  const api: MioExtensionApi = {
    outputChannel: output,
    clearDiagnostics: (uri) => diagnostics.clearDocument(uri),
    getLanguageServerState: () => languageClient.state,
    getDiagnosticsOwner: () => diagnostics.diagnosticsOwner,
    refreshTests: () => tests.refresh(),
    getDiscoveredTests: () => tests.getDiscoveredTests(),
    runAllTests: () => tests.runAll(),
    dispose: () => disposable.dispose(),
  };

  output.appendLine(t('extension.activated'));
  try {
    void languageClient.start(context)
      .then(() => status.update(languageClient.state))
      .catch(error => output.appendLine(`[lsp] ${errorMessage(error)}`));
  } catch (error) {
    output.appendLine(`[lsp] ${errorMessage(error)}`);
  }
  output.appendLine('Mio — Programming Language Tools ready.');
  return api;
}

// Returning the promise lets VS Code wait for the language server to receive
// shutdown/exit (vscode-languageclient's recommended deactivate pattern).
export function deactivate(): Promise<void> | undefined {
  const current = runtime;
  runtime = undefined;
  return current?.dispose();
}
