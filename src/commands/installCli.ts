import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ProcessRunner } from '../cli/processRunner';
import { unpackRelease } from '../cli/releaseArchive';
import { checksumForAsset, mioVersion, RELEASE_REPO, releaseTarget, selectCliReleases, verifySha256 } from '../cli/releases';
import { t } from '../i18n';

export class MioCliInstaller {
  private installing = false;

  constructor(private readonly storage: vscode.Uri, private readonly runner: ProcessRunner) {}

  async install(): Promise<void> {
    if (this.installing) { return; }
    this.installing = true;
    try {
      await this.pickAndInstall();
    } finally {
      this.installing = false;
    }
  }

  private async pickAndInstall(): Promise<void> {
    const target = releaseTarget(process.platform, process.arch);
    if (!target || this.storage.scheme !== 'file') { throw new Error(t('install.unsupported')); }
    const endpoint = `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=100`;
    const releases = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: t('install.fetching') },
      async () => {
        const payload: unknown = JSON.parse((await download(endpoint, 8 * 1024 * 1024)).toString('utf8'));
        return selectCliReleases(payload, target);
      },
    );
    if (!releases.length) { throw new Error(t('install.noReleases', { target })); }
    const picked = await vscode.window.showQuickPick(
      releases.map(release => ({ label: release.tag, description: release.archive.name, release })),
      { title: t('install.pickRelease') },
    );
    if (!picked) { return; }
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: t('install.installing', { version: picked.label }) },
      async () => {
        const { archive, checksums, tag } = picked.release;
        const bytes = await download(archive.url, 64 * 1024 * 1024);
        const expected = archive.digest ?? (checksums && checksumForAsset(
          (await download(checksums.url, 256 * 1024)).toString('utf8'), archive.name,
        ));
        if (!verifySha256(bytes, expected)) { throw new Error(t('install.badChecksum', { asset: archive.name })); }

        const root = path.join(this.storage.fsPath, 'cli');
        await fs.mkdir(root, { recursive: true, mode: 0o700 });
        const directory = await fs.mkdtemp(path.join(root, `${tag}-`));
        let configured = false;
        try {
          const executable = await unpackRelease(bytes, archive.name, directory);
          const result = await this.runner.run(executable, ['version'], {
            cwd: directory, timeoutMs: 5_000, maxOutputBytes: 8192,
          });
          const version = mioVersion(result.stdout);
          if (result.code !== 0 || result.cancelled || result.timedOut || result.truncated || version !== tag.slice(1)) {
            throw new Error(t('install.badVersion', { version: tag }));
          }
          const config = vscode.workspace.getConfiguration('mio');
          await config.update('executablePath', executable, vscode.ConfigurationTarget.Global);
          configured = true;
          const message = config.get('executablePath', '') === executable ? 'install.success' : 'install.overridden';
          void vscode.window.showInformationMessage(t(message, { version: tag }));
        } finally {
          if (!configured) { await fs.rm(directory, { recursive: true, force: true }); }
        }
      },
    );
  }
}

async function download(url: string, limit: number): Promise<Buffer> {
  const signal = AbortSignal.timeout(90_000);
  for (let redirects = 0; redirects <= 4; redirects++) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port ||
        !['api.github.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(parsed.hostname)) {
      throw new Error(t('install.invalidUrl'));
    }
    const response = await fetch(parsed, {
      redirect: 'manual', signal, headers: { 'User-Agent': 'mio-vscode' },
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, parsed).href;
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw new Error(t('install.downloadFailed', { status: response.status }));
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) { return Buffer.concat(chunks); }
        size += value.byteLength;
        if (size > limit) { throw new Error(t('install.tooLarge')); }
        chunks.push(Buffer.from(value));
      }
    } finally {
      await reader.cancel();
    }
  }
  throw new Error(t('install.invalidUrl'));
}
