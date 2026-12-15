import { availableParallelism } from 'node:os';
import { setImmediate } from 'node:timers/promises';
import { documentKey } from '../editor/documentCache';
import { timedAsync } from '../editor/performance';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { MioCliService } from '../cli/cliService';
import { ProcessRunError, type ProcessRunner } from '../cli/processRunner';
import { t } from '../i18n';
import { jobsArguments } from '../cli/commandOptions';
import { cliBunkoEnvironment, cliLocaleArguments } from '../cli/workspaceOptions';
import {
  buildRunPattern,
  isTestFileName,
  isTestFunctionName,
  parseTestReport,
  TestReportError,
  type PackageResult,
} from './testReport';

const TEST_TIMEOUT_MS = 10 * 60_000;
const EXCLUDE_GLOB = '**/{node_modules,.git,build,dist,out,target,vendor}/**';
const REFRESH_DEBOUNCE_MS = 400;

export interface TestRunSummary {
  passed: number;
  failed: number;
  skipped: number;
  errored: number;
}

export interface DiscoveredTest {
  file: string;
  name: string;
  // Zero-based line of the test function, when the language server located it.
  line: number | undefined;
}

export interface TestControllerDependencies {
  output: vscode.OutputChannel;
  runner: ProcessRunner;
  cli: MioCliService;
}

// Integrates `mio test --format=json` with the VS Code Test Explorer.
// Discovery uses the language server's document symbols (real parser, no regular
// expressions); results come only from what the CLI reports. Per-test source
// locations are only known for tests discovered through the language server.
export class MioTestController implements vscode.Disposable {
  private readonly controller: vscode.TestController;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly reloadTimers = new Map<string, NodeJS.Timeout>();

  private readonly documents = new Map<string, vscode.TextDocument>();
  private readonly indexed = new WeakMap<vscode.TextDocument, { version: number; server: number }>();
  private readonly resolving = new Map<string, Promise<void>>();
  private readonly symbolQueue = new Set<vscode.TextDocument>();
  private draining = false;
  private discoveredFiles = new Set<string>();
  private discovering: Promise<void> | undefined;
  private fileChanges: Map<string, vscode.Uri | undefined> | undefined;
  private scanTimer: NodeJS.Timeout | undefined;
  private jobsSupport: { executable: string; result: Promise<boolean> } | undefined;
  private server = 0;
  private ready = false;
  private disposed = false;

