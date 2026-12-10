const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { configureMacIconTheme, stageMacIconTheme } = require('../stage-macos-icon-theme.cjs');
const { installIconTheme } = require('../vscode-icons-bootstrap.cjs');

test('the signed package keeps the theme and replaces the runnable entrypoints', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-icon-theme-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'Arara Code.app');
  const resources = path.join(app, 'Contents', 'Resources', 'app');
  const name = 'vscode-icons-team.vscode-icons';
  const extension = path.join(resources, 'extensions', name);
  const archive = path.join(root, `${name}-13.0.0.vsix`);
  const packagePath = path.join(extension, 'package.json');
  const productPath = path.join(resources, 'product.json');
  const iconThemes = [{ id: 'vscode-icons', path: 'theme.json', _watch: true }];
  const manifest = { publisher: 'vscode-icons-team', name: 'vscode-icons', version: '13.0.0', main: 'upstream.js', browser: 'browser.js', contributes: { iconThemes } };
  fs.mkdirSync(extension, { recursive: true });
  fs.writeFileSync(packagePath, JSON.stringify(manifest));
  fs.writeFileSync(productPath, JSON.stringify({ builtInExtensionsEnabledWithAutoUpdates: ['arara.arara-ai'] }));
  fs.writeFileSync(path.join(extension, 'theme.json'), 'original theme');
  const lock = { name, version: manifest.version, sha256: createHash('sha256').update('upstream archive').digest('hex') };
  fs.writeFileSync(archive, 'different archive');
  assert.throws(() => stageMacIconTheme(app, root, lock), /checksum/);
  assert.deepEqual(JSON.parse(fs.readFileSync(packagePath, 'utf8')), manifest);

  fs.writeFileSync(archive, 'upstream archive');
  configureMacIconTheme(productPath);
  configureMacIconTheme(productPath);
  stageMacIconTheme(app, root, lock);
  const staged = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  assert.equal(staged.version, '13.0.0-arara-bundled');
  assert.equal(staged.browser, undefined);
  assert.equal(typeof require(path.join(extension, staged.main)).activate, 'function');
  assert.deepEqual(staged.contributes.iconThemes, iconThemes);
  assert.equal(fs.readFileSync(path.join(extension, 'theme.json'), 'utf8'), 'original theme');
  assert.equal(fs.readFileSync(path.join(extension, 'upstream.vsix'), 'utf8'), 'upstream archive');
  assert.deepEqual(JSON.parse(fs.readFileSync(productPath, 'utf8')).builtInExtensionsEnabledWithAutoUpdates, ['arara.arara-ai', name]);
});

test('activation uses the bundled archive without requiring the marketplace', async () => {
  const context = { extensionUri: '/bundle' };
  const calls = [];
  const vscode = {
    Uri: { joinPath: path.posix.join },
    commands: { executeCommand: async (...args) => {
      calls.push(args);
      if (calls.length === 1) throw new Error('unavailable');
    } },
  };
  await assert.rejects(installIconTheme(context, vscode), /unavailable/);
  await installIconTheme(context, vscode);
  assert.deepEqual(calls, Array(2).fill(['workbench.extensions.installExtension', '/bundle/upstream.vsix']));
});
