#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'https://github.com/arara-ide/arara-desktop';
const MAXIMUM = 160 * 1024 * 1024;
const PLATFORMS = ['darwin', 'linux', 'win32'];
const ARCHES = ['x64', 'arm64'];

function lockFile(env = process.env) {
  return env.ARARA_DESKTOP_LOCK || path.join(ROOT, 'arara-desktop.lock.json');
}

function readLock(file = lockFile()) {
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(lock.version || '')) throw new Error(`Invalid Arara Desktop version in ${file}`);
  if (lock.repo !== REPO) throw new Error(`Arara Desktop must come from ${REPO}`);
  if (!lock.assets || typeof lock.assets !== 'object') throw new Error(`Missing Arara Desktop assets in ${file}`);
  for (const [key, sha] of Object.entries(lock.assets)) {
    const [platform, arch] = key.split('-');
    if (!PLATFORMS.includes(platform) || !ARCHES.includes(arch) || !/^[a-f0-9]{64}$/.test(sha)) throw new Error(`Invalid Arara Desktop asset ${key}`);
  }
  return lock;
}

function assetName(platform, arch) {
  return `arara-desktop-${platform}-${arch}.tar.gz`;
}

function packageRoot(platform) {
  return platform === 'darwin' ? 'Arara Desktop.app' : platform === 'win32' ? 'arara-desktop.exe' : 'arara-desktop';
}

function embeddedTarget(platform, packaged) {
  return platform === 'darwin' ? path.join(packaged, 'Contents/Helpers/Arara Desktop.app') : path.join(packaged, 'resources/app/resources/arara-desktop');
}

function embeddedExecutable(platform, packaged) {
  const target = embeddedTarget(platform, packaged);
  return platform === 'darwin' ? path.join(target, 'Contents/MacOS/arara-desktop') : path.join(target, packageRoot(platform));
}

function safeEntries(list, verbose, platform) {
  const root = packageRoot(platform);
  const entries = list.split(/\r?\n/).filter(Boolean);
  const extras = platform === 'linux' ? ['version.json', 'arara-desktop.png'] : platform === 'win32' ? ['version.json'] : [];
  const allowed = name => name === root || name === `${root}/` || platform === 'darwin' && name.startsWith(`${root}/`) || extras.includes(name);
  if (!entries.length || entries.length > 1000) throw new Error('Unexpected Arara Desktop package size');
  for (const name of entries) {
    if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name) || name.split('/').some(part => part === '..' || part === '.') || !allowed(name)) throw new Error(`Unsafe Arara Desktop entry: ${name}`);
  }
  if (!entries.some(name => name === root || name.startsWith(`${root}/`))) throw new Error('Arara Desktop package is missing its executable');
  if (verbose.split(/\r?\n/).filter(Boolean).some(line => !/^[d-]/.test(line))) throw new Error('Arara Desktop package may contain only files and folders');
  return root;
}

function verify(data, sha) {
  if (data.length > MAXIMUM) throw new Error('Arara Desktop package is too large');
  const actual = crypto.createHash('sha256').update(data).digest('hex');
  if (actual !== sha) throw new Error(`Arara Desktop checksum mismatch: expected ${sha}, got ${actual}`);
  return data;
}

async function download(url, fetcher = fetch) {
  const response = await fetcher(url, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Arara Desktop download failed (${response.status}): ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAXIMUM) throw new Error('Arara Desktop package is too large');
  return data;
}

function tar(args, cwd) {
  const result = spawnSync('tar', args, { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`tar ${args[0]} failed: ${result.stderr || result.error}`);
  return result.stdout;
}

async function embed(platform, arch, packaged, { env = process.env, fetcher = fetch, log = console.log } = {}) {
  if (!PLATFORMS.includes(platform) || !ARCHES.includes(arch)) throw new Error(`Unsupported platform ${platform}-${arch}`);
  if (!fs.statSync(packaged).isDirectory()) throw new Error(`Packaged IDE not found: ${packaged}`);
  const lock = readLock(lockFile(env));
  const sha = lock.assets[`${platform}-${arch}`];
  if (!sha) {
    log(`! Arara Desktop ${lock.version} has no ${platform}-${arch} package; the IDE will install it on demand`);
    return undefined;
  }
  const name = assetName(platform, arch);
  const url = `${lock.repo}/releases/download/v${lock.version}/${name}`;
  const data = verify(env.ARARA_DESKTOP_PACKAGE ? fs.readFileSync(env.ARARA_DESKTOP_PACKAGE) : await download(url, fetcher), sha);
  const target = embeddedTarget(platform, packaged);
  const stage = fs.mkdtempSync(path.join(path.dirname(path.resolve(packaged)), '.arara-desktop-'));
  try {
    fs.writeFileSync(path.join(stage, 'package.tar.gz'), data, { mode: 0o600 });
    const root = safeEntries(tar(['-tzf', 'package.tar.gz'], stage), tar(['-tvzf', 'package.tar.gz'], stage), platform);
    fs.mkdirSync(path.join(stage, 'unpacked'));
    tar(['-xzf', 'package.tar.gz', '-C', 'unpacked'], stage);
    const unpacked = path.join(stage, 'unpacked');
    const executable = platform === 'darwin' ? path.join(unpacked, root, 'Contents/MacOS/arara-desktop') : path.join(unpacked, root);
    if (!fs.statSync(executable).size) throw new Error('Arara Desktop executable is empty');
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (platform === 'darwin') fs.renameSync(path.join(unpacked, root), target);
    else {
      fs.mkdirSync(target, { recursive: true });
      for (const entry of fs.readdirSync(unpacked)) fs.renameSync(path.join(unpacked, entry), path.join(target, entry));
    }
    const installed = embeddedExecutable(platform, packaged);
    if (platform !== 'win32') fs.chmodSync(installed, 0o755);
    log(`» Arara Desktop ${lock.version} embedded at ${path.relative(path.dirname(path.resolve(packaged)), installed)}`);
    return installed;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

async function refreshLock(version, { env = process.env, fetcher = fetch } = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error('Usage: embed-arara-desktop.cjs lock <major.minor.patch>');
  const sums = (await download(`${REPO}/releases/download/v${version}/SHA256SUMS`, fetcher)).toString('utf8');
  const assets = {};
  for (const line of sums.split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+\*?arara-desktop-(darwin|linux|win32)-(x64|arm64)\.tar\.gz$/.exec(line.trim());
    if (match) assets[`${match[2]}-${match[3]}`] = match[1];
  }
  if (!Object.keys(assets).length) throw new Error(`No Arara Desktop packages listed for v${version}`);
  const lock = { version, repo: REPO, assets: Object.fromEntries(Object.entries(assets).sort(([a], [b]) => a.localeCompare(b))) };
  fs.writeFileSync(lockFile(env), `${JSON.stringify(lock, null, 2)}\n`);
  return lock;
}

module.exports = { readLock, assetName, embeddedTarget, embeddedExecutable, safeEntries, verify, embed, refreshLock };

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  const run = command === 'embed' && args.length === 3 ? embed(args[0], args[1], args[2]) : command === 'lock' && args.length === 1 ? refreshLock(args[0]).then(lock => console.log(`arara-desktop.lock.json → ${lock.version}`)) : Promise.reject(new Error('Usage: embed-arara-desktop.cjs embed <darwin|linux|win32> <x64|arm64> <packaged IDE> | lock <version>'));
  run.catch(error => { console.error(`! ${error.message}`); process.exit(1); });
}
