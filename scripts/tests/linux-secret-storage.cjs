'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const sourcePath = 'src/vs/platform/encryption/electron-main/encryptionMainService.ts';
const patchPath = path.resolve(__dirname, '../../patches/code/0057-linux-secret-storage-fallback.patch');
const fixtureSecret = 'isolated-secret-fixture';

function encryptionService(source, safeStorageElectron, app, isLinux) {
  const code = stripTypeScriptTypes(source
    .replace(/^import .*;\r?\n/gm, '')
    .replace('@ILogService private readonly logService: ILogService', 'logService: ILogService')
    .replace(/\) \{\r?\n\t\t\/\/ if this commandLine/, ') {\n\t\tthis.logService = logService;\n\t\t// if this commandLine')
    .replace('export class EncryptionMainService', 'class EncryptionMainService'));
  const Service = vm.runInNewContext(code + '\nEncryptionMainService;', {
    safeStorageElectron, app, isLinux, isMacintosh: !isLinux, isWindows: false, Buffer,
    PasswordStoreCLIOption: { basic: 'basic' },
  });
  return new Service({ trace() {}, error() {} });
}

async function checkBranches(source) {
  const calls = [];
  let hasKeyring = true;
  const app = { isReady: () => true, commandLine: { getSwitchValue: () => '' } };
  const storage = {
    isEncryptionAvailable: () => hasKeyring,
    isAsyncEncryptionAvailable: async () => true,
    encryptString(value) { calls.push('native'); return Buffer.from(value); },
    async encryptStringAsync(value) { calls.push('fallback'); return Buffer.from(value); },
    decryptString(value) { if (!hasKeyring) throw Error('Keyring unavailable'); return value.toString(); },
    async decryptStringAsync(value) { return { result: value.toString() }; },
  };
  const linux = encryptionService(source, storage, app, true);
  assert.equal(await linux.isEncryptionAvailable(), true);
  await linux.encrypt(fixtureSecret);
  hasKeyring = false;
  assert.equal(await linux.isEncryptionAvailable(), true);
  const encrypted = await linux.encrypt(fixtureSecret);
  assert.equal(await linux.decrypt(encrypted), fixtureSecret);
  assert.deepEqual(calls, ['native', 'fallback']);
  const mac = encryptionService(source, storage, app, false);
  assert.equal(await mac.isEncryptionAvailable(), false);
  assert.deepEqual(calls, ['native', 'fallback']);
}

async function checkWithElectron(action) {
  assert.ok(['original', 'save', 'load'].includes(action));
  const { safeStorage, app } = require('electron');
  const directory = process.env.ARARA_SECRET_STORAGE_FIXTURE || '/tmp/arara-secret-storage';
  const profile = path.join(directory, 'profile');
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  app.setPath('userData', profile);
  await app.whenReady();
  try {
    assert.equal(safeStorage.isEncryptionAvailable(), false, 'fixture must have no native keyring');
    const source = fs.readFileSync(path.join(__dirname, action === 'original' ? 'original.ts' : 'patched.ts'), 'utf8');
    const service = encryptionService(source, safeStorage, app, true);
    const encryptedPath = path.join(directory, 'ciphertext');
    if (action === 'original') assert.equal(await service.isEncryptionAvailable(), false);
    else {
      assert.equal(await service.isEncryptionAvailable(), true);
      if (action === 'save') {
        const encrypted = await service.encrypt(fixtureSecret);
        assert.ok(!encrypted.includes(fixtureSecret));
        fs.writeFileSync(encryptedPath, encrypted, { mode: 0o600 });
      } else {
        assert.equal(await service.decrypt(fs.readFileSync(encryptedPath, 'utf8')), fixtureSecret);
      }
    }
    console.log(`PASS: Linux Electron ${action} with no system keyring`);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
}

async function main() {
  const upstream = path.resolve(process.env.ARARA_PATCHED_SOURCE || path.resolve(__dirname, '../../.work/vscodium/vscode'));
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-secret-fallback-'));
  const source = path.join(fixture, sourcePath);
  const git = args => execFileSync('git', ['apply', ...args, patchPath], { cwd: fixture, stdio: 'pipe' });
  try {
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.copyFileSync(path.join(upstream, sourcePath), source);
    try { git(['--check']); }
    catch { git(['--reverse']); }
    fs.copyFileSync(source, path.join(fixture, 'original.ts'));
    git([]);
    fs.copyFileSync(source, path.join(fixture, 'patched.ts'));
    const original = fs.readFileSync(path.join(fixture, 'original.ts'), 'utf8');
    await assert.rejects(() => checkBranches(original), { code: 'ERR_ASSERTION' });
    await checkBranches(fs.readFileSync(source, 'utf8'));
    console.log('PASS: patched service uses native encryption first and falls back only on Linux');
    if (process.env.ARARA_LINUX_ELECTRON) {
      assert.equal(process.platform, 'linux');
      const runner = path.join(fixture, 'run.cjs');
      fs.copyFileSync(__filename, runner);
      for (const action of ['original', 'save', 'load']) {
        execFileSync(process.env.ARARA_LINUX_ELECTRON, ['--no-sandbox', runner], {
          env: { ...process.env, ARARA_SECRET_STORAGE_ACTION: action, ARARA_SECRET_STORAGE_FIXTURE: fixture, DBUS_SESSION_BUS_ADDRESS: `unix:path=${path.join(fixture, 'absent-bus')}`, XDG_CURRENT_DESKTOP: 'GNOME' },
          stdio: 'inherit', timeout: 30000,
        });
      }
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

if (process.versions.electron) void checkWithElectron(process.env.ARARA_SECRET_STORAGE_ACTION);
else main().catch(error => { console.error(error); process.exitCode = 1; });
