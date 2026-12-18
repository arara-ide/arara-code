const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const command = 'arara.window.showSystemNotification';
const title = 'Arara Code';
const body = 'System notification test';

async function run() {
  const vscode = require('vscode');
  const ready = vscode.Uri.file(process.env.ARARA_NOTIFICATION_READY);
  for (let i = 0; i < 200; i++) {
    if (await vscode.workspace.fs.stat(ready).then(() => true, () => false)) break;
    await delay(100);
  }
  const result = process.env.ARARA_NOTIFICATION_RESULT;
  await writeFile(result, 'Running extension commands');
  try {
    await vscode.commands.executeCommand('setContext', 'arara.modal.viewType', undefined);
    assert.ok((await vscode.commands.getCommands()).includes(command), 'System notification command is missing');
    assert.deepEqual(await vscode.commands.executeCommand(command, '', body), { supported: false, clicked: false });
    assert.deepEqual(await vscode.commands.executeCommand(command, title, body), { supported: true, clicked: true });
    await writeFile(result, 'PASS');
  } catch (error) {
    await writeFile(result, 'FAIL: ' + error.stack);
    throw error;
  }
}

async function smoke() {
  const source = process.env.ARARA_UPSTREAM_SOURCE || path.resolve(__dirname, '../../.work/vscodium/vscode');
  const { _electron: electron } = require(path.join(source, 'node_modules/playwright'));
  const dir = await mkdtemp(path.join(tmpdir(), 'arara-system-notification-'));
  const workspace = path.join(dir, 'workspace');
  const extension = path.join(dir, 'extension');
  const profile = path.join(dir, 'profile');
  const ready = path.join(dir, 'ready');
  const result = path.join(dir, 'result');
  const native = path.join(dir, 'native');
  let app;
  try {
    await Promise.all([mkdir(workspace), mkdir(extension), mkdir(path.join(profile, 'User'), { recursive: true })]);
    await writeFile(path.join(extension, 'package.json'), JSON.stringify({
      name: 'system-notification-fixture', publisher: 'arara-test', version: '0.0.1', engines: { vscode: '*' },
    }));
    await writeFile(path.join(profile, 'User/settings.json'), JSON.stringify({
      'workbench.startupEditor': 'none', 'update.mode': 'none', 'extensions.autoUpdate': false,
      'window.confirmBeforeQuit': 'never', 'telemetry.telemetryLevel': 'off',
    }));
    const env = { ...process.env, VSCODE_DEV: '1', ARARA_NOTIFICATION_READY: ready, ARARA_NOTIFICATION_RESULT: result };
    delete env.ELECTRON_RUN_AS_NODE;
    const binary = process.platform === 'darwin' ? 'Arara Code.app/Contents/MacOS/Arara Code'
      : process.platform === 'win32' ? 'Arara Code.exe' : 'arara-code';
    app = await electron.launch({
      executablePath: process.env.ARARA_ELECTRON_PATH || path.join(source, '.build/electron', binary),
      cwd: source, env, args: [
        '.', workspace, '--disable-gpu', '--disable-extensions', '--disable-workspace-trust',
        '--skip-welcome', '--skip-release-notes', '--user-data-dir=' + profile,
        '--extensions-dir=' + path.join(dir, 'extensions'), '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + __filename,
      ],
    });
    await app.evaluate(({ Notification }, expected) => {
      const { appendFileSync } = process.getBuiltinModule('node:fs');
      const show = Notification.prototype.show;
      Notification.prototype.show = function () {
        if (this.title === expected.title && this.body === expected.body) {
          appendFileSync(expected.native, 'Electron Notification.show called\n');
          this.once('failed', (_event, error) => appendFileSync(expected.native, 'Electron failed: ' + error + '\n'));
          this.once('show', () => this.emit('click'));
        }
        return show.call(this);
      };
    }, { title, body, native });
    await writeFile(ready, '');
    for (let i = 0; i < 250; i++) {
      const status = await readFile(result, 'utf8').catch(() => '');
      if (status.startsWith('FAIL:')) throw new Error(status);
      const events = await readFile(native, 'utf8').catch(() => '');
      if (events.includes('Electron failed:')) throw new Error(events.trim());
      if (status === 'PASS') {
        console.log('PASS: extension command reached Electron and the system notification emitted show');
        return;
      }
      await delay(100);
    }
    const status = await readFile(result, 'utf8').catch(() => 'Extension test did not start');
    const events = await readFile(native, 'utf8').catch(() => 'Electron did not receive the test notification');
    throw new Error('System notification fixture timed out: ' + status + '\n' + events);
  } finally {
    await app?.evaluate(({ app: electronApp }) => { setImmediate(() => electronApp.exit(0)); }).catch(() => {});
    await app?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}

module.exports = { run };
if (require.main === module) smoke().catch(error => { console.error(error); process.exitCode = 1; });
