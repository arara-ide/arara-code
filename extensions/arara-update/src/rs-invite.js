'use strict';

const { join } = require('node:path');
const { installedCompanion, prepareCompanion, installMacDmg } = require('./companion');
const { setLanguage, t } = require('./i18n');
const { offerManualMacInstall } = require('./mac-install-prompt');
const { ELECTRON, RS, productId } = require('./products');

const RS_INVITE_USAGE_KEY = 'arara.update.rsInvite.usageMs';
const RS_INVITE_DONE_KEY = 'arara.update.rsInvite.done';
const RS_INVITE_AFTER_MS = 60 * 60_000;
const RS_INVITE_TICK_MS = 60_000;

function defaultDeps() {
  return { installedCompanion, prepareCompanion, installMacDmg, readFileSync: require('node:fs').readFileSync, env: process.env, platform: process.platform, setInterval, clearInterval };
}

function registerRsInvite(context, vscode, deps = defaultDeps()) {
  if (vscode.env.remoteName || deps.env.ARARA_DISABLE_COMPANION_DOWNLOAD === '1') return;
  if (!['darwin', 'linux'].includes(deps.platform) || context.globalState.get(RS_INVITE_DONE_KEY)) return;
  try {
    if (productId(JSON.parse(deps.readFileSync(join(vscode.env.appRoot, 'product.json'), 'utf8'))) !== ELECTRON) return;
  } catch { return; }
  if (deps.installedCompanion(RS)) return;
  setLanguage(vscode.env.language);
  const controller = new AbortController();
  let disposed = false;
  let pending = false;
  let unavailable = false;
  const format = deps.platform === 'linux' ? 'deb' : undefined;
  const install = async file => {
    if (deps.platform !== 'darwin') {
      if (!await vscode.env.openExternal(vscode.Uri.file(file))) throw new Error('Could not open companion installer');
      return;
    }
    const run = options => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Installing Arara Code RS…') }, () => deps.installMacDmg(file, RS, options));
    try { await run(); } catch (error) { return offerManualMacInstall(vscode, error, file, RS, controller.signal, deps.execFile, () => run({ allowUnnotarized: true })); }
  };
  const invite = async () => {
    pending = true;
    try {
      const file = await deps.prepareCompanion(RS, { signal: controller.signal, format });
      if (disposed || context.globalState.get(RS_INVITE_DONE_KEY)) return;
      await context.globalState.update(RS_INVITE_DONE_KEY, true);
      const accept = t('Install Arara Code RS');
      const choice = await vscode.window.showInformationMessage(t('Arara Code RS is ready to install. Try the Rust edition next to your current Arara Code.'), accept, t('Not now'));
      if (!disposed && choice === accept) await install(file).catch(() => {
        if (!disposed) void vscode.window.showInformationMessage(t('Arara Code RS could not be installed. You can download it from the Arara downloads page.'));
      });
    } catch { unavailable = true; } finally { pending = false; }
  };
  const tick = () => {
    if (disposed || pending || unavailable || context.globalState.get(RS_INVITE_DONE_KEY)) return;
    const usage = (Number(context.globalState.get(RS_INVITE_USAGE_KEY)) || 0) + RS_INVITE_TICK_MS;
    void context.globalState.update(RS_INVITE_USAGE_KEY, usage);
    if (usage >= RS_INVITE_AFTER_MS) void invite();
  };
  const timer = deps.setInterval(tick, RS_INVITE_TICK_MS);
  timer?.unref?.();
  context.subscriptions.push({ dispose() { disposed = true; deps.clearInterval(timer); controller.abort(); } });
}

module.exports = { RS_INVITE_AFTER_MS, RS_INVITE_DONE_KEY, RS_INVITE_TICK_MS, RS_INVITE_USAGE_KEY, registerRsInvite };
