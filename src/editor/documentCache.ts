import type { TextDocument } from 'vscode';

const DOCUMENT_CACHE_LIMIT = 24;

export class DocumentCache<T> {
  private readonly entries = new Map<string, { document: WeakRef<TextDocument>; version: number; value: T }>();

  get(document: TextDocument, key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) { return undefined; }
    this.entries.delete(key);
    if (entry.document.deref() !== document || entry.version !== document.version) { return undefined; }
    this.entries.set(key, entry);
    return entry.value;
  }

  set(document: TextDocument, key: string, value: T): void {
    this.entries.delete(key);
    if (this.entries.size >= DOCUMENT_CACHE_LIMIT) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) { this.entries.delete(oldest.value); }
    }
    this.entries.set(key, { document: new WeakRef(document), version: document.version, value });
  }
}

// Share URI strings across editing providers without retaining closed documents.
const documentKeys = new WeakMap<TextDocument, string>();

export function documentKey(document: TextDocument): string {
  let key = documentKeys.get(document);
  if (key === undefined) {
    key = document.uri.toString();
    documentKeys.set(document, key);
  }
  return key;
}
