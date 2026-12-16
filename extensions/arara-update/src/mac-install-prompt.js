'use strict';

const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { MAC_GATEKEEPER_REJECTED } = require('./mac-install');
const { t } = require('./i18n');

async function offerManualMacInstall(vscode, error, file, product, signal, execute = promisify(execFile), install) {
  if (error.code !== MAC_GATEKEEPER_REJECTED) throw error;
  if (signal.aborted) return;
  const open = t('Open installer in Finder');
  if (product !== 'arara-code' && install) {
    const anyway = t('Install anyway');
    const selected = await vscode.window.showInformationMessage(product === 'arara-code-rs' ? t('macOS could not verify Arara Code RS automatically. Install it anyway? If macOS blocks the first launch, allow it in System Settings > Privacy & Security.') : t('macOS could not verify Arara Vibes automatically. Install it anyway? If macOS blocks the first launch, allow it in System Settings > Privacy & Security.'), { modal: true }, anyway, open);
    if (signal.aborted) return;
    if (selected === anyway) return install();
    if (selected === open) await execute('/usr/bin/open', [file]);
    return;
  }
  const message = product === 'arara-vibes'
    ? t('macOS blocked automatic installation of Arara Vibes. Open the installer in Finder, drag Arara Vibes to Applications, then open it from there.')
    : t('macOS blocked automatic installation. Open the installer in Finder, close Arara Code, drag the new app to Applications and choose Replace. When reopening, follow any approval requested by macOS in System Settings > Privacy & Security.');
  const selected = await vscode.window.showInformationMessage(message, { modal: true }, open);
  if (!signal.aborted && selected === open) await execute('/usr/bin/open', [file]);
}

module.exports = { offerManualMacInstall };
