import { completeExpression, scan, semicolonOffset } from './context';

interface SyntaxDiagnostic {
  source?: string;
  code?: string | number;
  message: string;
  start: number;
  end: number;
}

export function missingTokenFix(text: string, diagnostic: SyntaxDiagnostic): { offset: number; text: string } | undefined {
  const { start, end, message } = diagnostic;
  if (diagnostic.source !== 'mio' || diagnostic.code !== 'E0101' ||
      start <= 0 || end < start || end > text.length || (start === end && start !== text.length) ||
      message.includes('No source range was provided') || message.includes('\nReported file:')) {
    return undefined;
  }
  const generic = message.trim() === 'invalid source syntax';
  let token = /^(?:缺少|Missing|Expected|不足しているトークン:)\s+'([;)}])'\s*$/iu.exec(message.split('\n', 1)[0])?.[1];
  if (!token && !generic) { return undefined; }

  const prefix = text.slice(0, start);
  const trimmed = prefix.trimEnd();
  const lexical = scan(trimmed);
  if (generic && (start === text.length || prefix.slice(trimmed.length).includes('\n'))) {
    const offset = semicolonOffset(trimmed);
    if (offset !== undefined && text[start] !== ';') { return { offset, text: ';' }; }
  }
  if (token === ';' && lexical.state === 'lineComment') {
    const offset = semicolonOffset(trimmed);
    return offset === undefined ? undefined : { offset, text: token };
  }
  if (lexical.state !== 'code' || !lexical.code.trimEnd()) { return undefined; }

  const stack: string[] = [];
  const openers: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  for (const character of lexical.code) {
    if (openers[character]) { stack.push(openers[character]); }
    else if (')]}'.includes(character) && stack.pop() !== character) { return undefined; }
  }
  if (generic) {
    const currentLine = lexical.code.slice(lexical.code.lastIndexOf('\n') + 1).trim();
    if (text.slice(start, end) === ';' && stack.at(-1) === ')' &&
        /^[\p{L}_][\p{L}\p{N}_.]*\s*\(/u.test(currentLine) &&
        completeExpression(currentLine + ')')) {
      token = ')';
    } else if (start === text.length && stack.length === 1 && stack[0] === '}' &&
               /[;{}]$/u.test(lexical.code.trimEnd())) {
      token = '}';
    }
  }
  if (!token || text[start] === token) { return undefined; }
  if (token === ';') {
    return /[;{]$/u.test(trimmed) || /[)\]]/u.test(stack.at(-1) ?? '')
      ? undefined : { offset: trimmed.length, text: token };
  }
  if (stack.at(-1) !== token) { return undefined; }
  if (token === ')') {
    if (start !== text.length && !/^[;{}\]]$|^->$/u.test(text.slice(start, end))) { return undefined; }
    return { offset: trimmed.length, text: token };
  }
  if (start === text.length) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const separator = /\n$/u.test(text) ? '' : eol;
    return { offset: start, text: separator + token + eol };
  }
  return /^[;,)]$/u.test(text.slice(start, end)) ? { offset: trimmed.length, text: token } : undefined;
}
