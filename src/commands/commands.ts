import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { MioCliService } from '../cli/cliService';
import {
  ProcessRunError,
  ProcessRunner,
  type ProcessRunResult,
} from '../cli/processRunner';
import type { MioDiagnosticManager } from '../diagnostics/diagnosticManager';
import { t } from '../i18n';
import { resolveBuildOutput } from '../util/paths';
import { executionOptions } from '../cli/commandOptions';
import { cliBunkoEnvironment, cliLocaleArguments } from '../cli/workspaceOptions';
import { offerTrace, traceActions, traceStamp } from './trace';

const RUN_TIMEOUT_MS = 120_000;
const BUILD_TIMEOUT_MS = 120_000;
const VERSION_TIMEOUT_MS = 15_000;

export interface CommandDependencies {
  output: vscode.OutputChannel;
  runner: ProcessRunner;
  cli: MioCliService;
  diagnostics: MioDiagnosticManager;
}

function quoteDisplayArgument(value: string): string {
  return /[\s"']/u.test(value) ? JSON.stringify(value) : value;
}

// 实现五个 Mio 命令；所有外部进程都通过 ProcessRunner 以参数数组执行。
export class MioCommands {
  constructor(private readonly deps: CommandDependencies) {}

  async checkCurrentFile(): Promise<void> {
    const editor = this.activeMioEditor();
    if (editor === undefined) {
      return;
    }
    const document = editor.document;
    if (document.uri.scheme !== 'file') {
      void vscode.window.showWarningMessage(
        t('commands.saveBeforeCheck'),
      );
      return;
    }
    try {
      await this.deps.diagnostics.checkNow(document);
    } catch (error) {
      await this.reportProcessError('check', error);
    }
  }

  async runCurrentFile(): Promise<void> {
    const editor = this.activeMioEditor();
    if (editor === undefined) {
      return;
    }
    const document = editor.document;
    if (!(await this.saveIfNeeded(document))) {
      return;
    }
    const executable = await this.requireCli();
    if (executable === undefined) {
      return;
    }
    const filePath = document.uri.fsPath;
    const cwd = path.dirname(filePath);
    const options = executionOptions('run', vscode.workspace.getConfiguration('mio', document.uri).get('run.options'), cwd);
    if (!options) { throw new Error(t('commands.invalidOptions', { command: 'run' })); }
    const args = [filePath, ...options.args, ...cliLocaleArguments(document.uri)];
    const before = await traceStamp(options.trace);
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: t('commands.run.progressTitle'),
          cancellable: true,
        },
        async (_progress, token) => {
          const result = await this.deps.runner.run(
            executable,
            ['run', ...args],
            {
              cwd,
              env: await cliBunkoEnvironment(filePath),
              timeoutMs: RUN_TIMEOUT_MS,
              token,
            },
          );
          this.appendProcessOutput('run', args, result);
          void offerTrace(options.trace, before);
          this.deps.output.show(true);
          if (result.cancelled) {
            void vscode.window.showInformationMessage(
              t('commands.run.cancelled'),
            );
            return;
          }
          if (result.code === 0) {
            void vscode.window.showInformationMessage(
              t('commands.run.succeeded'),
            );
          } else {
            const openOutputLabel = t('common.openOutput');
            void vscode.window.showErrorMessage(
              t('commands.run.failed', {
                code: result.code ?? t('common.unknown'),
              }),
              openOutputLabel,
            ).then((choice) => {
              if (choice === openOutputLabel) {
                this.deps.output.show(true);
              }
            });
          }
        },
      );
    } catch (error) {
      await this.reportProcessError('run', error);
    }
  }

  async buildCurrentFile(): Promise<void> {
    const editor = this.activeMioEditor();
    if (editor === undefined) {
      return;
    }
    const document = editor.document;
    if (!(await this.saveIfNeeded(document))) {
      return;
    }
    const executable = await this.requireCli();
    if (executable === undefined) {
      return;
    }

    const filePath = document.uri.fsPath;
    const configuration = vscode.workspace.getConfiguration(
      'mio',
      document.uri,
    );
    const configuredDirectory = configuration.get<string>(
      'outputDirectory',
      '',
    );
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(
      document.uri,
    )?.uri.fsPath;
    const cwd = path.dirname(filePath);
    const options = executionOptions('build', configuration.get('build.options'), cwd);
    if (!options) { throw new Error(t('commands.invalidOptions', { command: 'build' })); }
    const build = resolveBuildOutput(
      filePath,
      configuredDirectory,
      workspaceFolder,
      options.outputSuffix,
    );
    const args = [filePath, '-o', build.outputPath, ...options.args, ...cliLocaleArguments(document.uri)];

    try {
      await fs.promises.mkdir(build.outputDirectory, { recursive: true });
    } catch (error) {
      void vscode.window.showErrorMessage(
        t('commands.build.createDirFailed', {
          dir: build.outputDirectory,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }

    try {
      const result = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: t('commands.build.progressTitle'),
          cancellable: true,
        },
        async (_progress, token) => {
          return this.deps.runner.run(
            executable,
            ['build', ...args],
            {
              cwd,
              env: await cliBunkoEnvironment(filePath),
              timeoutMs: BUILD_TIMEOUT_MS,
              token,
            },
          );
        },
      );
      this.appendProcessOutput(
        'build',
        args,
        result,
      );
      if (result.cancelled) {
        void vscode.window.showInformationMessage(
          t('commands.build.cancelled'),
        );
        return;
      }
      if (result.code === 0) {
        if (options.trace) {
          void vscode.window.showInformationMessage(t('trace.buildRecorded', { file: options.trace }));
        }
        const revealLabel = t('commands.build.revealOutput');
        const openOutputLabel = t('common.openOutput');
        const choice = await vscode.window.showInformationMessage(
          t('commands.build.succeeded', { path: build.outputPath }),
          revealLabel,
          openOutputLabel,
        );
        if (choice === revealLabel) {
          await vscode.commands.executeCommand(
            'revealFileInOS',
            vscode.Uri.file(build.outputPath),
          );
        } else if (choice === openOutputLabel) {
          this.deps.output.show(true);
        }
      } else {
        this.deps.output.show(true);
        const openOutputLabel = t('common.openOutput');
        void vscode.window.showErrorMessage(
          t('commands.build.failed', {
            code: result.code ?? t('common.unknown'),
          }),
          openOutputLabel,
        ).then((choice) => {
          if (choice === openOutputLabel) {
            this.deps.output.show(true);
          }
        });
      }
    } catch (error) {
      await this.reportProcessError('build', error);
    }
  }

  async showCompilerVersion(): Promise<void> {
    const executable = await this.requireCli();
    if (executable === undefined) {
      return;
    }
    try {
      const result = await this.deps.runner.run(
        executable,
        ['version', ...cliLocaleArguments()],
        { timeoutMs: VERSION_TIMEOUT_MS },
      );
      this.appendProcessOutput('version', [], result);
      if (result.code === 0) {
        const version =
          result.stdout.trim() || result.stderr.trim() || 'Mio';
        void vscode.window.showInformationMessage(version);
      } else {
        this.deps.output.show(true);
        const openOutputLabel = t('common.openOutput');
        void vscode.window.showErrorMessage(
          t('commands.version.failed'),
          openOutputLabel,
        ).then((choice) => {
          if (choice === openOutputLabel) {
            this.deps.output.show(true);
          }
        });
      }
    } catch (error) {
      await this.reportProcessError('version', error);
    }
  }

  openOutput(): void {
    this.deps.output.show(true);
  }

  private activeMioEditor(): vscode.TextEditor | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) {
      void vscode.window.showWarningMessage(t('commands.openMioFileFirst'));
      return undefined;
    }
    if (editor.document.languageId !== 'mio' && editor.document.languageId !== 'mio-test') {
      void vscode.window.showWarningMessage(
        t('commands.activeNotMioFile'),
      );
      return undefined;
    }
    return editor;
  }

  private async saveIfNeeded(
    document: vscode.TextDocument,
  ): Promise<boolean> {
    if (document.uri.scheme !== 'file') {
      void vscode.window.showWarningMessage(
        t('commands.saveBeforeCommand'),
      );
      return false;
    }
    if (!document.isDirty) {
      return true;
    }
    const saved = await document.save();
    if (!saved) {
      void vscode.window.showErrorMessage(
        t('commands.saveFailed', { path: document.uri.fsPath }),
      );
      return false;
    }
    return true;
  }

  private async requireCli(): Promise<string | undefined> {
    const resolution = await this.deps.cli.resolve();
    if (resolution.kind !== 'found') {
      this.deps.cli.showProblem(resolution);
      return undefined;
    }
    return resolution.executable;
  }

  async inspectArtifact(command: 'trace' | 'exec' | 'disasm', uri?: vscode.Uri, action?: typeof traceActions[number]): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const target = uri instanceof vscode.Uri ? uri : editor?.document.uri;
    const extension = command === 'trace' ? '.mttd' : '.mochi';
    if (!target || target.scheme !== 'file' || path.extname(target.fsPath).toLowerCase() !== extension) { return; }
    const executable = await this.requireCli();
    if (!executable) { return; }
    const args = [...(action ? [action] : []), target.fsPath, ...cliLocaleArguments(target)];
    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: t('trace.running', { command: [command, action].filter(Boolean).join(' ') }), cancellable: true,
    }, async (_progress, token) => {
      const result = await this.deps.runner.run(executable, [command, ...args], {
        cwd: path.dirname(target.fsPath), env: await cliBunkoEnvironment(target.fsPath), timeoutMs: RUN_TIMEOUT_MS, token,
      });
      this.appendProcessOutput(command, args, result);
      this.deps.output.show(true);
    });
  }

  private appendProcessOutput(
    command: string,
    args: readonly string[],
    result: ProcessRunResult,
  ): void {
    const output = this.deps.output;
    const display = [command, ...args]
      .map(quoteDisplayArgument)
      .join(' ');
    output.appendLine('');
    output.appendLine(`> mio ${display}`);

    if (result.stdout !== '') {
      output.append(
        result.stdout.endsWith('\n')
          ? result.stdout
          : `${result.stdout}\n`,
      );
    }
    if (result.stderr !== '') {
      output.append(
        result.stderr.endsWith('\n')
          ? result.stderr
          : `${result.stderr}\n`,
      );
    }
    if (result.truncated) {
      output.appendLine('[output truncated]');
    }
    if (result.timedOut) {
      output.appendLine('[process timed out]');
    }
    if (result.cancelled) {
      output.appendLine('[process cancelled]');
    }
    output.appendLine(
      `[exit code: ${result.code ?? 'unknown'}${
        result.signal !== null ? `, signal: ${result.signal}` : ''
      }]`,
    );
  }

  private async reportProcessError(
    command: string,
    error: unknown,
  ): Promise<void> {
    const message =
      error instanceof Error ? error.message : String(error);
    this.deps.output.appendLine(`[${command}] ${message}`);

    const openOutputLabel = t('common.openOutput');
    if (
      error instanceof ProcessRunError &&
      (error.code === 'ENOENT' || error.code === 'EACCES')
    ) {
      const openSettingsLabel = t('common.openSettings');
      const choice = await vscode.window.showErrorMessage(
        message,
        openSettingsLabel,
        openOutputLabel,
      );
      if (choice === openSettingsLabel) {
        await vscode.commands.executeCommand(
          'workbench.action.openSettings',
          'mio.executablePath',
        );
      } else if (choice === openOutputLabel) {
        this.deps.output.show(true);
      }
      return;
    }

    const choice = await vscode.window.showErrorMessage(
      message,
      openOutputLabel,
    );
    if (choice === openOutputLabel) {
      this.deps.output.show(true);
    }
  }
}
