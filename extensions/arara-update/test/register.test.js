'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { afterEach, describe, it, mock } = require('node:test');
const { registerUpdate } = require('../src/register');
const { setLanguage } = require('../src/i18n');

const ready = { version: '1.135.06780', file: '/cache/arara-code.deb' };
const tick = () => new Promise(resolve => setImmediate(resolve));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function harness({ platform = 'linux', product = {}, appRoot = '/usr/share/arara-code/resources/app', language = 'en', remoteName, extensionKind = 1, translated = false, background = false } = {}) {
  const state = {
    translated, macInstalls: [], macInstall: async () => {},
    external: [],
    product: { version: '1.135.06700', ...product }, executed: [], messages: [], errors: [], terminals: [], closeListeners: [],
    information: () => undefined, dialogs: [], command: undefined, checker: undefined, downloads: undefined, spawned: [], execFiles: [],
    execFile: async () => {}, removed: [], latest: async () => null, prepare: async () => ready, cached: async () => ready, startup: async () => null, startupVersions: [],
  };
  const vscode = {
    ExtensionKind: { UI: 1, Workspace: 2 },
    ProgressLocation: { Notification: 15 },
    env: { appRoot, language, remoteName, openExternal: async uri => { state.external.push(uri.value); return true; } },
    Uri: { file: file => ({ fsPath: file }), parse: value => ({ value }) },
    commands: {
      executeCommand: async (...args) => { state.executed.push(args); },
      registerCommand: (id, fn) => { state.command = { id, fn }; return { dispose() {} }; },
    },
    window: {
      terminals: [],
      withProgress: (_options, task) => task(),
      showInformationMessage: (text, ...args) => { state.messages.push(text); state.dialogs.push([text, ...args]); return state.information(text, ...args); },
      showErrorMessage: text => { state.errors.push(text); },
      setStatusBarMessage: text => { state.messages.push(text); },
      createTerminal: options => {
        const terminal = { options, sent: [], shown: false, disposed: false, show() { this.shown = true; }, sendText(text, run) { this.sent.push([text, run]); }, dispose() { this.disposed = true; } };
        state.terminals.push(terminal);
        vscode.window.terminals.push(terminal);
        return terminal;
      },
      onDidCloseTerminal: listener => { state.closeListeners.push(listener); return { dispose() {} }; },
    },
  };
  class Checker {
    constructor(options) { this.options = options; state.checker = this; }
    latest(than) { return state.latest(than); }
    start() { this.started = true; }
    dispose() {}
  }
  class Downloads {
    constructor(root, target) { this.root = root; this.target = target; state.downloads = this; }
    prepare(version) { return state.prepare(version); }
    cached(version) { return state.cached(version); }
    startup(current) { state.startupVersions.push(current); return state.startup(current); }
  }
  const deps = {
    readFileSync: () => JSON.stringify(state.product), existsSync: () => true,
    mkdir: async () => {}, readdir: async () => ['AraraCode.app'],
    mkdtemp: async () => '/tmp/arara-update-fixture', rmdir: async file => { state.removed.push(file); }, tmpdir: () => '/tmp',
    execFile: async (...args) => { state.execFiles.push(args); return state.execFile(...args); },
    spawn: (...args) => {
      const child = Object.assign(new EventEmitter(), { unref() {} });
      state.spawned.push({ args, child });
      queueMicrotask(() => child.emit('spawn'));
      return child;
    },
    macMainPid: async () => 1234, installMacDmg: async (...args) => { state.macInstalls.push(args); return state.macInstall(...args); },
    homedir: () => '/home/user', platform, arch: 'x64', env: { PATH: '/bin', ...(background ? { ARARA_VIBES_BACKGROUND: '1' } : {}) }, Checker, Downloads, StoreChecker: class { constructor(options) { state.store = options; } start() {} dispose() {} }, translated: () => state.translated === true,
    installedCompanion: () => '/Applications/Arara Code.app', installedMacCompanionVersion: async () => ready.version,
  };
  const subscriptions = [];
  const context = { subscriptions, extension: { extensionKind }, globalStorageUri: { fsPath: '/storage' } };
  const result = registerUpdate(context, vscode, deps);
  const contextValues = key => state.executed.filter(call => call[0] === 'setContext' && call[1] === key).map(call => call[2]);
  return {
    state, vscode, result, subscriptions,
    available: () => contextValues('arara.update.available'),
    busy: () => contextValues('arara.update.busy'),
    click: () => state.command.fn(),
    closeTerminal: terminal => state.closeListeners.forEach(listener => listener(terminal)),
    found: async (update = ready) => { state.prepare = async () => update; state.cached = async () => update; await state.checker.options.onUpdate({ current: state.product.version, latest: update.version }); },
  };
}

