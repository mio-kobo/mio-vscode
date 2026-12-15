import * as vscode from 'vscode';

/** Tracks text tab counts across split editors and coalesces moves within one event. */
export class MioTextTabs implements vscode.Disposable {
  private readonly entries = new Map<vscode.Tab, { key: string; uri: vscode.Uri }>();
  private readonly counts = new Map<string, number>();
  private readonly changes = new vscode.EventEmitter<{ key: string; uri: vscode.Uri; open: boolean }>();
  readonly onDidChange = this.changes.event;
  private readonly subscription: vscode.Disposable;

  constructor() {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) { this.update(tab, true); }
    }
    this.subscription = vscode.window.tabGroups.onDidChangeTabs(event => {
      const touched = new Map<string, { uri: vscode.Uri; wasOpen: boolean }>();
      for (const tab of event.closed) { this.update(tab, false, touched); }
      for (const tab of event.opened) { this.update(tab, true, touched); }
      for (const tab of event.changed) { this.update(tab, true, touched); }
      for (const [key, state] of touched) {
        const open = this.has(key);
        if (open !== state.wasOpen) { this.changes.fire({ key, uri: state.uri, open }); }
      }
    });
  }

  has(key: string): boolean {
    return this.counts.has(key);
  }

  private update(tab: vscode.Tab, open: boolean, touched?: Map<string, { uri: vscode.Uri; wasOpen: boolean }>): void {
    const previous = this.entries.get(tab);
    const incoming = open && tab.input instanceof vscode.TabInputText ? tab.input.uri : undefined;
    if (previous?.uri === incoming) { return; }
    const key = incoming?.toString();
    if (previous && previous.key === key && incoming) {
      this.entries.set(tab, { key: previous.key, uri: incoming });
      return;
    }
    if (previous) {
      if (!touched?.has(previous.key)) { touched?.set(previous.key, { uri: previous.uri, wasOpen: true }); }
      this.entries.delete(tab);
      const count = this.counts.get(previous.key)! - 1;
      if (count) { this.counts.set(previous.key, count); }
      else { this.counts.delete(previous.key); }
    }
    if (key !== undefined && incoming) {
      const count = this.counts.get(key) ?? 0;
      if (!touched?.has(key)) { touched?.set(key, { uri: incoming, wasOpen: count > 0 }); }
      this.entries.set(tab, { key, uri: incoming });
      this.counts.set(key, count + 1);
    }
  }

  dispose(): void {
    this.subscription.dispose();
    this.changes.dispose();
    this.entries.clear();
    this.counts.clear();
  }
}
