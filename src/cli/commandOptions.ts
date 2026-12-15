import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

export const buildTargets = ['darwin-arm64', 'darwin-amd64', 'linux-arm64', 'linux-amd64', 'windows-arm64', 'windows-amd64'] as const;

const listFlags = {
  export: '--export', link: '--link', libraryPath: '-L', library: '-l',
  frameworkPath: '-F', framework: '-framework', rpath: '--rpath',
} as const;

function optionValue(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !/^[-]|[\u0000\r\n]/u.test(value);
}

export function localeArguments(editorLocale: string, override?: string): string[] {
  const locale = override?.trim() || (process.env.MIO_LANG?.trim() ? '' : editorLocale);
  if (!locale) { return []; }
  try {
    return [`--lang=${Intl.getCanonicalLocales(locale)[0]}`];
  } catch {
    return [];
  }
}

export function jobsArguments(jobs: unknown): string[] {
  return typeof jobs === 'number' && Number.isSafeInteger(jobs) && jobs > 1 ? ['-j', String(jobs)] : [];
}

export function executionOptions(command: 'run' | 'build', raw: unknown, cwd: string, defaultTarget = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch === 'x64' ? 'amd64' : process.arch}`): {
  args: string[];
  trace?: string;
  outputSuffix?: string;
} | undefined {
  if (raw === undefined) { return { args: [] }; }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) { return undefined; }
  const options = raw as Record<string, unknown>;
  const { record, recordMemory, gcStress, observe, target, kind, emit, shared, linker } = options;
  if ([recordMemory, gcStress, observe, shared].some(value => value !== undefined && typeof value !== 'boolean') ||
      (record !== undefined && typeof record !== 'boolean' && !optionValue(record)) ||
      (record && recordMemory) ||
      (target !== undefined && !buildTargets.some(value => value === target))) { return undefined; }
  const effectiveTarget = target ?? defaultTarget;
  const args: string[] = [];
  if (typeof target === 'string') { args.push('--target', target); }
  if (gcStress) { args.push('--gc-stress'); }
  if (observe) { args.push('--observe'); }
  if (observe && (command !== 'build' || effectiveTarget !== 'darwin-arm64')) { return undefined; }
  if ((record || recordMemory) && effectiveTarget !== 'darwin-arm64') { return undefined; }
  const trace = record === true ? path.join(cwd, `runtime-${randomUUID()}.mttd`)
    : typeof record === 'string' ? path.resolve(cwd, record) : undefined;
  if (trace) { args.push(`--record=${trace}`); }
  if (recordMemory) { args.push('--record-memory'); }
  if (command === 'run') { return { args, trace }; }

  if (kind !== undefined && kind !== 'exe' && kind !== 'dylib') { return undefined; }
  if (emit !== undefined && emit !== 'mochi' && emit !== 'dll' && emit !== 'object') { return undefined; }
  if (linker !== undefined && !optionValue(linker)) { return undefined; }
  if ((linker || emit === 'object') && !shared) { return undefined; }
  if ((record || recordMemory) && (kind === 'dylib' || emit || shared)) { return undefined; }
  if (kind) { args.push('--kind', kind); }
  if (shared) { args.push('--shared'); }
  if (emit) { args.push(`--emit=${emit}`); }
  if (linker) { args.push('--linker', linker); }
  for (const [key, flag] of Object.entries(listFlags)) {
    const values: unknown = options[key];
    if (values === undefined) { continue; }
    if (!Array.isArray(values) || !values.every(optionValue)) { return undefined; }
    for (const value of values) { args.push(flag, value); }
  }
  const outputSuffix = emit === 'mochi' ? '.mochi' : emit === 'dll' ? '.dll' : emit === 'object' ? '.o' :
    kind === 'dylib' ? '.dylib' : shared ? '.so' :
    (target || kind || record || recordMemory || gcStress || observe || args.length) ?
      (String(effectiveTarget).startsWith('windows-') ? '.exe' : '') : undefined;
  return { args, trace, outputSuffix };
}
