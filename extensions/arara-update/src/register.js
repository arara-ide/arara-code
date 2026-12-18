'use strict';

const { basename, dirname, join } = require('node:path');
const { promisify } = require('node:util');
const { installMacDmg, macMainPid } = require('./mac-install');
const { offerManualMacInstall } = require('./mac-install-prompt');
const { UpdateBusy } = require('./busy');
const { registerComponents } = require('./component-register');
const { UpdateChecker } = require('./checker');
const { UpdateDownloads, downloadedInstructions, hostArch, installAction, installInstructions, updateTarget } = require('./downloads');
const { setLanguage, t } = require('./i18n');
const { STORE_URI, StoreChecker, isStoreInstall } = require('./store');
const { newerVersion, productVersion } = require('./version');
const { installedCompanion, installedMacCompanionVersion } = require('./companion');

const UPDATE_OPEN_COMMAND = 'arara.update.open';
const UPDATE_CONTEXT_KEY = 'arara.update.available';
const UPDATE_BUSY_CONTEXT_KEY = 'arara.update.busy';
const { ELECTRON, RS, productId } = require('./products');
const debRegistry = id => `/var/lib/dpkg/info/${id}.list`;

function platformDeps() {
  const fs = require('node:fs');
  const fsp = require('node:fs/promises');
  const childProcess = require('node:child_process');
  const os = require('node:os');
  return {
    readFileSync: fs.readFileSync, existsSync: fs.existsSync, mkdir: fsp.mkdir, readdir: fsp.readdir, mkdtemp: fsp.mkdtemp, rmdir: fsp.rmdir,
    spawn: childProcess.spawn, execFile: promisify(childProcess.execFile), homedir: os.homedir,
    platform: process.platform, arch: process.arch, env: process.env, tmpdir: os.tmpdir,
    translated: () => { try { return childProcess.execFileSync('/usr/sbin/sysctl', ['-in', 'sysctl.proc_translated'], { encoding: 'utf8', timeout: 2000 }).trim() === '1'; } catch { return false; } },
    Checker: UpdateChecker, Downloads: UpdateDownloads, installMacDmg, macMainPid, registerComponents, installedCompanion, installedMacCompanionVersion,
  };
}

