const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const desktop = require('../embed-arara-desktop.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara desktop embed '));
const write = (file, text, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode ? { mode } : undefined);
};
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const pack = (name, source, entries) => {
  const archive = path.join(dir, `${name}.tar.gz`);
  const result = spawnSync('tar', ['-czf', archive, '-C', source, ...entries], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return archive;
};
const lock = (name, assets) => {
  const file = path.join(dir, `${name}.lock.json`);
  write(file, JSON.stringify({ version: '9.8.7', repo: 'https://github.com/arara-ide/arara-desktop', assets }));
  return file;
};
const quiet = { log: () => {}, fetcher: () => { throw new Error('network is not allowed in tests'); } };

(async () => {
  try {
    const repoLock = desktop.readLock(path.join(root, 'arara-desktop.lock.json'));
    for (const key of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']) assert.match(repoLock.assets[key] || '', /^[a-f0-9]{64}$/, `lock must pin ${key}`);

    const source = fs.readFileSync(path.join(root, 'scripts/build.sh'), 'utf8');
    for (const platform of ['linux', 'win32', 'darwin']) assert.match(source, new RegExp(`embed-arara-desktop\\.cjs" embed ${platform} "\\$\\{VSCODE_ARCH\\}"`), `${platform} build must embed Arara Desktop`);
    assert.ok(source.indexOf('embed-arara-desktop.cjs" embed darwin') < source.indexOf('scripts/sign-macos.sh" "${APP}"'), 'macOS must embed Arara Desktop before signing');
    assert.match(fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8'), /node scripts\/tests\/embed-arara-desktop\.cjs/, 'CI must run this test');

    const mac = path.join(dir, 'mac');
    write(path.join(mac, 'Arara Desktop.app/Contents/MacOS/arara-desktop'), '#!/bin/sh\necho desktop\n');
    write(path.join(mac, 'Arara Desktop.app/Contents/Info.plist'), '<plist/>');
    const macPackage = pack('mac', mac, ['Arara Desktop.app']);
    const app = path.join(dir, 'out/Arara Code.app');
    fs.mkdirSync(path.join(app, 'Contents/Resources/app'), { recursive: true });
    write(path.join(app, 'Contents/Helpers/Arara Desktop.app/stale'), 'old');
    const macExecutable = await desktop.embed('darwin', 'arm64', app, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('mac', { 'darwin-arm64': sha(macPackage) }), ARARA_DESKTOP_PACKAGE: macPackage } });
    assert.equal(macExecutable, path.join(app, 'Contents/Helpers/Arara Desktop.app/Contents/MacOS/arara-desktop'));
    assert.equal(fs.readFileSync(macExecutable, 'utf8'), '#!/bin/sh\necho desktop\n');
    assert.equal(fs.statSync(macExecutable).mode & 0o777, 0o755);
    assert.ok(fs.existsSync(path.join(app, 'Contents/Helpers/Arara Desktop.app/Contents/Info.plist')));
    assert.ok(!fs.existsSync(path.join(app, 'Contents/Helpers/Arara Desktop.app/stale')), 'embedding must replace an older copy');
    assert.deepEqual(fs.readdirSync(path.dirname(app)), ['Arara Code.app'], 'staging folder must be removed');

    const linux = path.join(dir, 'linux');
    write(path.join(linux, 'arara-desktop'), 'ELF');
    write(path.join(linux, 'version.json'), '{"version":"9.8.7"}');
    write(path.join(linux, 'arara-desktop.png'), 'png');
    const linuxPackage = pack('linux', linux, ['arara-desktop', 'version.json', 'arara-desktop.png']);
    const ide = path.join(dir, 'VSCode-linux-x64');
    fs.mkdirSync(path.join(ide, 'resources/app'), { recursive: true });
    const linuxExecutable = await desktop.embed('linux', 'x64', ide, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('linux', { 'linux-x64': sha(linuxPackage) }), ARARA_DESKTOP_PACKAGE: linuxPackage } });
    assert.equal(linuxExecutable, path.join(ide, 'resources/app/resources/arara-desktop/arara-desktop'));
    assert.deepEqual(fs.readdirSync(path.dirname(linuxExecutable)).sort(), ['arara-desktop', 'arara-desktop.png', 'version.json']);
    assert.equal(fs.statSync(linuxExecutable).mode & 0o777, 0o755);

    const windows = path.join(dir, 'windows');
    write(path.join(windows, 'arara-desktop.exe'), 'MZ');
    write(path.join(windows, 'version.json'), '{}');
    const windowsPackage = pack('windows', windows, ['arara-desktop.exe', 'version.json']);
    const win = path.join(dir, 'VSCode-win32-x64');
    fs.mkdirSync(win);
    const windowsExecutable = await desktop.embed('win32', 'x64', win, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('windows', { 'win32-x64': sha(windowsPackage) }), ARARA_DESKTOP_PACKAGE: windowsPackage } });
    assert.equal(windowsExecutable, path.join(win, 'resources/app/resources/arara-desktop/arara-desktop.exe'));

    const missing = [];
    assert.equal(await desktop.embed('linux', 'arm64', ide, { ...quiet, log: line => missing.push(line), env: { ARARA_DESKTOP_LOCK: lock('linux', { 'linux-x64': sha(linuxPackage) }) } }), undefined);
    assert.match(missing.join('\n'), /no linux-arm64 package/);

    const before = fs.readFileSync(linuxExecutable, 'utf8');
    await assert.rejects(desktop.embed('linux', 'x64', ide, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('wrong', { 'linux-x64': '0'.repeat(64) }), ARARA_DESKTOP_PACKAGE: linuxPackage } }), /checksum mismatch/);
    assert.equal(fs.readFileSync(linuxExecutable, 'utf8'), before, 'a rejected package must keep the current copy');

    const evil = path.join(dir, 'evil');
    write(path.join(evil, 'arara-desktop'), 'ELF');
    write(path.join(evil, 'extra.sh'), 'rm -rf /');
    const evilPackage = pack('evil', evil, ['arara-desktop', 'extra.sh']);
    await assert.rejects(desktop.embed('linux', 'x64', ide, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('evil', { 'linux-x64': sha(evilPackage) }), ARARA_DESKTOP_PACKAGE: evilPackage } }), /Unsafe Arara Desktop entry: extra\.sh/);

    fs.symlinkSync('/etc/passwd', path.join(evil, 'version.json'));
    const linkPackage = pack('link', evil, ['arara-desktop', 'version.json']);
    await assert.rejects(desktop.embed('linux', 'x64', ide, { ...quiet, env: { ARARA_DESKTOP_LOCK: lock('link', { 'linux-x64': sha(linkPackage) }), ARARA_DESKTOP_PACKAGE: linkPackage } }), /only files and folders/);

    assert.throws(() => desktop.safeEntries('../arara-desktop\n', '-rw-r--r-- x\n', 'linux'), /Unsafe/);
    assert.throws(() => desktop.safeEntries('/arara-desktop\n', '-rw-r--r-- x\n', 'linux'), /Unsafe/);
    assert.throws(() => desktop.safeEntries('Arara Desktop.app/../../x\n', '-rw-r--r-- x\n', 'darwin'), /Unsafe/);
    assert.throws(() => desktop.safeEntries('version.json\n', '-rw-r--r-- x\n', 'linux'), /missing its executable/);
    write(path.join(dir, 'foreign.json'), JSON.stringify({ version: '1.0.0', repo: 'https://example.com/fork', assets: {} }));
    assert.throws(() => desktop.readLock(path.join(dir, 'foreign.json')), /must come from/);
    write(path.join(dir, 'badkey.json'), JSON.stringify({ version: '1.0.0', repo: 'https://github.com/arara-ide/arara-desktop', assets: { 'freebsd-x64': 'a'.repeat(64) } }));
    assert.throws(() => desktop.readLock(path.join(dir, 'badkey.json')), /Invalid Arara Desktop asset/);
    assert.throws(() => desktop.verify(Buffer.alloc(161 * 1024 * 1024), 'a'.repeat(64)), /too large/);

    const fetched = [];
    const sums = `${'b'.repeat(64)}  arara-desktop-linux-x64.tar.gz\n${'a'.repeat(64)}  arara-desktop-darwin-arm64.tar.gz\n${'c'.repeat(64)}  other.txt\n`;
    const refreshed = path.join(dir, 'refreshed.json');
    const updated = await desktop.refreshLock('1.2.3', { env: { ARARA_DESKTOP_LOCK: refreshed }, fetcher: async url => { fetched.push(url); return { ok: true, arrayBuffer: async () => Buffer.from(sums) }; } });
    assert.deepEqual(fetched, ['https://github.com/arara-ide/arara-desktop/releases/download/v1.2.3/SHA256SUMS']);
    assert.deepEqual(Object.keys(updated.assets), ['darwin-arm64', 'linux-x64']);
    assert.deepEqual(desktop.readLock(refreshed), updated);
    await assert.rejects(desktop.refreshLock('latest', { env: { ARARA_DESKTOP_LOCK: refreshed } }), /Usage/);

    console.log('PASS embed-arara-desktop');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
