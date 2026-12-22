import { scan } from './context';

/** 模块短名索引：支持从工作区 / bunko/kiso 动态汇总的模块路径与导出符号表。 */
export interface AutoImportIndex {
  /** 所有已知模块路径（如 `kiso/encoding/json`）。 */
  readonly modules: readonly string[];
  /** 可选：模块路径 -> 导出符号集合（用于同名冲突消歧）。 */
  readonly exports?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 文档中以偏移量表示的最小文本替换。 */
export interface TextOffsetEdit {
  readonly start: number;
  readonly end: number;
  readonly newText: string;
}

/** 文档中检测到的 `ident.member` 合格引用。 */
export interface QualifiedRef {
  readonly name: string;
  readonly member: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
}

/** 未导入模块引用（可能是唯一匹配，也可能是多候选歧义）。 */
export interface MissingImport {
  readonly name: string;
  readonly member: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly candidates: readonly string[];
}

export interface AutoImportOptions {
  /** 是否自动补齐唯一匹配的缺失 `yobu`。 */
  readonly autoImport?: boolean;
  /** 是否清理未使用的 `yobu`。 */
  readonly pruneUnused?: boolean;
  /** 清理范围：`kiso` 仅清理标准库 `kiso/*`；`known` 清理所有已知模块；`none` 不清理。 */
  readonly pruneScope?: 'kiso' | 'known' | 'none';
}

export interface AutoImportPlan {
  readonly edits: TextOffsetEdit[];
  readonly added: string[];
  readonly removed: string[];
  readonly missing: MissingImport[];
  readonly ambiguous: MissingImport[];
}

/** Mio 关键字，避免误识别为模块短名。 */
const MIO_KEYWORDS = new Set([
  'kaku', 'teisu', 'waza', 'moshi', 'aida', 'sore', 'yobu', 'kaesu',
  'kata', 'sentaku', 'awase', 'baai', 'koukai', 'nukeru', 'tsuzuku',
  'yuzuru', 'hontou', 'uso', 'nashi', 'unit',
]);

/** 从模块源码中提取 `koukai` 导出符号名（忽略注释和字符串）。 */
export function extractExportedSymbols(source: string): Set<string> {
  const masked = scan(source).code;
  const symbols = new Set<string>();
  const pattern = /\bkoukai\s+(?:waza|kaku|teisu|awase|baai)\s+([\p{L}_][\p{L}\p{N}_]*)/gu;
  for (const match of masked.matchAll(pattern)) {
    if (match[1]) { symbols.add(match[1]); }
  }
  return symbols;
}

/** 计算模块路径的短名（最后一段路径），过滤非法标识符或备份文件名。 */
export function moduleShortName(modulePath: string): string | undefined {
  const slash = modulePath.lastIndexOf('/');
  const segment = slash >= 0 ? modulePath.slice(slash + 1) : modulePath;
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(segment)) { return undefined; }
  return segment;
}

/** 构建 `短名 -> 模块路径[]` 的确定性映射。 */
export function buildShortNameMap(modules: readonly string[]): Map<string, string[]> {
  const map = new Map<string, Set<string>>();
  for (const modulePath of modules) {
    const shortName = moduleShortName(modulePath);
    if (!shortName) { continue; }
    let bucket = map.get(shortName);
    if (!bucket) {
      bucket = new Set<string>();
      map.set(shortName, bucket);
    }
    bucket.add(modulePath);
  }
  const sorted = new Map<string, string[]>();
  for (const [key, values] of map.entries()) {
    sorted.set(key, [...values].sort(compareStrings));
  }
  return sorted;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : Number(a > b);
}

interface ParsedLine {
  readonly index: number;
  readonly start: number;
  readonly end: number; // 不含行尾换行符
  readonly fullEnd: number; // 含行尾换行符
  readonly text: string;
  readonly masked: string;
}

interface ImportEntry {
  readonly line: ParsedLine;
  readonly module: string;
  readonly shortName: string | undefined;
  readonly protected: boolean;
}

interface ImportHeader {
  readonly lines: ParsedLine[];
  readonly entries: ImportEntry[];
  /** 第一条真正代码（非注释、非空行、非 yobu）的行号；全文件无代码时为 lines.length。 */
  readonly bodyStartLine: number;
  /** 第一条非注释行的行号（用于在没有任何 yobu 时保持头部注释位置）。 */
  readonly insertLine: number;
  readonly eol: string;
}