function registerUpdate(context, vscode, deps = platformDeps()) {
  setLanguage(vscode.env.language);
  const setContext = (key, value) => vscode.commands.executeCommand('setContext', key, value);
  void setContext(UPDATE_CONTEXT_KEY, false);
  void setContext(UPDATE_BUSY_CONTEXT_KEY, false);
  if (vscode.env.remoteName && context.extension?.extensionKind === vscode.ExtensionKind.Workspace) return undefined;
  const productFile = join(vscode.env.appRoot, 'product.json');
  let current;
  let product;
  try {
    const raw = deps.readFileSync(productFile, 'utf8');
    current = productVersion(raw);
    product = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!current) return undefined;
  const id = productId(product);
  if (id !== ELECTRON && deps.platform === 'win32') return undefined;
  const installedVersion = () => {
    try { return productVersion(deps.readFileSync(productFile, 'utf8')); } catch { return null; }
  };
  if (isStoreInstall(deps.platform, vscode.env.appRoot)) return registerStoreUpdate(context, vscode, deps, current, setContext);
  if (id === RS) {
    let seen;
    let installed = false;
    const check = () => {
      const disk = installedVersion();
      const next = newerVersion(disk, current) && disk === seen;
      seen = disk;
      if (next === installed) return;
      installed = next;
      void setContext('arara.update.installed', installed).then(() => {
        if (installed && seen === disk) return vscode.commands.executeCommand('arara.update.restart', { installedVersion: disk });
      }).catch(error => console.warn('[arara update] Restart notification failed', error));
    };
    void setContext('arara.update.installed', false);
    const timer = setInterval(check, 30000);
    timer.unref?.();
    context.subscriptions.push({ dispose: () => clearInterval(timer) });
    if (vscode.window.onDidChangeWindowState) context.subscriptions.push(vscode.window.onDidChangeWindowState(state => { if (state.focused) check(); }));
  }
  const target = updateTarget(deps.platform, hostArch(deps.platform, deps.arch, deps.platform === 'darwin' && deps.arch === 'x64' && !!deps.translated?.()), product, vscode.env.appRoot, deps.existsSync(debRegistry(id)));
  const downloads = new deps.Downloads(join(context.globalStorageUri.fsPath, 'ide-update-temp'), target);
  const background = deps.env.ARARA_VIBES_BACKGROUND === '1';
  const cleanDownloads = async () => {
    const app = background && deps.platform === 'darwin' && deps.installedCompanion('arara-code');
    const installed = app ? await deps.installedMacCompanionVersion(app).catch(() => current) : installedVersion() ?? current;
    await downloads.startup(newerVersion(installed, current) ? installed : current);
  };
  const abort = new AbortController();
  let ready = null;
  let installTerminal;
  let disposed = false;
  const publish = async update => {
    if (disposed) return;
    ready = update;
    await setContext(UPDATE_CONTEXT_KEY, true);
  };
  const withdraw = async () => {
    ready = null;
    await setContext(UPDATE_CONTEXT_KEY, false);
  };
  const checker = new deps.Checker({
    currentVersion: current,
    target,
    product: id,
    onUpdate: async found => {
      if (!newerVersion(found.latest, found.current)) throw new Error('Invalid update version');
      await publish(await downloads.prepare(found.latest, abort.signal));
      if (!disposed) vscode.window.setStatusBarMessage(t('$(check) Arara Code {0} is ready to update', found.latest), 8000);
    },
  });
  const busy = new UpdateBusy(value => void setContext(UPDATE_BUSY_CONTEXT_KEY, value));

  const openTerminal = (verified, command, run) => {
    const previous = installTerminal?.terminal;
    const terminal = vscode.window.createTerminal({ name: t('Arara Code {0} · Update', verified.version), cwd: dirname(verified.file), shellPath: '/bin/bash', shellArgs: ['--noprofile', '--norc'], waitOnExit: false });
    installTerminal = { terminal, run };
    if (previous && vscode.window.terminals.includes(previous)) previous.dispose();
    terminal.show();
    terminal.sendText(command, true);
  };

  const openInstaller = (action, run) => new Promise((resolve, reject) => {
    const child = deps.spawn(action.command, action.args, { detached: true, stdio: 'ignore', windowsHide: true, ...(action.env ? { env: { ...deps.env, ...action.env } } : {}) });
    child.once('error', reject);
    child.once('exit', () => busy.finish(run));
    child.once('spawn', () => { child.unref(); resolve(); });
  });

  const extractApp = async (verified, destination) => {
    await deps.mkdir(destination, { recursive: true });
    await deps.execFile('/usr/bin/ditto', ['-x', '-k', verified.file, destination]);
    const app = (await deps.readdir(destination)).find(entry => entry.endsWith('.app'));
    if (!app) throw new Error('App not found in archive');
    const appPath = join(destination, app);
    await deps.execFile('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', appPath]).catch(() => {});
    return appPath;
  };

  const install = async (run, waitInstaller) => {
    const installed = installedVersion() ?? current;
    if (ready && !newerVersion(ready.version, installed)) {
      await withdraw();
      await cleanDownloads().catch(error => console.warn('[arara update] Cache cleanup failed', error));
      void vscode.window.showInformationMessage(t('Arara Code {0} is already installed. Restart Arara Code to use it.', installed));
      return;
    }
    const fresh = await checker.latest(ready?.version ?? installed).catch(() => null);
    if (fresh && newerVersion(fresh.latest, ready?.version ?? installed)) {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Arara Code {0} was just released. Downloading the latest version…', fresh.latest) }, async () => {
        await publish(await downloads.prepare(fresh.latest, abort.signal));
      });
    }
    const verified = ready && await downloads.cached(ready.version);
    if (!verified) {
      const missing = ready;
      await withdraw();
      void vscode.window.showInformationMessage(t('The installer is no longer available. Preparing the update again…'));
      if (missing) await publish(await downloads.prepare(missing.version, abort.signal));
      return;
    }
    const action = installAction(verified.file, deps.platform, verified.version, deps.homedir());
    if (deps.platform === 'win32' && product.target === 'user') {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(verified.file));
      waitInstaller();
      void vscode.window.showInformationMessage(t('The standard Windows installer is ready. Close Arara Code and uninstall the old UserSetup installation in Windows Settings, keeping your user data. Then run the downloaded installer to avoid duplicate installations.'));
      return;
    }
    if (action.kind === 'install-mac') {
      const proceed = t('Continue');
      const selected = await vscode.window.showInformationMessage(installInstructions(basename(verified.file)), { modal: true }, proceed);
      if (selected !== proceed) return;
      const waitPid = await deps.macMainPid(vscode.env.appRoot);
      try {
        await deps.installMacDmg(verified.file, id, { appRoot: vscode.env.appRoot, waitPid });
      } catch (error) {
        return offerManualMacInstall(vscode, error, verified.file, id, abort.signal, deps.execFile);
      }
      await vscode.commands.executeCommand('workbench.action.quit');
      return;
    }
    if (action.kind === 'extract-reveal') {
      const appPath = await extractApp(verified, action.destination);
      const proceed = t('Continue');
      const selected = await vscode.window.showInformationMessage(
        downloadedInstructions(basename(appPath), verified.version),
        { modal: true },
        proceed,
      );
      if (selected !== proceed) return;
      await deps.execFile('/usr/bin/open', ['-R', appPath]);
      await vscode.commands.executeCommand('workbench.action.quit');
      return;
    }
    if (action.kind === 'terminal') {
      openTerminal(verified, action.text, run);
      waitInstaller();
      return;
    }
    if (action.kind === 'open') {
      await openInstaller(action, run);
      waitInstaller();
      return;
    }
    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(verified.file));
    waitInstaller();
    void vscode.window.showInformationMessage(downloadedInstructions(basename(verified.file), verified.version));
  };

  context.subscriptions.push(
    checker,
    { dispose: () => { disposed = true; abort.abort(); busy.dispose(); } },
    vscode.window.onDidCloseTerminal(terminal => {
      if (terminal !== installTerminal?.terminal) return;
      busy.finish(installTerminal.run);
      installTerminal = undefined;
    }),
    vscode.commands.registerCommand(UPDATE_OPEN_COMMAND, async () => {
      const run = busy.start();
      if (run === undefined) return;
      let installing = false;
      try {
        await install(run, () => { installing = true; busy.wait(run); });
      } catch (error) {
        console.error('[arara update] Installation failed', error);
        void vscode.window.showErrorMessage(t('Could not open the update installer. Try clicking Update again.'));
      } finally {
        if (!installing) busy.finish(run);
      }
    }),
  );
  void cleanDownloads().catch(error => console.warn('[arara update] Cache cleanup failed', error)).finally(() => {
    if (!disposed && !background) checker.start();
  });
  void deps.registerComponents?.(context, vscode, { busy, target, ideVersion: current, ideUpdateReady: () => !!ready });
  return checker;
}