afterEach(() => { setLanguage('en'); mock.timers.reset(); });

describe('update button', () => {
  it('starts RS on short versions and waits for two matching disk reads before offering restart', async () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const h = harness({ platform: 'darwin', product: { applicationName: 'arara-code-rs', version: '0.1.5' } });
    assert.equal(h.state.checker.options.currentVersion, '0.1.5');
    assert.equal(h.state.checker.options.target.product, 'arara-code-rs');
    const values = () => h.state.executed.filter(call => call[1] === 'arara.update.installed').map(call => call[2]);
    h.state.product.version = '0.1.6';
    mock.timers.tick(30000);
    assert.deepEqual(values(), [false]);
    mock.timers.tick(30000);
    assert.deepEqual(values(), [false, true]);
    await Promise.resolve();
    assert.deepEqual(h.state.executed.filter(call => call[0] === 'arara.update.restart'), [['arara.update.restart', { installedVersion: '0.1.6' }]]);
    h.state.product.version = '0.1.5';
    mock.timers.tick(30000);
    assert.deepEqual(values(), [false, true, false]);
    assert.equal(harness({ product: { version: '0.1.5' } }).result, undefined);
  });
  it('cleans the hidden Mac host using the installed editor version without starting a second downloader', async () => {
    const h = harness({ platform: 'darwin', background: true });
    await tick();
    assert.deepEqual(h.state.startupVersions, [ready.version]);
    assert.equal(h.state.checker.started, undefined);
    const editor = harness({ platform: 'darwin' });
    await tick();
    assert.deepEqual(editor.state.startupVersions, ['1.135.06700']);
    assert.equal(editor.state.checker.started, true);
  });
  it('uses the Microsoft Store for Store installs: hidden until the catalog has a newer version, then opens the product page', async () => {
    const h = harness({ platform: 'win32', appRoot: 'C:\\Program Files\\WindowsApps\\AraraCode.AraraCode_1.135.7347.0_x64__r0jhj54qmdcam\\resources\\app' });
    assert.equal(h.state.downloads, undefined);
    assert.deepEqual(h.available(), [false]);
    await h.state.store.onUpdate({ current: h.state.product.version, latest: '1.135.07366' });
    assert.deepEqual(h.available(), [false, true]);
    await h.click();
    assert.deepEqual(h.state.external, ['ms-windows-store://pdp/?ProductId=9PLLLF8RWMMM']);
    assert.equal(h.state.spawned.length, 0);
  });

  it('picks the Mac package of the real processor, including an Intel app under Rosetta', () => {
    assert.equal(harness({ platform: 'darwin' }).state.downloads.target.arch, 'x64');
    assert.equal(harness({ platform: 'darwin', translated: true }).state.downloads.target.arch, 'arm64');
    assert.equal(harness({ platform: 'linux', translated: true }).state.downloads.target.arch, 'x64');
  });

  it('stays hidden until download completes, then installs the .deb in a terminal', async () => {
    const h = harness();
    assert.equal(h.state.downloads.target.format, 'deb');
    assert.deepEqual(h.state.checker.options.target, h.state.downloads.target);
    assert.equal(h.state.downloads.root, '/storage/ide-update-temp');
    const download = deferred();
    h.state.prepare = () => download.promise;
    const pending = h.state.checker.options.onUpdate({ current: '1.135.06700', latest: ready.version });
    await tick();
    assert.deepEqual(h.available(), [false]);
    download.resolve(ready);
    await pending;
    assert.deepEqual(h.available(), [false, true]);
    await h.click();
    const [terminal] = h.state.terminals;
    assert.equal(terminal.options.cwd, '/cache');
    assert.equal(terminal.options.shellPath, '/bin/bash');
    assert.equal(terminal.options.waitOnExit, false);
    assert.equal(terminal.options.name, 'Arara Code 1.135.06780 · Update');
    assert.equal(terminal.shown, true);
    assert.deepEqual(terminal.sent, [["sudo apt install '/cache/arara-code.deb' && exit", true]]);
    assert.ok(!h.state.executed.some(call => call[0] === 'revealFileInOS'));
  });

  it('starts checking only after the cache cleanup and does not publish a cached installer before confirming the release', async () => {
    const h = harness();
    h.state.startup = async () => ready;
    await tick();
    assert.equal(h.state.checker.started, true);
    assert.deepEqual(h.available(), [false]);
  });

  it('keeps the button hidden after a failed download', async () => {
    const h = harness();
    h.state.prepare = async () => { throw new Error('offline'); };
    await assert.rejects(h.state.checker.options.onUpdate({ current: '1.135.06700', latest: ready.version }));
    assert.deepEqual(h.available(), [false]);
  });

  it('does not show a button after disposal during download', async () => {
    const h = harness();
    const download = deferred();
    h.state.prepare = () => download.promise;
    const pending = h.state.checker.options.onUpdate({ current: '1.135.06700', latest: ready.version });
    h.subscriptions[1].dispose();
    download.resolve(ready);
    await pending;
    assert.deepEqual(h.available(), [false]);
  });

  it('downloads a release published after the cached one before installing on click', async () => {
    const h = harness();
    await h.found();
    const newer = { version: '1.135.06800', file: '/cache/new/arara-code.deb' };
    const asked = [];
    h.state.latest = async than => { asked.push(than); return { current: '1.135.06700', latest: newer.version }; };
    const prepared = [];
    h.state.prepare = async version => { prepared.push(version); return newer; };
    h.state.cached = async version => version === newer.version ? newer : ready;
    await h.click();
    assert.deepEqual(asked, [ready.version]);
    assert.deepEqual(prepared, [newer.version]);
    assert.deepEqual(h.state.terminals[0].sent, [["sudo apt install '/cache/new/arara-code.deb' && exit", true]]);
  });

  it('does not reinstall a version that is already on disk', async () => {
    const h = harness();
    await h.found();
    h.state.product = { version: ready.version };
    await h.click();
    assert.deepEqual(h.available(), [false, true, false]);
    assert.deepEqual(h.busy(), [false, true, false]);
    assert.ok(h.state.messages.some(text => text.includes(ready.version)));
    assert.equal(h.state.terminals.length, 0);
  });

  it('does nothing in dev builds or when running on a remote workspace host', () => {
    const dev = harness({ product: { version: '1.135.0-dev' } });
    assert.equal(dev.result, undefined);
    assert.equal(dev.state.command, undefined);
    const remote = harness({ remoteName: 'ssh-remote', extensionKind: 2 });
    assert.equal(remote.result, undefined);
    assert.equal(remote.state.downloads, undefined);
    assert.deepEqual(remote.available(), [false]);
  });

  it('keeps working locally in a remote window, where it runs as a UI extension', () => {
    assert.notEqual(harness({ remoteName: 'ssh-remote' }).result, undefined);
  });

  for (const [platform, product, format, file, instruction] of [
    ['linux', { araraInstallFormat: 'appimage' }, 'AppImage', '/cache/AraraCode-linux-x64-1.135.06780.AppImage', 'previous AppImage'],
    ['win32', { target: 'user' }, 'system', '/cache/AraraCodeSetup-x64-1.135.06780.exe', 'uninstall the old UserSetup'],
    ['win32', {}, 'zip', '/cache/AraraCode-win32-x64-1.135.06780.zip', 'data folder'],
  ]) {
    it(`prepares ${platform} ${JSON.stringify(product)} and leaves manual replacement or migration to the user`, async () => {
      const h = harness({ platform, product });
      assert.equal(h.state.downloads.target.format, format);
      await h.found({ ...ready, file });
      await h.click();
      assert.ok(h.state.executed.some(call => call[0] === 'revealFileInOS' && call[1].fsPath === file));
      assert.ok(h.state.messages.some(text => text.includes(instruction)));
      assert.equal(h.state.terminals.length, 0);
    });
  }

  for (const [language, file, expected] of [
    ['en', '/cache/arara-code-linux-x64-1.135.06780.tar.gz', 'Arara Code 1.135.06780 is downloaded. Extract the selected file.'],
    ['pt-br', '/cache/arara-code-linux-x64-1.135.06780.tar.gz', 'O Arara Code 1.135.06780 foi baixado. Extraia o arquivo selecionado'],
    ['es', '/cache/arara-code-linux-x64-1.135.06780.tar.gz', 'Se descargó Arara Code 1.135.06780. Extrae el archivo seleccionado'],
  ]) {
    it(`shows a complete translated reveal message for Linux tar.gz in ${language}`, async () => {
      const h = harness({ platform: 'linux', language, appRoot: '/opt/arara-code/resources/app' });
      await h.found({ ...ready, file });
      await h.click();
      assert.ok(h.state.executed.some(call => call[0] === 'revealFileInOS' && call[1].fsPath === file));
      assert.ok(h.state.messages.some(text => text.startsWith(expected)), h.state.messages.join('\n'));
    });
  }

  it('waits for Continue in the macOS modal before revealing the app and quitting', async () => {
    const h = harness({ platform: 'darwin', language: 'pt-br' });
    await h.found({ ...ready, file: '/cache/AraraCode-darwin-x64-1.135.06780.zip' });
    const confirmation = deferred();
    h.state.information = () => confirmation.promise;
    const pending = h.click();
    await tick();
    assert.deepEqual(h.state.execFiles.map(([command]) => command), ['/usr/bin/ditto', '/usr/bin/xattr']);
    assert.deepEqual(h.state.dialogs.at(-1).slice(1), [{ modal: true }, 'Continuar']);
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
    confirmation.resolve('Continuar');
    await pending;
    assert.deepEqual(h.state.execFiles.map(([command]) => command), ['/usr/bin/ditto', '/usr/bin/xattr', '/usr/bin/open']);
    assert.equal(h.state.executed.filter(([command]) => command === 'workbench.action.quit').length, 1);
    assert.deepEqual(h.state.execFiles[2][1], ['-R', '/home/user/Downloads/AraraCode-1.135.06780/AraraCode.app']);
    assert.ok(h.state.messages.some(text => text.startsWith('Arara Code 1.135.06780: Feche o Arara Code')));
  });

  for (const [language, proceed] of [['en', 'Continue'], ['pt-br', 'Continuar'], ['es', 'Continuar']]) {
    it(`confirms, stages the signed DMG and quits for automatic installation in ${language}`, async () => {
      const h = harness({ platform: 'darwin', language });
      await h.found({ ...ready, file: '/cache/AraraCode-darwin-arm64-1.135.06780.dmg' });
      const confirmation = deferred();
      h.state.information = () => confirmation.promise;
      const pending = h.click();
      await tick();
      assert.deepEqual(h.state.dialogs.at(-1).slice(1), [{ modal: true }, proceed]);
      assert.equal(h.state.execFiles.length, 0);
      assert.equal(h.state.spawned.length, 0);
      confirmation.resolve(proceed);
      await pending;
      assert.deepEqual(h.state.execFiles, []);
      assert.deepEqual(h.state.macInstalls, [[ '/cache/AraraCode-darwin-arm64-1.135.06780.dmg', 'arara-code', { appRoot: '/usr/share/arara-code/resources/app', waitPid: 1234 } ]]);
      assert.equal(h.state.executed.filter(([command]) => command === 'workbench.action.quit').length, 1);
      assert.deepEqual(h.busy(), [false, true, false]);
      assert.equal(h.state.removed.length, 0);
    });
  }

  it('does not mount a DMG or quit after Cancel', async () => {
    const h = harness({ platform: 'darwin' });
    await h.found({ ...ready, file: '/cache/update.dmg' });
    await h.click();
    assert.equal(h.state.execFiles.length, 0);
    assert.equal(h.state.spawned.length, 0);
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
    assert.deepEqual(h.busy(), [false, true, false]);
  });

  it('keeps the IDE open and reports a staging or permission failure', async () => {
    const h = harness({ platform: 'darwin' });
    await h.found({ ...ready, file: '/cache/update.dmg' });
    h.state.information = () => 'Continue';
    h.state.macInstall = async () => { throw new Error('Permission denied'); };
    await h.click();
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
    assert.equal(h.state.errors.length, 1);
    assert.deepEqual(h.busy(), [false, true, false]);
  });

  for (const [language, proceed, open, fragment] of [
    ['en', 'Continue', 'Open installer in Finder', 'macOS blocked automatic installation'],
    ['pt-br', 'Continuar', 'Abrir instalador no Finder', 'O macOS bloqueou a instalação automática'],
    ['es', 'Continuar', 'Abrir instalador en Finder', 'macOS bloqueó la instalación automática'],
  ]) {
    for (const accept of [true, false]) {
      it(`offers manual installation after Gatekeeper rejection in ${language}, accepted=${accept}`, async () => {
        const h = harness({ platform: 'darwin', language });
        const file = '/cache/update.dmg';
        await h.found({ ...ready, file });
        h.state.information = (_text, _options, action) => action === proceed ? proceed : accept ? open : undefined;
        h.state.macInstall = async () => { throw Object.assign(new Error('rejected'), { code: 'ERR_MAC_GATEKEEPER_REJECTED' }); };
        await h.click();
        assert.ok(h.state.messages.at(-1).includes(fragment));
        assert.deepEqual(h.state.dialogs.at(-1).slice(1), [{ modal: true }, open]);
        assert.deepEqual(h.state.execFiles, accept ? [['/usr/bin/open', [file]]] : []);
        assert.equal(h.state.errors.length, 0);
        assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
        assert.deepEqual(h.busy(), [false, true, false]);
      });
    }
  }

  it('reports a Finder failure during manual installation and allows another attempt', async () => {
    const h = harness({ platform: 'darwin' });
    await h.found({ ...ready, file: '/cache/update.dmg' });
    h.state.information = (_text, _options, action) => action;
    h.state.macInstall = async () => { throw Object.assign(new Error('rejected'), { code: 'ERR_MAC_GATEKEEPER_REJECTED' }); };
    h.state.execFile = async () => { throw new Error('Finder unavailable'); };
    await h.click();
    assert.equal(h.state.errors.length, 1);
    assert.deepEqual(h.busy(), [false, true, false]);
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
  });

  it('leaves Finder closed and allows retry when the macOS modal is dismissed', async () => {
    const h = harness({ platform: 'darwin' });
    await h.found({ ...ready, file: '/cache/AraraCode-darwin-x64-1.135.06780.zip' });
    await h.click();
    assert.deepEqual(h.state.execFiles.map(([command]) => command), ['/usr/bin/ditto', '/usr/bin/xattr']);
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
    assert.deepEqual(h.busy(), [false, true, false]);
  });

  it('keeps macOS running and reports an error when Finder cannot open', async () => {
    const h = harness({ platform: 'darwin' });
    await h.found({ ...ready, file: '/cache/AraraCode-darwin-x64-1.135.06780.zip' });
    h.state.information = () => 'Continue';
    h.state.execFile = async command => {
      if (command === '/usr/bin/open') throw new Error('Finder failed');
    };
    await h.click();
    assert.ok(!h.state.executed.some(([command]) => command === 'workbench.action.quit'));
    assert.equal(h.state.errors.length, 1);
    assert.deepEqual(h.busy(), [false, true, false]);
  });

});

