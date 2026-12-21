'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { installMacDmg, macUpdateRequirement, MAC_APP_RUNNING } = require('../../extensions/arara-update/src/mac-install');

const native = promisify(execFile);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function stopIsolatedApp(destination) {
  const { stdout } = await native('/bin/ps', ['-axo', 'pid=,comm=']);
  const pids = stdout.split('\n').map(line => /^\s*(\d+)\s+(.+)$/.exec(line))
    .filter(match => match?.[2].startsWith(`${destination}/Contents/`)).map(match => Number(match[1]));
  for (const pid of pids) {
    try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
  if (pids.length) await pause(1000);
}

async function openIsolatedApp(home, destination, launchEnv) {
  const extension = join(home, 'fixture-extension');
  const marker = join(home, 'launched.json');
  const installer = require.resolve('../../extensions/arara-update/src/mac-install');
  const other = await runFromBundle(join(destination, 'Contents/MacOS/Arara Code'));
  const probe = `require(${JSON.stringify(installer)}).macMainPid(${JSON.stringify(join(destination, 'Contents/Resources/app'))}).then(pid => process.stdout.write(String(pid)), error => { console.error(error); process.exitCode = 1; });`;
  await fs.mkdir(extension, { recursive: true });
  await fs.writeFile(join(extension, 'package.json'), JSON.stringify({ name: 'update-launch-fixture', publisher: 'arara-test', version: '1.0.0', engines: { vscode: '^1.134.0' }, activationEvents: ['*'], main: './extension.js' }));
  await fs.writeFile(join(extension, 'extension.js'), `const vscode = require('vscode');
exports.activate = async () => {
  try {
    const assert = require('node:assert/strict');
    const { macMainPid, macAppPids } = require(${JSON.stringify(installer)});
    const main = await macMainPid(vscode.env.appRoot);
    const { stdout } = await require('node:util').promisify(require('node:child_process').execFile)(process.execPath, ['-e', ${JSON.stringify(probe)}], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 15000 });
    const pids = await macAppPids(${JSON.stringify(destination)});
    assert.ok(pids.includes(${other.pid}));
    assert.ok(pids.includes(main));
    assert.notEqual(main, ${other.pid});
    assert.equal(Number(stdout.trim()), main);
    require('node:fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ appRoot: vscode.env.appRoot, main, pids }));
  } catch (error) {
    require('node:fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ error: String(error.stack || error) }));
  } finally {
    await vscode.commands.executeCommand('workbench.action.quit');
  }
};
`);
  const args = ['--user-data-dir', join(home, 'profile'), '--extensions-dir', join(home, 'extensions'),
    '--shared-data-dir', join(home, 'shared'), '--agent-plugins-dir', join(home, 'plugins'),
    '--agents-user-data-dir', join(home, 'agents'), '--agents-extensions-dir', join(home, 'agents-extensions'),
    `--extensionDevelopmentPath=${extension}`, '--skip-welcome', '--skip-release-notes', '--disable-telemetry', '--disable-updates', '--use-mock-keychain'];
  for (const name of ['arara-update', 'arara-ai', 'arara-bot', 'arara-orchestra']) args.push('--disable-extension', `arara.${name}`);
  const env = { ...launchEnv, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache') };
  try {
    await native('/usr/bin/open', ['-W', '-n', '-a', destination, '--args', ...args], { env, timeout: 90000 });
    const result = JSON.parse(await fs.readFile(marker, 'utf8'));
    assert.equal(result.error, undefined, result.error);
    assert.equal(result.appRoot, join(destination, 'Contents/Resources/app'));
    assert.ok(result.pids.length >= 2);
    console.log('PASS: the real extension host and its nested helper select their own main process while another instance uses the same bundle');
  } finally { await stopChild(other); }
}

async function runFromBundle(executable) {
  const child = spawn(executable, ['-e', 'setInterval(() => {}, 1000)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' });
  await once(child, 'spawn');
  await pause(500);
  assert.equal(child.exitCode, null, `${executable} must keep running for the fixture`);
  return child;
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit'); child.kill(); await exited;
}

async function respectRunningApplication(image, destination, options) {
  const main = await runFromBundle(join(destination, 'Contents/MacOS/Arara Code'));
  try {
    await assert.rejects(installMacDmg(image, 'arara-code', options), error => error.code === MAC_APP_RUNNING);
    await fs.access(join(destination, 'Contents/Resources/app/previous-version'));
  } finally { await stopChild(main); }
  console.log('PASS: an open main application blocks the direct installation and keeps the installed copy');
  return runFromBundle(join(destination, 'Contents/Frameworks/Arara Code Helper (Plugin).app/Contents/MacOS/Arara Code Helper (Plugin)'));
}

async function cleanFailedStageInsideElectron(home, image, destination) {
  await native('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', destination]);
  const installer = require.resolve('../../extensions/arara-update/src/mac-install');
  const script = `require(${JSON.stringify(installer)}).installMacDmg(${JSON.stringify(image)}, 'arara-code', { home: ${JSON.stringify(home)}, appRoot: ${JSON.stringify(join(destination, 'Contents/Resources/app'))}, tmpdir: ${JSON.stringify(home)}, waitPid: process.pid }).then(() => process.exit(2), error => { process.stdout.write(String(error.code)); process.exit(require('node:fs').statSync(${JSON.stringify(join(destination, 'Contents/Resources/app/node_modules.asar'))}).isDirectory() ? 0 : 3); });`;
  const result = await native(join(destination, 'Contents/MacOS/Arara Code'), ['-e', script], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 180000 });
  assert.equal(result.stdout.trim(), 'ERR_MAC_GATEKEEPER_REJECTED');
  assert.deepEqual((await fs.readdir(join(home, 'Applications'))).filter(name => name.startsWith('.arara-install-')), []);
  console.log('PASS: inside Electron, a rejected ad-hoc installation removes its staged bundle, including ASAR archives');
}