function registerStoreUpdate(context, vscode, deps, current, setContext) {
  let ready = null;
  const checker = new (deps.StoreChecker ?? StoreChecker)({
    currentVersion: current,
    onUpdate: async found => {
      ready = found.latest;
      await setContext(UPDATE_CONTEXT_KEY, true);
      vscode.window.setStatusBarMessage(t('$(check) Arara Code {0} is available in the Microsoft Store', found.latest), 8000);
    },
  });
  context.subscriptions.push(checker, vscode.commands.registerCommand(UPDATE_OPEN_COMMAND, async () => {
    const opened = await vscode.env.openExternal(vscode.Uri.parse(STORE_URI));
    if (!opened) { void vscode.window.showErrorMessage(t('Could not open the Microsoft Store. Open it and update Arara Code in Library.')); return; }
    void vscode.window.showInformationMessage(t('Arara Code {0} opens in the Microsoft Store. Choose Update, then reopen Arara Code.', ready ?? current));
  }));
  checker.start();
  void deps.registerComponents?.(context, vscode, { busy: new UpdateBusy(value => void setContext(UPDATE_BUSY_CONTEXT_KEY, value)), ideVersion: current, ideUpdateReady: () => !!ready });
  return checker;
}

module.exports = { UPDATE_BUSY_CONTEXT_KEY, UPDATE_CONTEXT_KEY, UPDATE_OPEN_COMMAND, registerUpdate };