describe('update button while updating', () => {
  it('turns busy before checking the latest release and keeps it until the Linux terminal closes', async () => {
    const h = harness();
    await h.found();
    const answer = deferred();
    h.state.latest = () => answer.promise;
    const pending = h.click();
    assert.deepEqual(h.busy(), [false, true]);
    answer.resolve(null);
    await pending;
    assert.equal(h.state.terminals[0].sent.length, 1);
    assert.deepEqual(h.busy(), [false, true]);
    h.closeTerminal({});
    assert.deepEqual(h.busy(), [false, true]);
    h.closeTerminal(h.state.terminals[0]);
    assert.deepEqual(h.busy(), [false, true, false]);
  });

  it('ignores clicks while updating', async () => {
    const h = harness();
    await h.found();
    await h.click();
    await h.click();
    assert.equal(h.state.terminals.length, 1);
  });

  it('goes back to Update two minutes after opening the installer when the terminal stays open', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const h = harness();
    await h.found();
    await h.click();
    mock.timers.tick(2 * 60_000 - 1);
    assert.equal(h.busy().at(-1), true);
    mock.timers.tick(1);
    assert.equal(h.busy().at(-1), false);
    await h.click();
    assert.equal(h.state.terminals.length, 2);
    assert.equal(h.state.terminals[0].disposed, true);
    h.closeTerminal(h.state.terminals[0]);
    assert.equal(h.busy().at(-1), true);
    h.closeTerminal(h.state.terminals[1]);
    assert.deepEqual(h.busy(), [false, true, false, true, false]);
  });

  it('goes back to Update right away when opening the installer fails', async () => {
    const h = harness();
    await h.found();
    const error = new Error('disk');
    h.state.cached = async () => { throw error; };
    const log = mock.method(console, 'error', () => {});
    try {
      await h.click();
      assert.deepEqual(log.mock.calls[0].arguments, ['[arara update] Installation failed', error]);
    } finally {
      log.mock.restore();
    }
    assert.deepEqual(h.state.errors, ['Could not open the update installer. Try clicking Update again.']);
    assert.equal(h.state.terminals.length, 0);
    assert.deepEqual(h.busy(), [false, true, false]);
  });

  it('waits for the Windows installer process to exit, with the path outside the command line', async () => {
    const h = harness({ platform: 'win32', product: { target: 'system' } });
    const file = 'C:\\cache\\AraraCodeSetup-x64-1.135.06780.exe';
    await h.found({ ...ready, file });
    await h.click();
    const [{ args: [command, args, options], child }] = h.state.spawned;
    assert.match(command, /powershell\.exe$/);
    assert.ok(!args.join(' ').includes('AraraCodeSetup'));
    assert.equal(options.env.ARARA_UPDATE_INSTALLER, file);
    assert.equal(options.env.PATH, '/bin');
    assert.equal(options.detached, true);
    assert.deepEqual(h.busy(), [false, true]);
    child.emit('exit', 0);
    assert.deepEqual(h.busy(), [false, true, false]);
  });
});
