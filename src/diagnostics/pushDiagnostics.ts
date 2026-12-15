import { documentKey } from '../editor/documentCache';
import { MioTextTabs } from '../editor/textTabs';
import { timedAsync } from '../editor/performance';
import * as vscode from 'vscode';
// Re-exported by the declared dependency; vscode-languageserver-protocol is
// only a transitive dependency and is not listed in package.json.
import type { PublishDiagnosticsParams } from 'vscode-languageclient/node';

/** Keep protocol version information until asynchronous diagnostic conversion finishes. */
export class MioPushDiagnostics implements vscode.Disposable {
  private readonly collection = vscode.languages.createDiagnosticCollection('mio-lsp');
  private epoch = 0;
  private readonly latest = new Map<string, number>();
  private readonly snapshots = new Map<string, { document: vscode.TextDocument; version: number; diagnostics: vscode.Diagnostic[] }>();
  private readonly documents = new Map<string, vscode.TextDocument>();
  private readonly listeners: vscode.Disposable[];
  private readonly tabs: MioTextTabs;
  private disposed = false;

  constructor(tabs?: MioTextTabs) {
    this.tabs = tabs ?? new MioTextTabs();
    const opened = (document: vscode.TextDocument): void => {
      if (document.languageId === 'mio' || document.languageId === 'mio-test') {
        this.documents.set(documentKey(document), document);
      }
    };
    for (const document of vscode.workspace.textDocuments) { opened(document); }
    this.listeners = [
      this.tabs.onDidChange(({ uri, key, open }) => {
        if (!open) {
          if (this.collection.has(uri)) { this.collection.delete(uri); }
          return;
        }
        const snapshot = this.snapshots.get(key);
        if (snapshot && !snapshot.document.isClosed && snapshot.document.version === snapshot.version) {
          this.collection.set(uri, snapshot.diagnostics);
        }
      }),
      vscode.workspace.onDidOpenTextDocument(opened),
      vscode.workspace.onDidCloseTextDocument(document => {
        const key = documentKey(document);
        if (this.documents.get(key) !== document) { return; }
        this.documents.delete(key);
        this.invalidate(document, key);
      }),
      vscode.workspace.onDidChangeTextDocument(event => {
        if (!event.contentChanges.length || (event.document.languageId !== 'mio' && event.document.languageId !== 'mio-test')) { return; }
        this.invalidate(event.document, documentKey(event.document));
      }),
    ];
    if (!tabs) { this.listeners.push(this.tabs); }
  }

  private invalidate(document: vscode.TextDocument, key: string): void {
    this.latest.delete(key);
    this.snapshots.delete(key);
    if (this.collection.has(document.uri)) { this.collection.delete(document.uri); }
  }
  async accept(params: PublishDiagnosticsParams, convert: () => Promise<vscode.Diagnostic[]>, enabled: () => boolean): Promise<void> {
    const document = this.documents.get(params.uri);
    if (this.disposed || !enabled() || !document || document.isClosed || (params.version !== undefined && params.version !== document.version)) { return; }
    const version = document.version;
    const epoch = ++this.epoch;
    this.latest.set(params.uri, epoch);
    const diagnostics = await timedAsync('lspDiagnosticConversion', convert);
    if (this.disposed || !enabled() || document.isClosed || document.version !== version || this.latest.get(params.uri) !== epoch) { return; }
    this.snapshots.set(params.uri, { document, version, diagnostics });
    if (this.tabs.has(params.uri)) { this.collection.set(document.uri, diagnostics); }
  }
  clear(): void { this.latest.clear(); this.snapshots.clear(); if (!this.disposed) { this.collection.clear(); } }
  dispose(): void {
    this.disposed = true;
    this.latest.clear();
    this.documents.clear();
    this.snapshots.clear();
    for (const listener of this.listeners) { listener.dispose(); }
    this.collection.dispose();
  }
}
