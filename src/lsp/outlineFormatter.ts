export interface OutlinePosition {
  readonly line: number;
  readonly character: number;
}

export interface OutlineRange {
  readonly start: OutlinePosition;
  readonly end: OutlinePosition;
}

export interface OutlineSymbolLike {
  name: string;
  detail: string;
  kind: number;
  range: OutlineRange;
  selectionRange: OutlineRange;
  children: OutlineSymbolLike[];
}

// Numeric values of vscode.SymbolKind (0-based, distinct from 1-based LSP SymbolKind)
// kept as constants so this formatter can run in plain Node unit tests.
const SYMBOL_KIND_CLASS = 4;
const SYMBOL_KIND_METHOD = 5;
const SYMBOL_KIND_PROPERTY = 6;
const SYMBOL_KIND_FIELD = 7;
const SYMBOL_KIND_ENUM = 9;
const SYMBOL_KIND_INTERFACE = 10;
const SYMBOL_KIND_FUNCTION = 11;
const SYMBOL_KIND_VARIABLE = 12;
const SYMBOL_KIND_CONSTANT = 13;
const SYMBOL_KIND_ENUM_MEMBER = 21;
const SYMBOL_KIND_STRUCT = 22;
const SYMBOL_KIND_TYPE_PARAMETER = 25;

function normalizeMapSyntax(text: string): string {
  // Normalize constructor-style Map[K, V] if any older server emits it.
  return text.replace(/\bMap\[([^[\]]+)\]/gu, 'Map<$1>');
}

function stripLeadingName(detail: string, name: string): string {
  if (name !== '' && detail.startsWith(name)) {
    return detail.slice(name.length);
  }
  return detail;
}

export function formatOutlineDetail(
  symbol: Pick<OutlineSymbolLike, 'name' | 'detail' | 'kind'>,
  parentName?: string,
): string {
  const raw = normalizeMapSyntax(symbol.detail ?? '').trim();
  if (raw === '') {
    return '';
  }

  switch (symbol.kind) {
    case SYMBOL_KIND_FUNCTION:
    case SYMBOL_KIND_METHOD:
      return stripLeadingName(raw, symbol.name);

    case SYMBOL_KIND_STRUCT:
    case SYMBOL_KIND_ENUM:
    case SYMBOL_KIND_CLASS:
    case SYMBOL_KIND_INTERFACE:
      return stripLeadingName(raw, symbol.name);

    case SYMBOL_KIND_ENUM_MEMBER: {
      if (
        (parentName !== undefined && raw === `${parentName}.${symbol.name}`) ||
        (raw.endsWith(`.${symbol.name}`) && !raw.includes('('))
      ) {
        return '';
      }
      return raw;
    }

    case SYMBOL_KIND_VARIABLE:
    case SYMBOL_KIND_CONSTANT:
    case SYMBOL_KIND_FIELD:
    case SYMBOL_KIND_PROPERTY:
      return raw.startsWith(':') ? raw : `: ${raw}`;

    default:
      return raw;
  }
}

function compareRanges(a: OutlineRange, b: OutlineRange): number {
  if (a.start.line !== b.start.line) {
    return a.start.line - b.start.line;
  }
  return a.start.character - b.start.character;
}

function formatSymbolTree<T extends OutlineSymbolLike>(
  symbols: readonly T[],
  parentKind?: number,
  parentName?: string,
): T[] {
  const isFunctionParent =
    parentKind === SYMBOL_KIND_FUNCTION || parentKind === SYMBOL_KIND_METHOD;
  const formatted: T[] = [];

  for (const symbol of symbols) {
    if (symbol.kind === SYMBOL_KIND_TYPE_PARAMETER) {
      continue;
    }
    if (isFunctionParent && symbol.kind === SYMBOL_KIND_VARIABLE) {
      continue;
    }

    symbol.detail = formatOutlineDetail(symbol, parentName);
    if (Array.isArray(symbol.children) && symbol.children.length > 0) {
      symbol.children = formatSymbolTree(symbol.children, symbol.kind, symbol.name);
    }
    formatted.push(symbol);
  }

  formatted.sort((a, b) => compareRanges(a.range, b.range));
  return formatted;
}

export function isDocumentSymbolArray(
  symbols: readonly unknown[],
): symbols is OutlineSymbolLike[] {
  if (symbols.length === 0) {
    return true;
  }
  const first = symbols[0];
  return (
    typeof first === 'object' &&
    first !== null &&
    'selectionRange' in first &&
    'children' in first
  );
}

export function formatDocumentSymbols<T extends readonly unknown[]>(
  symbols: T | undefined | null,
): T | undefined | null {
  if (!symbols || symbols.length === 0 || !isDocumentSymbolArray(symbols)) {
    return symbols;
  }
  return formatSymbolTree(symbols) as unknown as T;
}
