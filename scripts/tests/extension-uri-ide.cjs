const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const source = path.resolve(__dirname, '../../.work/vscodium/vscode');
const product = require(path.join(source, 'product.json'));
const overlay = require('../../branding/product.overlay.json');
const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || path.join(source, 'node_modules/playwright'));
const araraId = 'arara.arara-ai';
const otherId = 'arara-test.uri-handler';
const executable = process.platform === 'darwin' ? path.join(product.nameLong + '.app', 'Contents/MacOS', product.nameShort)
  : process.platform === 'win32' ? product.nameShort + '.exe' : product.applicationName;

function writeExtension(directory, id, displayName) {
  const [publisher, name] = id.split('.');
  const extension = path.join(directory, name);
  fs.mkdirSync(extension, { recursive: true });
  fs.writeFileSync(path.join(extension, 'package.json'), JSON.stringify({
    publisher, name, displayName, version: '0.0.1', engines: { vscode: '*' },
    main: './extension.cjs', activationEvents: ['onUri'],
  }));
  fs.writeFileSync(path.join(extension, 'extension.cjs'), `
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
exports.activate = context => {
  context.subscriptions.push(vscode.window.registerUriHandler({
    handleUri: uri => fs.appendFileSync(path.join(context.extensionPath, 'received'), uri.toString(true) + '\\n'),
  }));
};
`);
  return path.join(extension, 'received');
}

function wasReceived(file, uri) {
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8').split('\n').includes(uri);
}

async function waitForReceipt(file, uri) {
  const deadline = Date.now() + 15000;
  while (!wasReceived(file, uri)) {
    assert.ok(Date.now() < deadline, `Extension did not receive ${uri}`);
    await delay(100);
  }
}

function dispatch(app, uri) {
  return app.evaluate(({ app }, value) => app.emit('open-url', { preventDefault() {} }, value), uri);
}

async function verify(directory) {
  const profile = path.join(directory, 'profile');
  const builtins = path.join(directory, 'builtins');
  fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
    'workbench.startupEditor': 'none', 'extensions.autoUpdate': false, 'update.mode': 'none',
  }));
  const araraReceipts = writeExtension(builtins, araraId, 'Arara');
  const otherReceipts = writeExtension(builtins, otherId, 'URI Test');

  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(VSCODE_|ELECTRON_)/.test(name)));
  const app = await electron.launch({
    executablePath: process.env.ARARA_ELECTRON_PATH || path.join(source, '.build/electron', executable),
    cwd: source,
    env: { ...env, VSCODE_DEV: '1' },
    args: ['.', '--locale=en', '--disable-telemetry', '--disable-updates', '--skip-welcome', '--skip-release-notes',
      '--user-data-dir=' + profile, '--extensions-dir=' + path.join(directory, 'extensions'), '--builtin-extensions-dir=' + builtins],
  });
  try {
    const page = await app.firstWindow();
    await page.locator('.monaco-workbench').waitFor();
    const prompt = page.getByRole('dialog').filter({ hasText: 'to open this URI?' });
    const invite = (scheme, code) => `${scheme}://${araraId}/friends/invite?code=${code}`;
    for (const code of ['ABCDE-FGHJK-MNPQR', 'ABCDE-FGHJK-MNPQS']) {
      const uri = invite(product.urlProtocol, code);
      await dispatch(app, uri);
      await waitForReceipt(araraReceipts, uri);
      assert.equal(await prompt.count(), 0);
    }

    const otherScheme = invite('https', 'ABCDE-FGHJK-MNPQR');
    await dispatch(app, otherScheme);
    await prompt.getByText("Allow 'Arara' extension to open this URI?", { exact: true }).waitFor({ timeout: 10000 });
    await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();

    const otherExtension = `${product.urlProtocol}://${otherId}/open`;
    await dispatch(app, otherExtension);
    await prompt.getByText("Allow 'URI Test' extension to open this URI?", { exact: true }).waitFor({ timeout: 10000 });
    assert.equal(wasReceived(otherReceipts, otherExtension), false);
    await prompt.getByRole('button', { name: 'Open', exact: true }).click();
    await waitForReceipt(otherReceipts, otherExtension);
    assert.equal(wasReceived(araraReceipts, otherScheme), false);
  } finally {
    await app.close();
  }
}

(async () => {
  assert.equal(product.urlProtocol, overlay.urlProtocol);
  assert.deepEqual(product.trustedExtensionProtocolHandlers, [araraId], 'Prepare the IDE with the current product overlay.');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-extension-uri-'));
  try {
    await verify(directory);
    console.log('PASS: Arara URLs opened before and after activation, other schemes and extensions still prompted.');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