function splitLines(text: string, maskedText: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  let offset = 0;
  let index = 0;
  while (offset <= text.length) {
    const nl = text.indexOf('\n', offset);
    const hasNl = nl >= 0;
    const rawEnd = hasNl ? nl : text.length;
    const end = rawEnd > offset && text[rawEnd - 1] === '\r' ? rawEnd - 1 : rawEnd;
    const fullEnd = hasNl ? nl + 1 : text.length;
    lines.push({
      index,
      start: offset,
      end,
      fullEnd,
      text: text.slice(offset, end),
      masked: maskedText.slice(offset, end),
    });
    if (!hasNl) { break; }
    offset = nl + 1;
    index++;
  }
  return lines;
}

function parseImportHeader(text: string, maskedText: string): ImportHeader {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = splitLines(text, maskedText);
  const entries: ImportEntry[] = [];
  let precedingComment = false;
  let bodyStartLine = lines.length;
  let headerCommentEndLine = 0;
  let seenNonHeader = false;

  for (const line of lines) {
    const match = /^yobu[ \t]+"([^"\\]+)";[ \t]*$/u.exec(line.text);
    if (match && /^yobu[ \t]+0 +;/u.test(line.masked)) {
      entries.push({
        line,
        module: match[1],
        shortName: moduleShortName(match[1]),
        protected: precedingComment,
      });
      precedingComment = false;
      seenNonHeader = true;
      continue;
    }

    const isCommentOnly = !line.masked.trim() && Boolean(line.text.trim());
    if (isCommentOnly) {
      precedingComment = true;
      if (!seenNonHeader) { headerCommentEndLine = line.index + 1; }
      continue;
    }

    if (!line.masked.trim()) {
      precedingComment = false;
      if (!seenNonHeader && headerCommentEndLine > 0) {
        headerCommentEndLine = line.index + 1;
      }
      continue;
    }

    // 遇到 `yobu` 开头但格式不标准的语句时，仍视为头部区域但跳过保护
    if (/^yobu\b/u.test(line.masked.trimStart())) {
      precedingComment = false;
      seenNonHeader = true;
      continue;
    }

    bodyStartLine = line.index;
    break;
  }

  return {
    lines,
    entries,
    bodyStartLine,
    insertLine: headerCommentEndLine,
    eol,
  };
}

/** 收集文件内局部声明、参数、结构体/枚举名等，避免同名遮蔽误报。 */
export function collectDeclaredNames(maskedCode: string, startOffset: number): Set<string> {
  const body = maskedCode.slice(startOffset);
  const declared = new Set<string>();

  // kaku / teisu / waza / awase / baai 声明
  const declPattern = /\b(?:kaku|teisu|waza|awase|baai)\s+([\p{L}_][\p{L}\p{N}_]*)/gu;
  for (const match of body.matchAll(declPattern)) {
    if (match[1]) { declared.add(match[1]); }
  }

  // 函数参数：waza name(a: T, b: U) 中的参数名
  const fnPattern = /\bwaza\s+[\p{L}_][\p{L}\p{N}_]*\s*(?:\[[^\]]*\])?\s*\(([^)]*)\)/gu;
  for (const match of body.matchAll(fnPattern)) {
    const params = match[1];
    if (!params) { continue; }
    for (const part of params.split(',')) {
      const name = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*:/u.exec(part)?.[1];
      if (name) { declared.add(name); }
    }
  }

  // 模式匹配绑定：baai Variant(x, y)
  const variantPattern = /\bbaai\s+[\p{L}_][\p{L}\p{N}_]*\s*\(([^)]*)\)/gu;
  for (const match of body.matchAll(variantPattern)) {
    const bindings = match[1];
    if (!bindings) { continue; }
    for (const part of bindings.split(',')) {
      const name = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(part)?.[1];
      if (name) { declared.add(name); }
    }
  }

  return declared;
}

/** 提取有效代码区中的 `ident.member` 引用。 */
export function collectQualifiedReferences(
  maskedCode: string,
  startOffset: number,
  startLine: number,
): QualifiedRef[] {
  const refs: QualifiedRef[] = [];
  let line = startLine;
  let lastOffset = startOffset;
  const pattern = /([\p{L}_][\p{L}\p{N}_]*)[ \t]*\.[ \t]*([\p{L}_][\p{L}\p{N}_]*)/gu;
  pattern.lastIndex = startOffset;

  for (const match of maskedCode.matchAll(pattern)) {
    const start = match.index ?? 0;
    const name = match[1];
    const member = match[2];
    if (!name || !member || MIO_KEYWORDS.has(name)) { continue; }

    // 忽略链式成员访问的中间段（如 a.b.c 中的 b）
    let prev = start - 1;
    while (prev >= startOffset && (maskedCode[prev] === ' ' || maskedCode[prev] === '\t')) { prev--; }
    if (prev >= startOffset && maskedCode[prev] === '.') { continue; }

    // 统计行号增量
    for (let i = lastOffset; i < start; i++) {
      if (maskedCode[i] === '\n') { line++; }
    }
    lastOffset = start;

    refs.push({
      name,
      member,
      start,
      end: start + name.length + 1 + member.length,
      line,
    });
  }
  return refs;
}

