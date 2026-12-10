const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || '../../../arara-browser/node_modules/playwright');
const locale = process.argv[2] || 'en';
const catalog = require(`../../locales/${locale.split('-')[0]}.json`);

const root = path.resolve(__dirname, '../..');
const source = process.env.ARARA_CODE_SOURCE || path.join(root, '.work/vscodium/vscode');
const product = require(path.join(source, 'product.json'));
const executable = process.platform === 'darwin' ? path.join(product.nameLong + '.app', 'Contents/MacOS', product.nameShort)
  : process.platform === 'win32' ? product.nameShort + '.exe' : product.applicationName;

async function verify(directory, fixture) {
  const profile = path.join(directory, 'profile');
  const workspace = path.join(profile, 'workspace');
  const opened = path.join(workspace, 'orchestra-opened');
  const user = path.join(profile, 'User');
  const storage = path.join(user, 'globalStorage');
  await fs.mkdir(storage, { recursive: true });
  await fs.mkdir(workspace);
  const database = new DatabaseSync(path.join(storage, 'state.vscdb'));
  try {
    database.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
    database.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)')
      .run('arara.arara-ai', JSON.stringify({ 'arara.setup.v1.completed': true }));
  } finally {
    database.close();
  }
  await fs.writeFile(path.join(user, 'settings.json'), JSON.stringify({
    'window.titleBarStyle': 'custom', 'window.menuStyle': 'custom', 'workbench.startupEditor': 'none', 'workbench.layoutControl.enabled': true,
    'extensions.autoUpdate': false, 'update.mode': 'none', 'telemetry.telemetryLevel': 'off',
  }));

  const env = { ...process.env, VSCODE_DEV: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VSCODE_NLS_CONFIG;
  const app = await electron.launch({
    executablePath: process.env.ARARA_ELECTRON_PATH || path.join(source, '.build/electron', executable),
    cwd: source, env, args: ['.', workspace, '--no-sandbox', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust',
      `--locale=${locale}`, `--user-data-dir=${profile}`, `--extensions-dir=${path.join(directory, 'extensions')}`,
      `--builtin-extensions-dir=${path.join(directory, 'builtins')}`, `--extensionDevelopmentPath=${fixture}`],
  });
  try {
    const page = await app.firstWindow();
    if (locale !== 'en' && await page.evaluate(() => globalThis._VSCODE_NLS_LANGUAGE === 'en')) {
      console.log('Development host uses English. Rendering the workbench with the ' + locale + ' catalog fixture.');
      await page.addInitScript(language => Object.defineProperty(globalThis, '_VSCODE_NLS_LANGUAGE', {
        configurable: true, get: () => language, set() {},
      }), locale);
      await page.reload();
    }
    page.setDefaultTimeout(8000);
    const titleBar = page.locator('.part.titlebar');
    const button = key => titleBar.getByRole('button', { name: catalog[key], exact: true });
    const launcher = button('Arara Chat');
    const orchestra = button('Orchestra');
    const friends = button('Friends');
    const update = titleBar.locator('.arara-update-action > .action-label');
    await launcher.waitFor({ timeout: 35000 });
    const background = control => control.evaluate(element => getComputedStyle(element).backgroundColor);
    const primary = await background(update);
    assert.notEqual(primary, 'rgba(0, 0, 0, 0)');
    let right = 0;
    for (const control of [update, orchestra, launcher, friends]) {
      const box = await control.boundingBox();
      assert.ok(box && box.x >= right, 'Update, Orchestra, Chat and Friends appear in order');
      right = box.x + box.width;
      if (control !== update) assert.notEqual(await background(control), primary);
    }
    await launcher.click();
    await launcher.press('Enter');
    await friends.click();
    for (const open of [() => launcher.click({ button: 'right' }), () => launcher.press('Shift+F10')]) {
      await open();
      const menu = page.getByRole('menu').filter({ hasText: catalog['Arara settings'] });
      await menu.waitFor();
      assert.equal(await menu.getByRole('menuitem').count(), 5);
      for (const key of ['Open Obsidian', 'Sync Obsidian vault', 'Export Obsidian workspace', 'Import Obsidian workspace', 'Arara settings']) {
        assert.equal(await menu.getByRole('menuitem', { name: catalog[key], exact: true }).count(), 1);
      }
      await page.keyboard.press('Escape');
      assert.ok(await launcher.evaluate(element => document.activeElement === element));
    }
    await page.keyboard.press('ArrowLeft');
    assert.ok(await orchestra.evaluate(element => element === document.activeElement), 'Orchestra receives keyboard focus');
    await page.keyboard.press('Enter');
    const deadline = Date.now() + 8000;
    while (!await fs.stat(opened).catch(() => null)) {
      assert.ok(Date.now() < deadline, 'The Orchestra command did not run');
      await delay(50);
    }
    assert.equal(await fs.readFile(path.join(workspace, 'actions'), 'utf8'), 'chat chat friends ');
    console.log('PASS: title buttons, primary commands, context menu, keyboard and focus (' + locale + ').');
  } catch (error) {
    console.error('Commands:', await fs.readFile(path.join(workspace, 'actions'), 'utf8').catch(() => 'none'));
    throw error;
  } finally {
    const watchdog = setTimeout(() => app.process().kill('SIGKILL'), 5000);
    try {
      await app.close();
    } finally {
      clearTimeout(watchdog);
    }
  }
}

async function main() {
  const directory = await fs.mkdtemp(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'arara-title-launcher-'));
  try {
    const fixture = path.join(directory, 'fixture');
    await Promise.all(['fixture', 'builtins'].map(name => fs.mkdir(path.join(directory, name))));
    await fs.writeFile(path.join(fixture, 'package.json'), JSON.stringify({
      name: 'title-launcher-fixture', publisher: 'arara', version: '0.0.1', engines: { vscode: '^1.100.0' },
      main: './extension.cjs', activationEvents: ['onStartupFinished'],
    }));
    await fs.writeFile(path.join(fixture, 'extension.cjs'), `const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');
exports.activate = async context => {
  context.subscriptions.push(vscode.commands.registerCommand('arara.ui.titleLauncher3.run', () =>
    fs.writeFile(path.join(vscode.workspace.workspaceFolders[0].uri.fsPath, 'orchestra-opened'), '')));
  for (const [slot, name] of [['arara.ui.titleLauncher', 'chat'], ['arara.ui.titleLauncher4', 'friends']]) {
    context.subscriptions.push(vscode.commands.registerCommand(slot + '.run', () =>
      fs.appendFile(path.join(vscode.workspace.workspaceFolders[0].uri.fsPath, 'actions'), name + ' ')));
  }
  for (const key of ['arara.obsidian.available', 'arara.ui.titleLauncher4', 'arara.ui.titleLauncher', 'arara.ui.titleLauncher2', 'arara.ui.titleLauncher3', 'arara.update.available']) {
    await vscode.commands.executeCommand('setContext', key, true);
  }
};`);
    await verify(directory, fixture);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
