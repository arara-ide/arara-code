const fs = require('node:fs');
const path = require('node:path');
const { prepare, verifyLoader, sourceRoot } = require('./startup-performance.cjs');

async function main() {
  const fixture = prepare();
  const product = require(path.join(sourceRoot, 'product.json'));
  const executable = process.env.ARARA_ELECTRON_PATH || path.join(sourceRoot, '.build/electron', process.platform === 'darwin'
    ? `${product.nameLong}.app/Contents/MacOS/${product.nameShort}` : process.platform === 'win32' ? `${product.nameShort}.exe` : product.applicationName);
  try {
    await verifyLoader(fixture, executable, true);
    if (process.argv.includes('--workbench')) {
      const { _electron: electron } = require(process.env.PLAYWRIGHT_PATH || '../../../arara-browser/node_modules/playwright');
      const profile = path.join(fixture.directory, 'profile');
      fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
      fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
        'update.mode': 'none', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false,
        'telemetry.telemetryLevel': 'off', 'workbench.startupEditor': 'none',
      }));
      const env = { ...process.env, VSCODE_DEV: '1' };
      delete env.ELECTRON_RUN_AS_NODE;
      delete env.NODE_OPTIONS;
      const app = await electron.launch({ executablePath: executable, cwd: sourceRoot, env,
        args: ['.', '--no-sandbox', '--skip-welcome', '--skip-release-notes', '--disable-extensions', '--disable-workspace-trust',
          `--user-data-dir=${profile}`, `--extensions-dir=${path.join(fixture.directory, 'extensions')}`,
          `--builtin-extensions-dir=${path.join(fixture.directory, 'builtins')}`],
      });
      try {
        const page = await app.firstWindow();
        await page.locator('.monaco-workbench .part.editor').waitFor({ state: 'attached', timeout: 35000 });
        console.log('PASS: compiled workbench opens with the patched main-process bootstrap and an isolated profile');
      } finally { await app.close(); }
    }
  } finally {
    fs.rmSync(fixture.directory, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
