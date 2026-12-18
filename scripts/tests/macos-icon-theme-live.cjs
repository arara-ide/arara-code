const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const customFileExtension = 'arara-signature-fixture';

async function open(app, home, round) {
  const executable = path.join(app, 'Contents', 'MacOS', 'Arara Code');
  const result = path.join(home, `${round}.json`);
  const extension = path.join(home, 'fixture');
  const logPath = path.join(home, `${round}.log`);
  const log = await fs.open(logPath, 'w');
  const skipBuiltins = ['arara-ai', 'arara-bot', 'arara-orchestra', 'arara-studio', 'arara-update'];
  const env = { ...process.env, HOME: home, ARARA_ICON_TEST_RESULT: result,
    VSCODE_SKIP_BUILTIN_EXTENSIONS: skipBuiltins.map(id => `arara.${id}`).join(',') };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['--user-data-dir', path.join(home, 'profile'), '--extensions-dir', path.join(home, 'extensions'),
    '--shared-data-dir', path.join(home, 'shared'), '--agent-plugins-dir', path.join(home, 'plugins'),
    '--agents-user-data-dir', path.join(home, 'agents'), '--agents-extensions-dir', path.join(home, 'agents-extensions'),
    `--extensionDevelopmentPath=${extension}`,
    '--disable-telemetry', '--disable-updates', '--skip-welcome', '--skip-release-notes', '--use-mock-keychain', '--use-inmemory-secretstorage'];
  const child = spawn(executable, args, { env, stdio: ['ignore', log.fd, log.fd] });
  const exited = once(child, 'exit');
  try {
    for (let attempt = 0; attempt < 120; attempt++) {
      const output = await fs.readFile(result, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (output) {
        await Promise.race([exited, delay(4000, undefined, { ref: false })]);
        return JSON.parse(output);
      }
      if (child.exitCode !== null || child.signalCode !== null) break;
      await delay(500);
    }
    throw new Error(`The extension host did not report activation on launch ${round}\n${await fs.readFile(logPath, 'utf8')}`);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    await log.close();
  }
}

async function verify(app) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'arara-mac-icon-theme-'));
  const profile = path.join(home, 'profile', 'User');
  const fixture = path.join(home, 'fixture');
  const verifySignature = () => execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  try {
    const product = JSON.parse(await fs.readFile(path.join(app, 'Contents', 'Resources', 'app', 'product.json'), 'utf8'));
    const storage = path.join(profile, 'globalStorage');
    await fs.mkdir(storage, { recursive: true });
    const database = new DatabaseSync(path.join(storage, 'state.vscdb'));
    try {
      database.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
      database.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run(product.startupWebview.extensionId,
        JSON.stringify({ [product.startupWebview.completedKey]: true }));
    } finally {
      database.close();
    }
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({
      'arara.startupSurface': 'editor',
      'workbench.iconTheme': 'vscode-icons',
      'extensions.autoUpdate': false,
      'vsicons.dontShowNewVersionMessage': true,
      'vsicons.associations.files': [{ icon: 'js', extensions: [customFileExtension], format: 'svg' }],
    }));
    await fs.mkdir(fixture);
    await fs.writeFile(path.join(fixture, 'package.json'), JSON.stringify({
      name: 'icon-signature-fixture', publisher: 'arara-test', version: '1.0.0', engines: { vscode: '^1.82.0' },
      activationEvents: ['onStartupFinished'], main: './extension.js',
    }));
    await fs.writeFile(path.join(fixture, 'extension.js'), `const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const vscode = require('vscode');
async function verifyCustomization(location, theme) {
  await vscode.commands.executeCommand('vscode-icons.regenerateIcons');
  const themePath = path.join(location, theme);
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      if (JSON.parse(fs.readFileSync(themePath, 'utf8')).fileExtensions[${JSON.stringify(customFileExtension)}]) return;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    await delay(250);
  }
  throw new Error('Configured file icon missing');
}
exports.activate = async () => {
  const result = process.env.ARARA_ICON_TEST_RESULT;
  try {
    const icons = vscode.extensions.getExtension('vscode-icons-team.vscode-icons');
    await icons.activate();
    const location = icons.extensionPath;
    const theme = icons.packageJSON.contributes.iconThemes[0].path;
    if (!icons.packageJSON.version.endsWith('-arara-bundled')) await verifyCustomization(location, theme);
    fs.writeFileSync(result + '.tmp', JSON.stringify({ location }));
  } catch (error) {
    fs.writeFileSync(result + '.tmp', JSON.stringify({ error: String(error.stack || error) }));
  }
  fs.renameSync(result + '.tmp', result);
  await vscode.commands.executeCommand('workbench.action.quit');
};
`);
    verifySignature();
    const first = await open(app, home, 1);
    assert.equal(first.error, undefined, first.error);
    verifySignature();
    const second = await open(app, home, 2);
    assert.equal(second.error, undefined, second.error);
    verifySignature();
    assert.equal(path.dirname(await fs.realpath(second.location)), await fs.realpath(path.join(home, 'extensions')));
    console.log('PASS: the signed app stays valid and the profile extension applies a custom icon');
  } finally {
    await fs.rm(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

verify(path.resolve(process.argv[2])).catch(error => { console.error(error); process.exitCode = 1; });
