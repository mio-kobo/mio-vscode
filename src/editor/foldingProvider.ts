import { setImmediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { DocumentCache, documentKey } from './documentCache';
import { timed, timedAsync } from './performance';
import * as vscode from 'vscode';

interface Bracket {
  character: '{' | '[' | '(';
  line: number;
  index: number;
}

// 轻量扫描 Mio 源码的括号与块注释，提供语法级折叠范围。
export class MioFoldingRangeProvider implements vscode.FoldingRangeProvider {
  private readonly cache = new DocumentCache<vscode.FoldingRange[]>();

  async provideFoldingRanges(
    document: vscode.TextDocument,
    _context: vscode.FoldingContext,
    token: vscode.CancellationToken,
  ): Promise<vscode.FoldingRange[] | undefined> {
    if (token.isCancellationRequested || document.lineCount > 20_000 ||
        document.offsetAt(new vscode.Position(document.lineCount - 1, Number.MAX_SAFE_INTEGER)) > 512 * 1024) { return undefined; }
    const key = documentKey(document);
    const cached = this.cache.get(document, key);
    if (cached) { return timed('foldingCacheHit', () => cached); }
    const version = document.version;
    const ranges = await timedAsync('foldingScan', () => this.scan(document, token));
    if (document.isClosed || document.version !== version || token.isCancellationRequested) { return undefined; }
    if (ranges) { this.cache.set(document, key, ranges); }
    return ranges;
  }

  private async scan(document: vscode.TextDocument, token: vscode.CancellationToken): Promise<vscode.FoldingRange[] | undefined> {
    const version = document.version;
    const lines = document.getText().split(/\r?\n/);
    const ranges: vscode.FoldingRange[] = [];
    const stack: Bracket[] = [];
    const openings: Record<Bracket['character'], Bracket[]> = { '{': [], '[': [], '(': [] };
    let deadline = performance.now() + 4;

    let inBlockComment = false;
    let blockCommentStart = -1;
    let inString = false;
    let inRune = false;
    let escaped = false;

    const addRange = (
      start: number,
      end: number,
      kind?: vscode.FoldingRangeKind,
    ): void => {
      if (start >= end) {
        return;
      }
      ranges.push(new vscode.FoldingRange(start, end, kind));
    };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (token.isCancellationRequested) { return undefined; }
      const line = lines[lineIndex] ?? '';
      for (let column = 0; column < line.length; column += 1) {
        if ((column & 1023) === 0 && performance.now() >= deadline) {
          await setImmediate();
          if (document.isClosed || document.version !== version || token.isCancellationRequested) { return undefined; }
          deadline = performance.now() + 4;
        }
        const character = line[column];
        if (character === undefined) {
          break;
        }
        const next = line[column + 1];

        if (inBlockComment) {
          if (character === '*' && next === '/') {
            inBlockComment = false;
            addRange(
              blockCommentStart,
              lineIndex,
              vscode.FoldingRangeKind.Comment,
            );
            blockCommentStart = -1;
            column += 1;
          }
          continue;
        }

        if (inString || inRune) {
          if (escaped) {
            escaped = false;
            continue;
          }
          if (character === '\\') {
            escaped = true;
            continue;
          }
          if (inString && character === '"') {
            inString = false;
            continue;
          }
          if (inRune && character === "'") {
            inRune = false;
            continue;
          }
          continue;
        }

        if (character === '/' && next === '/') {
          break;
        }
        if (character === '/' && next === '*') {
          inBlockComment = true;
          blockCommentStart = lineIndex;
          column += 1;
          continue;
        }
        if (character === '"') {
          inString = true;
          continue;
        }
        if (character === "'") {
          inRune = true;
          continue;
        }

        if (
          character === '{' ||
          character === '[' ||
          character === '('
        ) {
          const opening: Bracket = { character, line: lineIndex, index: stack.length };
          stack.push(opening);
          openings[character].push(opening);
          continue;
        }

        if (
          character === '}' ||
          character === ']' ||
          character === ')'
        ) {
          const expected =
            character === '}'
              ? '{'
              : character === ']'
                ? '['
                : '(';
          const open = openings[expected].at(-1);
          if (open) {
            while (stack.length > open.index) {
              const bracket = stack.pop()!;
              openings[bracket.character].pop();
            }
            addRange(open.line, lineIndex);
          }
        }
      }

      // Mio 字符串和 rune 不能跨行；行末复位，避免错误状态影响下一行。
      if (inString || inRune) {
        inString = false;
        inRune = false;
        escaped = false;
      }
    }

    if (inBlockComment && blockCommentStart >= 0) {
      addRange(
        blockCommentStart,
        lines.length - 1,
        vscode.FoldingRangeKind.Comment,
      );
    }

    ranges.sort((left, right) =>
      left.start === right.start
        ? right.end - left.end
        : left.start - right.start,
    );
    return ranges;
  }
}
