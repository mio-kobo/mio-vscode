import * as vscode from 'vscode';
import { importPrefix, smartCandidates, type EditingOptions } from './context';
import { DocumentCache, documentKey } from './documentCache';
import { timed } from './performance';

export const MAX_CONTEXT_LENGTH = 128 * 1024;
const POSITION_CACHE_LIMIT = 8;
const MAX_LINE_LENGTH = 4096;

interface CompletionContext {
  imported?: ReturnType<typeof importPrefix>;
  word: string;
  candidates: ReturnType<typeof smartCandidates>;
}

const empty: CompletionContext = { word: '', candidates: [] };
const cache = new DocumentCache<Map<string, CompletionContext>>();

/** Shared by local completion and LSP duplicate filtering. */
export function completionContext(document: vscode.TextDocument, position: vscode.Position, options: EditingOptions): CompletionContext {
  const offset = document.offsetAt(position);
  if (offset > MAX_CONTEXT_LENGTH || document.offsetAt(new vscode.Position(position.line, MAX_LINE_LENGTH + 1)) -
    document.offsetAt(new vscode.Position(position.line, 0)) > MAX_LINE_LENGTH) { return empty; }

  const key = documentKey(document);
  const positions = cache.get(document, key) ?? new Map<string, CompletionContext>();
  const settings = `${offset}:${options.smartSnippets}:${options.autoInsertParentheses}`;
  const previous = positions.get(settings);
  if (previous) {
    positions.delete(settings);
    positions.set(settings, previous);
    return timed('completionContextCacheHit', () => previous);
  }
  const result = timed('completionContextParse', () => {
    const line = document.lineAt(position.line).text;
    const before = line.slice(0, position.character);
    const word = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(before)?.[0] ?? '';
    // A valid import prefix cannot cross a newline. Most positions need
    // neither an import scan nor a snippet scan.
    const imported = before.includes('"')
      ? importPrefix(document.getText(new vscode.Range(new vscode.Position(0, 0), position)))
      : undefined;
    const candidates = options.smartSnippets && word
      ? smartCandidates(document.getText(new vscode.Range(new vscode.Position(0, 0), position.translate(0, -word.length))),
        word, line.slice(position.character), options)
      : [];
    return { imported, word, candidates };
  });
  if (positions.size >= POSITION_CACHE_LIMIT) {
    const oldest = positions.keys().next();
    if (!oldest.done) { positions.delete(oldest.value); }
  }
  positions.set(settings, result);
  cache.set(document, key, positions);
  return result;
}
