'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { createReadStream, createWriteStream, existsSync } = require('node:fs');
const { lstat, mkdir, readFile, readdir, rename, unlink } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { homedir } = require('node:os');
const { join, basename } = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { newerVersion, versionPattern } = require('./version');
const { installedStoreCompanion, latestStoreVersion } = require('./store');
const { PRODUCTS, RS, productInfo, releaseDownload, releasesApi } = require('./products');
const COMPANIONS = Object.keys(PRODUCTS);
const MAC_PATTERNS = { 'arara-vibes': 'AraraVibes', 'arara-code': 'AraraCode', [RS]: 'AraraCodeRS' };
const companionDownloadRoot = product => join(homedir(), '.arara', 'companion-downloads', product);
const macVersion = version => typeof version === 'string' ? version.replace(/^v/, '') : '';

async function installedMacCompanionVersion(app, execute = promisify(execFile)) {
  const { stdout } = await execute('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(app, 'Contents', 'Info.plist')]);
  return stdout.trim();
}

async function pruneInstalledMacCompanion(product, current, root = companionDownloadRoot(product)) {
  const installed = macVersion(current);
  if (!versionPattern.test(installed)) return;
  const pattern = MAC_PATTERNS[product] && new RegExp(`^${MAC_PATTERNS[product]}-(?:mac|darwin)-(?:arm64|x64|universal)-v?(\\d+\\.\\d+\\.\\d+)\\.dmg$`, 'i');
  if (!pattern) return;
  const discard = name => {
    const version = pattern.exec(name)?.[1];
    return version && !newerVersion(version, installed);
  };
  const ignoreMissing = error => { if (error.code !== 'ENOENT') throw error; };
  const entries = directory => readdir(directory, { withFileTypes: true }).catch(ignoreMissing);
  const prune = async (directory, files) => {
    for (const entry of files) {
      if (entry.isFile() && discard(entry.name)) await unlink(join(directory, entry.name)).catch(ignoreMissing);
    }
    if (files.some(entry => entry.name === 'ready.json' && entry.isFile())) {
      const metadata = join(directory, 'ready.json');
      const ready = await readFile(metadata, 'utf8').then(JSON.parse).catch(() => undefined);
      if (typeof ready?.file === 'string' && discard(ready.file)) await unlink(metadata).catch(ignoreMissing);
    }
  };
  if (!(await lstat(root).catch(ignoreMissing))?.isDirectory()) return;
  const files = await entries(root) ?? [];
  await prune(root, files);
  for (const entry of files) {
    if (!entry.isDirectory() || !versionPattern.test(macVersion(entry.name))) continue;
    const directory = join(root, entry.name);
    await prune(directory, await entries(directory) ?? []);
  }
}

function installedCompanion(product, platform = process.platform, home = homedir(), env = process.env, exists = existsSync) {
  if (platform === 'win32' && product === RS) return undefined;
  if (platform === 'win32') {
    const installed = installedStoreCompanion(product, exists);
    if (installed) return installed;
  }
  const { name } = productInfo(product);
  const candidates = platform === 'darwin' ? [`/Applications/${name}.app`, join(home, 'Applications', `${name}.app`), ...(product === 'arara-code' ? ['/Applications/AraraCode.app', join(home, 'Applications', 'AraraCode.app')] : [])]
    : platform === 'win32' ? [join(env.LOCALAPPDATA || home, 'Programs', product, `${name}.exe`), join(env.ProgramFiles || 'C:\\Program Files', name, `${name}.exe`)]
      : [`/usr/bin/${product}`, `/opt/${name}/${product}`, join(home, '.local', 'bin', product)];
  return candidates.find(exists);
}

function companionAsset(assets, product, platform, arch, format) {
  if (!COMPANIONS.includes(product) || !['x64', 'arm64'].includes(arch)) return undefined;
  if (product === RS && platform === 'win32') return undefined;
  const extension = format ? `.${format}` : platform === 'darwin' ? '.dmg' : platform === 'win32' ? '.exe' : platform === 'linux' ? (product === RS ? '.deb' : '.AppImage') : undefined;
  if (!extension) return undefined;
  const matches = assets.filter(asset => asset && typeof asset.name === 'string' && asset.name.endsWith(extension) && !/[\\/]/.test(asset.name));
  const prefix = product === RS ? /^(?:AraraCodeRS-|arara-code-rs_)/ : /^(?!AraraCodeRS-|arara-code-rs_)/;
  const compatible = asset => prefix.test(asset.name) && ( platform === 'darwin' && /universal/i.test(asset.name) || (arch === 'arm64' ? /arm64|aarch64/i.test(asset.name) : !/arm64|aarch64|ia32|armv7/i.test(asset.name)));
  return matches.find(compatible);
}

async function latestCompanion(product, options = {}) {
  if (!COMPANIONS.includes(product)) throw new Error('Unknown companion');
  if ((options.platform || process.platform) === 'win32' && product === RS) throw new Error('Compatible stable release unavailable');
  if ((options.platform || process.platform) === 'win32') return latestStoreVersion(product, options);
  const response = await (options.fetch || fetch)(releasesApi(product, '?per_page=30'), { signal: options.signal || AbortSignal.timeout(10000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Arara-Companion' } });
  if (!response.ok) throw new Error(`Release check failed: HTTP ${response.status}`);
  const releases = await response.json();
  if (!Array.isArray(releases)) throw new Error('Invalid companion releases');
  let latest;
  for (const release of releases) {
    if (!release || release.draft || release.prerelease || typeof release.tag_name !== 'string' || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name) || !Array.isArray(release.assets)) continue;
    const asset = companionAsset(release.assets, product, options.platform || process.platform, options.arch || process.arch, options.format);
    if (!asset || !release.assets.some(item => item?.name === 'SHA256SUMS')) continue;
    if (!latest || newerVersion(release.tag_name.replace(/^v/, ''), latest.replace(/^v/, ''))) latest = release.tag_name;
  }
  if (!latest) throw new Error('Compatible stable release unavailable');
  return latest;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function prepareCompanion(product, options = {}) {
  if (!COMPANIONS.includes(product)) throw new Error('Unknown companion');
  if ((options.platform || process.platform) === 'win32') throw new Error('Use the Microsoft Store to install or update this product');
  const root = options.root || companionDownloadRoot(product);
  const get = options.fetch || fetch;
  const signal = options.signal || AbortSignal.timeout(30 * 60_000);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const metadata = join(root, 'ready.json');
  try {
    const cached = JSON.parse(await readFile(metadata, 'utf8'));
    if ((!options.arch || cached.arch === options.arch) && (!options.version || cached.version === options.version) && (!options.format || cached.file?.endsWith(`.${options.format}`)) && typeof cached.file === 'string' && basename(cached.file) === cached.file && /^[a-f0-9]{64}$/.test(cached.sha256) && await digest(join(root, cached.file)) === cached.sha256) return join(root, cached.file);
  } catch { }
  const base = releaseDownload(product);
  const request = async url => {
    const response = await get(url, { signal, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Arara-Companion' } });
    if (!response.ok) throw new Error(`Companion download failed: HTTP ${response.status}`);
    return response;
  };
  if (options.version && !/^v?\d+\.\d+\.\d+$/.test(options.version)) throw new Error('Invalid companion version');
  const release = await (await request(releasesApi(product, `/${options.version ? `tags/${encodeURIComponent(options.version)}` : 'latest'}`))).json();
  if (options.version && release.tag_name !== options.version) throw new Error('Unexpected companion release');
  if (release.draft || release.prerelease || !Array.isArray(release.assets)) throw new Error('Stable companion release unavailable');
  const asset = companionAsset(release.assets, product, options.platform || process.platform, options.arch || process.arch, options.format);
  const sums = release.assets.find(item => item.name === 'SHA256SUMS');
  if (!asset || !sums || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 2 * 1024 ** 3) throw new Error('Compatible companion installer unavailable');
  for (const item of [asset, sums]) {
    if (typeof item.browser_download_url !== 'string' || !item.browser_download_url.startsWith(options.version ? `${base}${options.version}/` : base) || new URL(item.browser_download_url).search || new URL(item.browser_download_url).hash) throw new Error('Invalid companion release URL');
  }
  const checksums = await (await request(sums.browser_download_url)).text();
  const checksum = checksums.split(/\r?\n/).map(line => /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line)).find(match => match?.[2] === asset.name)?.[1]?.toLowerCase();
  if (!checksum) throw new Error('Companion checksum unavailable');
  const target = join(root, asset.name);
  const partial = join(root, `${randomUUID()}.partial`);
  try {
    const response = await request(asset.browser_download_url);
    if (!response.body) throw new Error('Empty companion download');
    let bytes = 0;
    const limit = new Transform({ transform(chunk, _encoding, done) { bytes += chunk.length; done(bytes > asset.size ? new Error('Companion download too large') : null, chunk); } });
    await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(partial, { flags: 'wx', mode: 0o600 }), { signal });
    if (bytes !== asset.size || await digest(partial) !== checksum) throw new Error('Companion checksum mismatch');
    await rename(partial, target);
    const staging = join(root, `${randomUUID()}.json`);
    await require('node:fs/promises').writeFile(staging, JSON.stringify({ file: asset.name, sha256: checksum, version: release.tag_name, arch: options.arch || process.arch }), { mode: 0o600 });
    await rename(staging, metadata);
    return target;
  } finally { await unlink(partial).catch(() => undefined); }
}

module.exports = { installedCompanion, installedMacCompanionVersion, pruneInstalledMacCompanion, companionAsset, prepareCompanion, latestCompanion, ...require('./store'), ...require('./mac-install'), ...require('./linux-install') };
