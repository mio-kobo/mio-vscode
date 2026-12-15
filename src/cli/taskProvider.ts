import { StringDecoder } from 'node:string_decoder';
import type { ProcessRunner } from './processRunner';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { MioCliService } from './cliService';
import { executionOptions, jobsArguments } from './commandOptions';
import { cliBunkoEnvironment, cliLocaleArguments } from './workspaceOptions';
import { offerTrace, traceStamp } from '../commands/trace';
import { t } from '../i18n';
import { taskArguments, taskCommands } from './taskDefinition';

export class MioTaskProvider implements vscode.TaskProvider {
  constructor(private readonly cli: MioCliService, private readonly runner: ProcessRunner) {}

  async provideTasks(): Promise<vscode.Task[]> {
    const tasks: vscode.Task[] = [];
    if (!vscode.workspace.isTrusted) { return tasks; }
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      if (folder.uri.scheme !== 'file') { continue; }
      const hasMain = await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder.uri, 'main.mio'))
        .then(stat => Boolean(stat.type & vscode.FileType.File), () => false);
      for (const command of taskCommands) {
        if (command !== 'test' && !hasMain) { continue; }
        const task = await this.createTask({ type: 'mio', command }, folder);
        if (task) { tasks.push(task); }
      }
    }
    return tasks;
  }

  async resolveTask(task: vscode.Task): Promise<vscode.Task | undefined> {
    const scope = task.scope;
    const folder = typeof scope === 'object' ? scope : vscode.workspace.workspaceFolders?.[0];
    if (!folder || folder.uri.scheme !== 'file') { return undefined; }
    return this.createTask(task.definition, folder, task.name);
  }

  private async createTask(definition: vscode.TaskDefinition, folder: vscode.WorkspaceFolder, name?: string): Promise<vscode.Task | undefined> {
    if (!vscode.workspace.isTrusted) { return undefined; }
    const args = taskArguments(definition.command, definition.target);
    if (!args || (await this.cli.resolve()).kind !== 'found') { return undefined; }
    const execution = new vscode.CustomExecution(async resolved => this.terminal(resolved, folder));
    const task = new vscode.Task(definition, folder, name ?? args.join(' '), 'mio', execution);
    if (args[0] === 'build') { task.group = vscode.TaskGroup.Build; }
    if (args[0] === 'test') { task.group = vscode.TaskGroup.Test; }
    return task;
  }

  private terminal(definition: vscode.TaskDefinition, folder: vscode.WorkspaceFolder): vscode.Pseudoterminal {
    const output = new vscode.EventEmitter<string>();
    const exit = new vscode.EventEmitter<number>();
    const cancellation = new vscode.CancellationTokenSource();
    let writeInput: ((input: string) => void) | undefined;
    let closed = false;
    return {
      onDidWrite: output.event,
      onDidClose: exit.event,
      open: () => {
        void this.runTask(definition, folder, cancellation.token, text => {
          if (!closed) { output.fire(text.replace(/\r?\n/gu, '\r\n')); }
        }, write => { writeInput = write; }).then(code => {
          if (!closed) { exit.fire(code); }
        }, error => {
          if (!closed) {
            output.fire(`${error instanceof Error ? error.message : String(error)}\r\n`);
            exit.fire(1);
          }
        }).finally(() => {
          cancellation.dispose();
          output.dispose();
          exit.dispose();
        });
      },
      close: () => {
        closed = true;
        cancellation.cancel();
      },
      handleInput: data => {
        if (data === '\x03') { cancellation.cancel(); }
        else { writeInput?.(data.replace(/\r/g, '\n')); }
      },
    };
  }

  private async runTask(
    definition: vscode.TaskDefinition, folder: vscode.WorkspaceFolder, token: vscode.CancellationToken,
    write: (text: string) => void, onStdin: (input: (text: string) => void) => void,
  ): Promise<number> {
    const args = taskArguments(definition.command, definition.target);
    if (!args || !vscode.workspace.isTrusted || token.isCancellationRequested) { return 1; }
    const resolution = await this.cli.resolve();
    if (resolution.kind !== 'found') { write(resolution.message); return 1; }
    const [command, target] = args;
    const cwd = folder.uri.fsPath;
    const source = path.resolve(cwd, target);
    const resource = target.includes('${') ? folder.uri : vscode.Uri.file(source);
    const config = vscode.workspace.getConfiguration('mio', resource);
    if (command === 'run' || command === 'build') {
      const options = executionOptions(command, definition.options ?? config.get(`${command}.options`), cwd);
      if (!options) { throw new Error(t('commands.invalidOptions', { command })); }
      args.push(...options.args);
      if (command === 'build') {
        const explicitOutput: unknown = definition.output;
        if (typeof explicitOutput === 'string' && explicitOutput.trim()) { args.push('-o', explicitOutput); }
        else if (options.outputSuffix !== undefined && !target.includes('${')) {
          args.push('-o', path.basename(target, path.extname(target)) + options.outputSuffix);
        }
      }
    }
    if (command === 'test') { args.push(...jobsArguments(definition.jobs ?? config.get('test.jobs'))); }
    args.push(...cliLocaleArguments(resource));

    const bunkoAnchor = target.includes('${') ? path.join(cwd, 'main.mio') : command === 'test'
      ? path.join(path.resolve(cwd, target.replace(/(?:^|[/\\])\.\.\.$/u, '')), 'main.mio')
      : source;
    const env = await cliBunkoEnvironment(bunkoAnchor);
    const trace = args.find(arg => arg.startsWith('--record='))?.slice('--record='.length);
    const before = await traceStamp(trace);
    const decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
    const result = await this.runner.run(resolution.executable, args, {
      cwd, env, token, timeoutMs: 0, onStdin,
      onOutput: (stream, chunk) => write(decoders[stream].write(chunk)),
    });
    write(decoders.stdout.end());
    write(decoders.stderr.end());
    if (!result.cancelled && trace) {
      if (command === 'run') { void offerTrace(trace, before); }
      else if (result.code === 0) { void vscode.window.showInformationMessage(t('trace.buildRecorded', { file: trace })); }
    }
    return result.code ?? 1;
  }
}