/** 使用导出符号表对候选模块做精确消歧；若无法唯一确定则返回全部候选。 */
function resolveCandidates(
  name: string,
  member: string,
  shortNameMap: ReadonlyMap<string, string[]>,
  exportsMap?: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const candidates = shortNameMap.get(name);
  if (!candidates || candidates.length <= 1 || !exportsMap) {
    return candidates ? [...candidates] : [];
  }
  const bySymbol = candidates.filter(modulePath => exportsMap.get(modulePath)?.has(member));
  if (bySymbol.length === 1) { return bySymbol; }
  return bySymbol.length > 0 ? bySymbol : [...candidates];
}

function canPruneModule(
  modulePath: string,
  knownModules: ReadonlySet<string>,
  scope: 'kiso' | 'known' | 'none',
): boolean {
  if (scope === 'none') { return false; }
  if (scope === 'kiso') { return modulePath.startsWith('kiso/'); }
  return knownModules.has(modulePath);
}

/**
 * 规划文档的 `yobu` 自动引入、清理与排序编辑（纯函数，保证幂等）。
 */
export function planYobuEdits(
  text: string,
  index: AutoImportIndex,
  options: AutoImportOptions = {},
): AutoImportPlan {
  const autoImport = options.autoImport ?? true;
  const pruneUnused = options.pruneUnused ?? true;
  const pruneScope = options.pruneScope ?? 'kiso';

  const maskedText = scan(text).code;
  const header = parseImportHeader(text, maskedText);
  const bodyStartOffset = header.bodyStartLine < header.lines.length
    ? header.lines[header.bodyStartLine].start
    : text.length;

  const knownModules = new Set(index.modules);
  const shortNameMap = buildShortNameMap(index.modules);
  const declared = collectDeclaredNames(maskedText, bodyStartOffset);
  const refs = collectQualifiedReferences(maskedText, bodyStartOffset, header.bodyStartLine);

  const referencedNames = new Set<string>();
  for (const ref of refs) { referencedNames.add(ref.name); }

  const importedShortNames = new Set<string>();
  const importedModules = new Set<string>();
  for (const entry of header.entries) {
    importedModules.add(entry.module);
    if (entry.shortName) { importedShortNames.add(entry.shortName); }
  }

  // 检测缺失模块与歧义候选
  const missing: MissingImport[] = [];
  const ambiguous: MissingImport[] = [];
  const toAdd = new Set<string>();
  const seenMissingKey = new Set<string>();

  for (const ref of refs) {
    if (importedShortNames.has(ref.name) || declared.has(ref.name)) { continue; }
    const candidates = resolveCandidates(ref.name, ref.member, shortNameMap, index.exports);
    if (!candidates.length) { continue; }
    const item: MissingImport = {
      name: ref.name,
      member: ref.member,
      start: ref.start,
      end: ref.end,
      line: ref.line,
      candidates,
    };
    const key = `${ref.start}:${ref.end}`;
    if (!seenMissingKey.has(key)) {
      seenMissingKey.add(key);
      missing.push(item);
      if (candidates.length > 1) { ambiguous.push(item); }
    }
    if (autoImport && candidates.length === 1 && !importedModules.has(candidates[0])) {
      toAdd.add(candidates[0]);
    }
  }

  // 检测可清理的未使用导入（受前导注释保护的 yobu 一律保留）
  const removed: string[] = [];
  const unprotectedKeep: string[] = [];
  const seenKeep = new Set<string>();
  const unprotectedEntries = header.entries.filter(entry => !entry.protected);

  for (const entry of unprotectedEntries) {
    const isUsed = entry.shortName ? referencedNames.has(entry.shortName) : true;
    const isDuplicate = seenKeep.has(entry.module);
    if (isDuplicate) {
      removed.push(entry.module);
      continue;
    }
    if (pruneUnused && !isUsed && canPruneModule(entry.module, knownModules, pruneScope)) {
      removed.push(entry.module);
      continue;
    }
    seenKeep.add(entry.module);
    unprotectedKeep.push(entry.module);
  }

  const added = [...toAdd].sort(compareStrings);
  for (const modulePath of added) {
    if (!seenKeep.has(modulePath)) {
      seenKeep.add(modulePath);
      unprotectedKeep.push(modulePath);
    }
  }
  unprotectedKeep.sort(compareStrings);

  // 计算最小文本编辑
  const edits: TextOffsetEdit[] = [];
  if (unprotectedEntries.length > 0) {
    const targetLines = unprotectedKeep.map(modulePath => `yobu "${modulePath}";`);
    const first = unprotectedEntries[0].line;
    const last = unprotectedEntries[unprotectedEntries.length - 1].line;

    // 检查是否恰好是一个连续组（中间没有保护导入或注释）
    const isContiguous = unprotectedEntries.every((entry, idx) =>
      idx === 0 || entry.line.index === unprotectedEntries[idx - 1].line.index + 1,
    );

    if (isContiguous) {
      const currentBlock = text.slice(first.start, last.end);
      const nextBlock = targetLines.join(header.eol);
      if (currentBlock !== nextBlock) {
        if (targetLines.length === 0) {
          // 删除整个空导入组（含行尾换行符）
          edits.push({ start: first.start, end: last.fullEnd, newText: '' });
        } else {
          edits.push({ start: first.start, end: last.end, newText: nextBlock });
        }
      }
    } else {
      // 存在被注释隔开的多个分组：保持注释与受保护导入位置不变，就地更新各行
      const remaining = [...unprotectedKeep];
      for (const entry of unprotectedEntries) {
        const nextModule = remaining.shift();
        if (nextModule === undefined) {
          edits.push({ start: entry.line.start, end: entry.line.fullEnd, newText: '' });
        } else {
          const nextText = `yobu "${nextModule}";`;
          if (entry.line.text !== nextText) {
            edits.push({ start: entry.line.start, end: entry.line.end, newText: nextText });
          }
        }
      }
      if (remaining.length > 0) {
        const extra = remaining.map(modulePath => `yobu "${modulePath}";${header.eol}`).join('');
        edits.push({ start: last.fullEnd, end: last.fullEnd, newText: extra });
      }
    }
  } else if (added.length > 0) {
    // 顶部尚无未受保护的 yobu 行：在头部注释之后插入
    const insertAt = header.insertLine < header.lines.length
      ? header.lines[header.insertLine].start
      : 0;
    const block = added.map(modulePath => `yobu "${modulePath}";`).join(header.eol) + header.eol;
    edits.push({ start: insertAt, end: insertAt, newText: block });
  }

  return { edits, added, removed, missing, ambiguous };
}