  constructor(private readonly deps: TestControllerDependencies) {
    this.controller = vscode.tests.createTestController('mio', 'Mio');
    this.controller.resolveHandler = async (item) => {
      if (!item) { await this.discoverFiles(); }
      else if (item.uri && this.ready) {
        const document = this.documents.get(item.id) ?? await vscode.workspace.openTextDocument(item.uri).then(
          opened => opened, () => undefined,
        );
        if (document) { await this.loadTests(item, document); }
      }
    };
    this.controller.refreshHandler = () => this.refresh();
    this.controller.createRunProfile(
      t('testing.runProfile'), vscode.TestRunProfileKind.Run,
      async (request, token) => { await this.runRequest(request, token); }, true,
    );

    const remember = (document: vscode.TextDocument): void => {
      if (!isTestFileName(document.uri.path) || document.uri.scheme !== 'file') { return; }
      const key = documentKey(document);
      this.documents.set(key, document);
      this.upsertFile(document.uri);
      this.scheduleReload(document);
    };
    for (const document of vscode.workspace.textDocuments) { remember(document); }
    const watcher = vscode.workspace.createFileSystemWatcher('**/*_test.mio');
    this.disposables.push(
      watcher,
      watcher.onDidCreate(uri => {
        const key = uri.toString();
        this.fileChanges?.set(key, uri);
        this.discoveredFiles.add(key);
        this.upsertFile(uri);
      }),
      watcher.onDidDelete(uri => {
        const key = uri.toString();
        this.fileChanges?.set(key, undefined);
        this.discoveredFiles.delete(key);
        this.controller.items.delete(key);
      }),
      watcher.onDidChange(uri => {
        const document = this.documents.get(uri.toString());
        if (document) { this.scheduleReload(document); }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.scheduleDiscovery()),
      vscode.workspace.onDidOpenTextDocument(remember),
      vscode.workspace.onDidCloseTextDocument(document => {
        if (!isTestFileName(document.uri.path)) { return; }
        const key = documentKey(document);
        if (this.documents.get(key) !== document) { return; }
        this.documents.delete(key);
        this.symbolQueue.delete(document);
        if (!this.discoveredFiles.has(key) && !vscode.workspace.getWorkspaceFolder(document.uri)) {
          this.controller.items.delete(key);
        }
        const timer = this.reloadTimers.get(key);
        if (timer) { clearTimeout(timer); }
        this.reloadTimers.delete(key);
      }),
      vscode.workspace.onDidChangeTextDocument(event => {
        if (event.contentChanges.length && isTestFileName(event.document.uri.path)) {
          this.scheduleReload(event.document);
        }
      }),
      this.controller,
    );
  }

  setLanguageServerReady(ready: boolean): void {
    if (ready === this.ready) { return; }
    this.ready = ready;
    this.server++;
    if (ready) {
      void this.indexOpenDocuments();
      this.scheduleDiscovery();
    }
  }

  invalidateCli(): void { this.jobsSupport = undefined; }

  async refresh(): Promise<void> {
    await Promise.all([this.indexOpenDocuments(), this.discoverFiles()]);
  }

  // Snapshot of the tests currently shown in the Test Explorer.
  getDiscoveredTests(): DiscoveredTest[] {
    const tests: DiscoveredTest[] = [];
    this.controller.items.forEach((file) => {
      file.children.forEach((child) => {
        tests.push({
          file: file.uri?.fsPath ?? file.label,
          name: child.label,
          line: child.range?.start.line,
        });
      });
    });
    return tests;
  }

  // Runs every discovered test file exactly like the "Run All Tests" action.
  async runAll(token?: vscode.CancellationToken): Promise<TestRunSummary> {
    const source = new vscode.CancellationTokenSource();
    try {
      return await this.runRequest(
        new vscode.TestRunRequest(),
        token ?? source.token,
      );
    } finally {
      source.dispose();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    if (this.scanTimer) { clearTimeout(this.scanTimer); }
    for (const timer of this.reloadTimers.values()) {
      clearTimeout(timer);
    }
    this.reloadTimers.clear();
    this.symbolQueue.clear();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  // ---- discovery ----

  private scheduleDiscovery(): void {
    if (this.scanTimer) { clearTimeout(this.scanTimer); }
    this.scanTimer = setTimeout(() => {
      this.scanTimer = undefined;
      void this.discoverFiles().catch(() => undefined);
    }, REFRESH_DEBOUNCE_MS);
    this.scanTimer.unref();
  }

  private discoverFiles(): Promise<void> {
    if (this.discovering) { return this.discovering; }
    const changes = new Map<string, vscode.Uri | undefined>();
    this.fileChanges = changes;
    const work = timedAsync('testFileDiscovery', async () => {
      const uris = await vscode.workspace.findFiles('**/*_test.mio', EXCLUDE_GLOB);
      if (this.disposed) { return; }
      const known = new Set<string>();
      for (const [index, uri] of uris.entries()) {
        if (index % 64 === 0) {
          await setImmediate();
          if (this.disposed) { return; }
        }
        const key = uri.toString();
        if (changes.has(key) && !changes.get(key)) { continue; }
        known.add(key);
        this.upsertFile(uri);
      }
      for (const [key, uri] of changes) {
        if (uri) { known.add(key); } else { known.delete(key); }
      }
      for (const key of this.discoveredFiles) {
        if (!known.has(key) && !this.documents.has(key)) { this.controller.items.delete(key); }
      }
      this.discoveredFiles = known;
    });
    this.discovering = work.finally(() => {
      this.discovering = undefined;
      this.fileChanges = undefined;
    });
    return this.discovering;
  }

  private async indexOpenDocuments(): Promise<void> {
    for (const document of this.documents.values()) {
      if (!this.ready || this.disposed) { return; }
      if (!document.isClosed) { await this.loadTests(this.upsertFile(document.uri), document); }
      await setImmediate();
    }
  }

  private upsertFile(uri: vscode.Uri): vscode.TestItem {
    const id = uri.toString();
    const existing = this.controller.items.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const item = this.controller.createTestItem(id, path.basename(uri.fsPath), uri);
    item.canResolveChildren = true;
    this.controller.items.add(item);
    return item;
  }

  // Debounced per file: a change to one test file must not cancel a pending
  // reload of another.
  private scheduleReload(document: vscode.TextDocument): void {
    if (!this.ready || document.uri.scheme !== 'file') { return; }
    const key = documentKey(document);
    const pending = this.reloadTimers.get(key);
    if (pending) { clearTimeout(pending); }
    const timer = setTimeout(() => {
      this.reloadTimers.delete(key);
      if (this.ready && !document.isClosed && this.documents.get(key) === document) {
        const item = this.controller.items.get(key);
        if (item) {
          this.symbolQueue.add(document);
          void this.drainSymbolQueue();
        }
      }
    }, REFRESH_DEBOUNCE_MS);
    timer.unref();
    this.reloadTimers.set(key, timer);
  }

  private async drainSymbolQueue(): Promise<void> {
    if (this.draining) { return; }
    this.draining = true;
    try {
      for (const document of this.symbolQueue) {
        this.symbolQueue.delete(document);
        if (!this.ready || this.disposed || document.isClosed) { continue; }
        const item = this.controller.items.get(documentKey(document));
        if (item) { await this.loadTests(item, document); }
        await setImmediate();
      }
    } finally {
      this.draining = false;
    }
  }

  private async loadTests(item: vscode.TestItem, document: vscode.TextDocument): Promise<void> {
    const pending = this.resolving.get(item.id);
    if (pending) { await pending; }
    if (!this.ready || document.isClosed || this.controller.items.get(item.id) !== item) { return; }
    const version = document.version;
    const server = this.server;
    const current = this.indexed.get(document);
    if (current?.version === version && current.server === server) { return; }
    const active = this.resolving.get(item.id);
    if (active) { return active; }
    const work = timedAsync('testDocumentSymbols', async () => {
      const symbols = await vscode.commands.executeCommand<Array<vscode.DocumentSymbol | vscode.SymbolInformation>>(
        'vscode.executeDocumentSymbolProvider', document.uri,
      ).then(result => result, () => undefined);
      if (!symbols || !this.ready || document.isClosed || document.version !== version ||
          this.server !== server || this.controller.items.get(item.id) !== item) { return; }
      this.applySymbols(item, symbols);
      this.indexed.set(document, { version, server });
    }).finally(() => this.resolving.delete(item.id));
    this.resolving.set(item.id, work);
    await work;
  }

  private applySymbols(item: vscode.TestItem, symbols: Array<vscode.DocumentSymbol | vscode.SymbolInformation>): void {
    const found = new Map<string, vscode.Range>();
    for (const symbol of symbols) {
      if (
        symbol.kind === vscode.SymbolKind.Function &&
        isTestFunctionName(symbol.name)
      ) {
        const range =
          'selectionRange' in symbol ? symbol.selectionRange : symbol.location.range;
        found.set(symbol.name.replace(/\(.*$/u, ''), range);
      }
    }
    for (const [childId] of item.children) {
      const name = childId.slice(childId.indexOf('#') + 1);
      if (!found.has(name)) {
        item.children.delete(childId);
      }
    }
    for (const [name, range] of found) {
      const child = this.ensureChild(item, name);
      child.range = range;
    }
  }

  private ensureChild(file: vscode.TestItem, name: string): vscode.TestItem {
    const id = `${file.id}#${name}`;
    const existing = file.children.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const child = this.controller.createTestItem(id, name, file.uri);
    file.children.add(child);
    return child;
  }

  // ---- execution ----

  private async runRequest(
    request: vscode.TestRunRequest,
    token: vscode.CancellationToken,
  ): Promise<TestRunSummary> {
    const run = this.controller.createTestRun(request);
    const summary: TestRunSummary = { passed: 0, failed: 0, skipped: 0, errored: 0 };
    try {
      await this.execute(request, countingRun(run, summary), token);
    } finally {
      run.end();
    }
    return summary;
  }

  private async execute(
    request: vscode.TestRunRequest,
    run: vscode.TestRun,
    token: vscode.CancellationToken,
  ): Promise<void> {
    if (!request.include) { await this.discoverFiles(); }
    if (this.disposed || token.isCancellationRequested) { return; }
    const resolution = await this.deps.cli.resolve();
    if (this.disposed || token.isCancellationRequested) { return; }
    const selected = this.collect(request);
    if (resolution.kind !== 'found') {
      this.deps.cli.showProblem(resolution);
      for (const item of selected) {
        run.errored(item, new vscode.TestMessage(resolution.message));
      }
      return;
    }

    // Group by package directory. Selecting a file or the root runs the whole
    // package (the CLI filters by test name only); selecting individual tests
    // narrows the run with --run.
    type TestGroup = { whole: boolean; names: string[]; items: vscode.TestItem[] };
    const groups = new Map<string, TestGroup>();
    for (const item of selected) {
      if (item.uri === undefined) {
        continue;
      }
      const directory = path.dirname(item.uri.fsPath);
      const group = groups.get(directory) ?? { whole: false, names: [], items: [] };
      const isTest = item.id.includes('#');
      if (isTest) {
        group.names.push(item.label);
      } else {
        group.whole = true;
      }
      group.items.push(item);
      groups.set(directory, group);
    }

    const scope = selected[0]?.uri;
    const configuredJobs = vscode.workspace.getConfiguration('mio', scope).get<number>('test.jobs', 0);
    const jobs = Number.isSafeInteger(configuredJobs) && configuredJobs > 0 ? configuredJobs
      : groups.size > 1 && await this.supportsParallelTests(resolution.executable)
        ? Math.min(4, availableParallelism()) : 1;
    const pending = groups.entries();
    const runPackage = async ([directory, group]: [string, TestGroup]): Promise<void> => {
      if (token.isCancellationRequested) {
        return;
      }
      for (const item of group.items) {
        run.enqueued(item);
        run.started(item);
      }
      const args = ['test', directory];
      const pattern = group.whole ? undefined : buildRunPattern(group.names);
      if (pattern !== undefined) {
        args.push(`--run=${pattern}`);
      }
      const uri = group.items[0]?.uri;
      // Each invocation tests one package. The bounded worker pool below
      // provides package parallelism without spawning nested worker pools.
      const groupJobs = vscode.workspace.getConfiguration('mio', uri).get<number>('test.jobs', 0);
      args.push('--format=json', ...jobsArguments(groupJobs > 0 ? groupJobs : jobs), ...cliLocaleArguments(uri));
      this.deps.output.appendLine(`> mio ${args.join(' ')}`);
      const sample = group.items[0]?.uri?.fsPath ?? directory;

      let stdout: string;
      try {
        const result = await this.deps.runner.run(resolution.executable, args, {
          cwd: directory,
          env: await cliBunkoEnvironment(sample),
          timeoutMs: TEST_TIMEOUT_MS,
          token,
        });
        if (result.cancelled) {
          return;
        }
        stdout = result.stdout;
        run.appendOutput(stdout.replace(/\r?\n/gu, '\r\n'));
        if (result.timedOut) {
          this.fail(run, group.items, t('testing.timedOut'));
          return;
        }
        if (stdout.trim() === '') {
          this.fail(run, group.items, result.stderr.trim() || t('testing.noOutput'));
          return;
        }
      } catch (error) {
        const message = error instanceof ProcessRunError ? error.message : String(error);
        this.fail(run, group.items, message);
        return;
      }
      let packages: PackageResult[];
      try {
        packages = parseTestReport(stdout);
      } catch (error) {
        const message = error instanceof TestReportError ? error.message : String(error);
        this.fail(run, group.items, message);
        return;
      }
      this.report(run, directory, group.items, packages);
    };

    const workers = Math.min(groups.size, jobs);
    await Promise.all(Array.from({ length: workers }, async () => {
      for (let next = pending.next(); !next.done && !token.isCancellationRequested; next = pending.next()) {
        await runPackage(next.value);
      }
    }));
  }

  private supportsParallelTests(executable: string): Promise<boolean> {
    if (this.jobsSupport?.executable !== executable) {
      const result = this.deps.runner.run(executable, ['help', 'test'], { timeoutMs: 3_000, maxOutputBytes: 32_768 })
        .then(output => output.code === 0 && /--jobs\b/u.test(output.stdout), () => false);
      this.jobsSupport = { executable, result };
    }
    return this.jobsSupport.result;
  }

  private collect(request: vscode.TestRunRequest): vscode.TestItem[] {
    const excluded = new Set((request.exclude ?? []).map((item) => item.id));
    const roots: vscode.TestItem[] = [];
    if (request.include !== undefined) {
      roots.push(...request.include);
    } else {
      this.controller.items.forEach((item) => roots.push(item));
    }
    return roots.filter((item) => !excluded.has(item.id));
  }

  private fail(run: vscode.TestRun, items: vscode.TestItem[], message: string): void {
    for (const item of items) {
      run.errored(item, new vscode.TestMessage(message));
    }
  }

  private report(
    run: vscode.TestRun,
    directory: string,
    requested: vscode.TestItem[],
    packages: PackageResult[],
  ): void {
    for (const pkg of packages) {
      if (pkg.compileError !== undefined) {
        // Compilation failed: nothing ran, so this is an error, not a test failure.
        this.fail(run, requested, t('testing.compilationFailed', { error: pkg.compileError }));
        continue;
      }
      for (const result of pkg.tests) {
        const uri = vscode.Uri.file(path.resolve(directory, result.file));
        const fileItem = this.upsertFile(uri);
        const item = this.ensureChild(fileItem, result.name);
        const duration = result.durationMs;
        if (result.outcome === 'passed') {
          run.passed(item, duration);
        } else if (result.outcome === 'skipped') {
          run.skipped(item);
        } else {
          const messages =
            result.messages.length === 0 ? [t('testing.testFailed')] : result.messages;
          run.failed(
            item,
            messages.map((text) => {
              const message = new vscode.TestMessage(text);
              if (item.uri !== undefined && item.range !== undefined) {
                message.location = new vscode.Location(item.uri, item.range);
              }
              return message;
            }),
            duration,
          );
        }
      }
    }
  }
}

// Wraps a TestRun so every reported state is also counted.
function countingRun(run: vscode.TestRun, summary: TestRunSummary): vscode.TestRun {
  return new Proxy(run, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') {
        return value;
      }
      const bound = (value as (...args: unknown[]) => unknown).bind(target);
      switch (property) {
        case 'passed':
          return (...args: unknown[]) => {
            summary.passed += 1;
            return bound(...args);
          };
        case 'failed':
          return (...args: unknown[]) => {
            summary.failed += 1;
            return bound(...args);
          };
        case 'skipped':
          return (...args: unknown[]) => {
            summary.skipped += 1;
            return bound(...args);
          };
        case 'errored':
          return (...args: unknown[]) => {
            summary.errored += 1;
            return bound(...args);
          };
        default:
          return bound;
      }
    },
  });
}
