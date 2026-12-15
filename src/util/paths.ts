import { stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { timed, timedAsync } from '../editor/performance';

// 展开用户目录，便于在设置中填写 ~/bin/mio。
export function expandHome(value: string, homeDir: string = os.homedir()): string {
  if (value === '~') {
    return homeDir;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

const BUNKO_CACHE_SIZE = 128;
const BUNKO_CACHE_TTL_MS = 10_000;
const bunkoCache = new Map<string, { expires: number; result: Promise<string | undefined> }>();

async function isDirectory(value: string): Promise<boolean> {
  return stat(value).then(result => result.isDirectory(), () => false);
}

// Cache both hits and misses, including concurrent requests. The TTL covers
// directory creation and removal outside the workspace and on remote mounts.
export function findBunkoRoot(
  filePath: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  const directory = path.dirname(path.resolve(filePath));
  const configured = env.MIO_BUNKO?.trim();
  const key = `${directory}\0${configured ?? ''}\0${configured ? path.resolve(configured) : ''}`;
  const cached = bunkoCache.get(key);
  bunkoCache.delete(key);
  if (cached && cached.expires > Date.now()) {
    bunkoCache.set(key, cached);
    return timed('bunkoCacheHit', () => cached.result);
  }
  const result = timedAsync('bunkoFilesystemLookup', async () => {
    if (configured && await isDirectory(configured)) { return configured; }
    for (let current = directory; ; current = path.dirname(current)) {
      const candidate = path.join(current, 'bunko');
      if (await isDirectory(candidate)) { return candidate; }
      if (path.dirname(current) === current) { return undefined; }
    }
  });
  if (bunkoCache.size >= BUNKO_CACHE_SIZE) {
    const oldest = bunkoCache.keys().next();
    if (!oldest.done) { bunkoCache.delete(oldest.value); }
  }
  bunkoCache.set(key, { result, expires: Infinity });
  void result.then(() => {
    const entry = bunkoCache.get(key);
    if (entry?.result === result) { entry.expires = Date.now() + BUNKO_CACHE_TTL_MS; }
  });
  return result;
}

export interface BuildOutput {
  outputDirectory: string;
  outputPath: string;
}

// 根据 mio.outputDirectory 计算构建输出路径；空值保持 CLI 默认行为。
export function resolveBuildOutput(
  sourcePath: string,
  configuredDirectory: string,
  workspaceFolder: string | undefined,
  suffix = '.mochi',
): BuildOutput {
  const directory = path.dirname(sourcePath);
  const baseName = path.basename(sourcePath, path.extname(sourcePath));
  const configured = configuredDirectory.trim();

  if (configured === '') {
    return {
      outputDirectory: directory,
      outputPath: path.join(directory, `${baseName}${suffix}`),
    };
  }

  const fallback = workspaceFolder ?? directory;
  const expanded = expandHome(
    configured.replace(/\$\{workspaceFolder\}/g, fallback),
  );
  const outputDirectory = path.isAbsolute(expanded)
    ? path.normalize(expanded)
    : path.resolve(fallback, expanded);

  return {
    outputDirectory,
    outputPath: path.join(outputDirectory, `${baseName}${suffix}`),
  };
}

export function samePath(left: string, right: string): boolean {
  const a = path.resolve(left);
  const b = path.resolve(right);
  if (process.platform === 'win32') {
    return a.toLowerCase() === b.toLowerCase();
  }
  return a === b;
}

/** Public import paths use '/', while Windows filesystem paths compare drive letters case-insensitively. */
export function relativeModuleDirectory(
  root: string,
  file: string,
  windows = process.platform === 'win32',
): string | undefined {
  const api = windows ? path.win32 : path.posix;
  const relative = api.relative(root, api.dirname(file));
  if (!relative || relative === '..' || relative.startsWith(`..${api.sep}`) || api.isAbsolute(relative)) { return undefined; }
  return relative.split(api.sep).join('/');
}