/** 生成插入单条 `yobu` 的最小编辑（供 QuickFix 交互点选使用）。 */
export function singleImportInsertEdit(
  text: string,
  modulePath: string,
): TextOffsetEdit | undefined {
  const maskedText = scan(text).code;
  const header = parseImportHeader(text, maskedText);
  if (header.entries.some(entry => entry.module === modulePath)) {
    return undefined;
  }
  const lineText = `yobu "${modulePath}";${header.eol}`;
  const unprotected = header.entries.filter(entry => !entry.protected);
  if (unprotected.length > 0) {
    const before = unprotected.find(entry => compareStrings(modulePath, entry.module) < 0);
    const offset = before ? before.line.start : unprotected[unprotected.length - 1].line.fullEnd;
    return { start: offset, end: offset, newText: lineText };
  }
  const insertAt = header.insertLine < header.lines.length
    ? header.lines[header.insertLine].start
    : 0;
  return { start: insertAt, end: insertAt, newText: lineText };
}

/** 应用偏移量编辑（仅用于单元测试与调试工具）。 */
export function applyOffsetEdits(text: string, edits: readonly TextOffsetEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let output = text;
  for (const edit of sorted) {
    output = output.slice(0, edit.start) + edit.newText + output.slice(edit.end);
  }
  return output;
}

/** 比较整理前后文本的 `yobu` 集合差异，供状态栏彩蛋提示使用。 */
export function diffImports(beforeText: string, afterText: string): { added: number; removed: number } {
  const collect = (text: string): Set<string> => {
    const masked = scan(text).code;
    const header = parseImportHeader(text, masked);
    return new Set(header.entries.map(entry => entry.module));
  };
  const before = collect(beforeText);
  const after = collect(afterText);
  let added = 0;
  let removed = 0;
  for (const mod of after) {
    if (!before.has(mod)) { added++; }
  }
  for (const mod of before) {
    if (!after.has(mod)) { removed++; }
  }
  return { added, removed };
}