async function rejectDifferentSigner(home, destination, options) {
  const payload = join(home, 'other-publisher');
  const app = join(payload, 'Arara Code.app');
  await fs.mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await fs.writeFile(join(app, 'Contents/Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.arara.code</string><key>CFBundleExecutable</key><string>fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  await fs.copyFile('/usr/bin/true', join(app, 'Contents/MacOS/fixture'));
  await native('/usr/bin/codesign', ['--force', '--sign', '-', app]);
  const image = join(home, 'other-publisher.dmg');
  await native('/usr/bin/hdiutil', ['create', '-srcfolder', payload, '-volname', 'Arara Signer Fixture', '-fs', 'HFS+', '-format', 'UDZO', image]);
  await assert.rejects(installMacDmg(image, 'arara-code', options), error => /code failed to satisfy specified code requirement/.test(error.stderr || ''));
  await native('/usr/bin/codesign', ['--verify', '--deep', '--strict', destination]);
  console.log('PASS: a valid ad-hoc signature with the same bundle ID cannot replace the installed publisher');
}

(async () => {
  assert.equal(process.platform, 'darwin', 'Run this integration test on macOS');
  assert.ok(process.env.ARARA_UPDATE_DMG, 'Set ARARA_UPDATE_DMG to a local release DMG');
  const image = resolve(process.env.ARARA_UPDATE_DMG);
  const installed = process.env.ARARA_UPDATE_INSTALLED_APP || '/Applications/Arara Code.app';
  const home = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'arara-mac-auto-')));
  const destination = join(home, 'Applications/Arara Code.app');
  const calls = [];
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const run = async (command, args, options) => {
    calls.push([command, args]);
    if (command === '/usr/bin/open') {
      assert.deepEqual(args, [destination]);
      return openIsolatedApp(home, destination, options?.env || env);
    }
    return native(command, args, options);
  };
  try {
    await fs.mkdir(join(home, 'Applications'));
    await native('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noacl', installed, destination]);
    const signature = await native('/usr/bin/codesign', ['--display', '--requirements', '-', destination]);
    const requirement = macUpdateRequirement(`${signature.stdout}\n${signature.stderr}`, 'arara-code');
    assert.ok(requirement, 'The installed app must have a persistent certificate-bound signature');
    const previous = join(destination, 'Contents/Resources/app/previous-version');
    await fs.writeFile(previous, 'previous');
    const options = { home, appRoot: join(destination, 'Contents/Resources/app'), tmpdir: home, open: false };
    const leftover = await respectRunningApplication(image, destination, options);
    try { assert.equal(await installMacDmg(image, 'arara-code', { ...options, open: true }, { execFile: run, env }), destination); }
    finally { await stopChild(leftover); }
    console.log('PASS: a leftover helper of a closed application does not block the update');
    await assert.rejects(fs.access(previous));
    assert.ok(!calls.some(([command]) => command.endsWith('spctl')));
    await native('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--all-architectures', destination]);
    await native('/usr/bin/codesign', ['--verify', '--strict', '-R', requirement, destination]);
    console.log('PASS: real release DMG replaces an isolated installed copy after verifying the same signing certificate');
    await rejectDifferentSigner(home, destination, options);
    assert.ok(calls.some(([command]) => command === '/usr/bin/open'));
    console.log('PASS: LaunchServices opens the updated release with isolated profiles and the real extension host confirms its bundle');
    await cleanFailedStageInsideElectron(home, image, destination);
  } finally {
    await stopIsolatedApp(destination);
    await fs.rm(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
