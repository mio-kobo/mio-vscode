import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { create } from 'tar';
import AdmZip from 'adm-zip';
import { unpackRelease } from '../../cli/releaseArchive';
import { checksumForAsset, mioVersion, releaseTarget, selectCliReleases, verifySha256 } from '../../cli/releases';

suite('Mio CLI releases', () => {
  const prefix = 'https://github.com/mio-kobo/mio/releases/download/v2.2.0/';
  const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const asset = (name: string, url = prefix + name) => ({ name, browser_download_url: url, digest: `sha256:${digest}` });

  test('selects a verifiable Full archive for the extension-host target', () => {
    const payload = [{
      tag_name: 'v2.2.0', draft: false,
      assets: [asset('mio-2.2.0-darwin-arm64-core.tar.gz'), asset('mio-2.2.0-darwin-arm64-full.tar.gz'),
        asset('mio-2.2.0-windows-amd64-full.zip'), asset('mio-2.2.0-linux-amd64-full.tar.gz', 'https://example.org/archive')],
    }];
    const mac = releaseTarget('darwin', 'arm64')!;
    assert.equal(selectCliReleases(payload, mac)[0].archive.name, 'mio-2.2.0-darwin-arm64-full.tar.gz');
    assert.equal(selectCliReleases(payload, 'windows-amd64')[0].archive.name, 'mio-2.2.0-windows-amd64-full.zip');
    assert.deepEqual(selectCliReleases(payload, 'linux-amd64'), []);
    assert.deepEqual(selectCliReleases([{ ...payload[0], draft: true }], mac), []);
    assert.deepEqual(selectCliReleases([{ ...payload[0], assets: [{
      ...asset('mio-2.2.0-darwin-arm64-full.tar.gz'), digest: null,
    }] }], mac), []);
    assert.equal(mioVersion('mio v2.2.0-dev (pure Mio Native AOT)'), '2.2.0-dev');
  });

  test('verifies exact checksum entries and rejects duplicate or mismatched values', () => {
    const line = `${digest} *mio.tar.gz`;
    assert.equal(checksumForAsset(line + '\r\n', 'mio.tar.gz'), digest);
    assert.equal(checksumForAsset(line + '\n' + line, 'mio.tar.gz'), undefined);
    assert.equal(checksumForAsset(line, 'io.tar.gz'), undefined);
    assert.equal(verifySha256(Buffer.from('abc'), digest), true);
    assert.equal(verifySha256(Buffer.from('ab'), digest), false);
    assert.equal(verifySha256(Buffer.from('abc'), undefined), false);
  });

  test('unpacks official TAR and ZIP layouts into fresh destinations', async () => {
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'mio-assets-'));
    try {
      const tarRoot = 'mio-2.2.0-darwin-arm64-full';
      const tarFile = path.join(temporary, 'asset.tar.gz');
      await fs.mkdir(path.join(temporary, tarRoot, 'bin'), { recursive: true });
      await fs.writeFile(path.join(temporary, tarRoot, 'bin', 'mio'), 'tar contents');
      await create({ cwd: temporary, file: tarFile, gzip: true }, [`${tarRoot}/bin/mio`]);
      const tarExecutable = await unpackRelease(await fs.readFile(tarFile), `${tarRoot}.tar.gz`, path.join(temporary, 'tar'));
      assert.equal(await fs.readFile(tarExecutable, 'utf8'), 'tar contents');

      const zipRoot = 'mio-2.2.0-windows-amd64-full';
      const zip = new AdmZip();
      zip.addFile(`${zipRoot}/bin/mio.exe`, Buffer.from('zip contents'));
      const zipExecutable = await unpackRelease(zip.toBuffer(), `${zipRoot}.zip`, path.join(temporary, 'zip'));
      assert.equal(await fs.readFile(zipExecutable, 'utf8'), 'zip contents');

      zip.addFile('other-root/extra', Buffer.from('extra'));
      const rejected = path.join(temporary, 'invalid');
      await assert.rejects(unpackRelease(zip.toBuffer(), `${zipRoot}.zip`, rejected), /Invalid archive member/u);
      await assert.rejects(fs.stat(rejected), { code: 'ENOENT' });
    } finally {
      await fs.rm(temporary, { recursive: true, force: true });
    }
  });
});
