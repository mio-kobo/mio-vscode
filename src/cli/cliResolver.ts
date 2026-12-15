import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { t } from '../i18n';

export type CliResolution =
  | {
      kind: 'found';
      executable: string;
      source: 'configured' | 'path';
    }
  | {
      kind: 'notFound';
      message: string;
    }
  | {
      kind: 'invalid';
      executable: string;
      message: string;
    };

export interface CliResolveOptions {
  configuredPath?: string;
  envPath?: string | undefined;
  platform?: NodeJS.Platform;
  homeDir?: string;
  fileExists?: (value: string) => boolean | Promise<boolean>;
  isExecutable?: (value: string) => boolean | Promise<boolean>;
}

async function defaultFileExists(value: string): Promise<boolean> {
  try {
    return (await stat(value)).isFile();
  } catch {
    return false;
  }
}

async function defaultIsExecutable(value: string): Promise<boolean> {
  try {
    await access(value, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

function normalizeConfiguredPath(value: string, homeDir: string): string {
  const unquoted = stripSurroundingQuotes(value);
  if (unquoted === '') {
    return '';
  }
  let expanded = unquoted;
  if (expanded === '~') {
    expanded = homeDir;
  } else if (expanded.startsWith('~/') || expanded.startsWith('~\\')) {
    expanded = path.join(homeDir, expanded.slice(2));
  }
  return path.resolve(expanded);
}

// 解析 Mio CLI。显式配置优先，其次只搜索系统 PATH，不执行项目内同名文件。
export async function resolveMioExecutable(
  options: CliResolveOptions = {},
): Promise<CliResolution> {
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const fileExists = options.fileExists ?? defaultFileExists;
  const isExecutable = options.isExecutable ?? defaultIsExecutable;

  const configured = normalizeConfiguredPath(
    options.configuredPath ?? '',
    homeDir,
  );
  if (configured !== '') {
    if (!await fileExists(configured)) {
      return {
        kind: 'invalid',
        executable: configured,
        message: t('cli.configuredNotExist', { path: configured }),
      };
    }
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(configured)) {
      return {
        kind: 'invalid',
        executable: configured,
        message: t('cli.windowsBatchNotSupported'),
      };
    }
    if (platform !== 'win32' && !await isExecutable(configured)) {
      return {
        kind: 'invalid',
        executable: configured,
        message: t('cli.configuredNotExecutable', { path: configured }),
      };
    }
    return { kind: 'found', executable: configured, source: 'configured' };
  }

  const executableNames =
    platform === 'win32' ? ['mio.exe', 'mio'] : ['mio'];
  const pathValue = options.envPath ?? process.env.PATH ?? '';
  const directories = pathValue
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => path.isAbsolute(entry));

  let permissionProblem: string | undefined;
  for (const directory of directories) {
    for (const name of executableNames) {
      const candidate = path.join(directory, name);
      if (!await fileExists(candidate)) {
        continue;
      }
      if (platform !== 'win32' && !await isExecutable(candidate)) {
        permissionProblem ??= candidate;
        continue;
      }
      return { kind: 'found', executable: candidate, source: 'path' };
    }
  }

  if (permissionProblem !== undefined) {
    return {
      kind: 'invalid',
      executable: permissionProblem,
      message: t('cli.pathNotExecutable', { path: permissionProblem }),
    };
  }

  return {
    kind: 'notFound',
    message: t('cli.notFound'),
  };
}
