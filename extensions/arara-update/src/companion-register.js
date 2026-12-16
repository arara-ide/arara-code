'use strict';

const { installedCompanion, installedMacCompanionVersion, prepareCompanion, installMacDmg, pruneInstalledMacCompanion } = require('./companion');
const { setLanguage, t } = require('./i18n');
const { storeUri } = require('./store');
const { offerManualMacInstall } = require('./mac-install-prompt');

function registerCompanion(context, vscode, deps = { installedCompanion, installedMacCompanionVersion, prepareCompanion, installMacDmg, pruneInstalledMacCompanion, env: process.env, platform: process.platform }) {
  if (vscode.env.remoteName || deps.env.ARARA_DISABLE_COMPANION_DOWNLOAD === '1') return;
  const product = 'arara-vibes';
  const clean = app => deps.installedMacCompanionVersion(app).then(version => deps.pruneInstalledMacCompanion(product, version)).catch(error => console.warn('[arara update] Companion cache cleanup failed:', error));
  const installed = deps.installedCompanion(product);
  if (installed) {
    if (deps.platform === 'darwin') void clean(installed);
    return;
  }
  setLanguage(vscode.env.language);
  const controller = new AbortController();
  let disposed = false;
  const timer = setTimeout(() => {
    void (deps.platform === 'win32' ? Promise.resolve(undefined) : deps.prepareCompanion('arara-vibes', { signal: controller.signal })).then(async file => {
      if (disposed) return;
      const install = t('Install Arara Vibes');
      const choice = await vscode.window.showInformationMessage(t(deps.platform === 'win32' ? 'Try Arara Vibes from the Microsoft Store. Use your Arara chat in a floating window.' : 'Arara Vibes is ready to install. Use your Arara chat in a floating window.'), install);
      if (!disposed && choice === install) {
        if (deps.platform === 'win32') { if (!await vscode.env.openExternal(vscode.Uri.parse(storeUri('arara-vibes')))) throw new Error('Could not open the Microsoft Store'); }
        else if (deps.platform === 'darwin') {
          try {
            const app = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Installing Arara Vibes…') }, () => deps.installMacDmg(file, product));
            if (app) await clean(app);
          } catch (error) {
            return offerManualMacInstall(vscode, error, file, product, controller.signal, deps.execFile, async () => {
              const app = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Installing Arara Vibes…') }, () => deps.installMacDmg(file, product, { allowUnnotarized: true }));
              if (app) await clean(app);
            });
          }
        }
        else if (!await vscode.env.openExternal(vscode.Uri.file(file))) throw new Error('Could not open companion installer');
      }
    }).catch(() => {
      if (!disposed && !controller.signal.aborted) void vscode.window.showInformationMessage(t(deps.platform === 'win32' ? 'Could not open Microsoft Store. Open its Library to install Arara Vibes.' : 'Arara Vibes could not be prepared. You can download it from the Arara downloads page.'));
    });
  }, 20 * 60_000);
  context.subscriptions.push({ dispose() { disposed = true; clearTimeout(timer); controller.abort(); } });
}

module.exports = { registerCompanion };
