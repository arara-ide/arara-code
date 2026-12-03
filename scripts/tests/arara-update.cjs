const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ALL_EXTENSIONS, EXTENSIONS, isExtensionEnabled } = require('../extension-layout.cjs');
const { ALL_COMPONENTS, COMPONENTS } = require('../../extensions/arara-update/src/components');
const { builtInExtensionsEnabledWithAutoUpdates } = require('../../branding/product.overlay.json');

const root = path.resolve(__dirname, '../..');
const extension = path.join(root, 'extensions/arara-update');
assert.deepEqual(
  ALL_COMPONENTS.map(component => ({ name: component.name, id: component.id, enabled: component.enabled })),
  ALL_EXTENSIONS.map(name => ({ name, id: `arara.${name}`, enabled: isExtensionEnabled(name) })),
  'arara-update component flags must match extension-layout.cjs',
);
assert.deepEqual(COMPONENTS.map(component => component.name), EXTENSIONS, 'active update components must match active extensions');
for (const name of EXTENSIONS) assert.ok(builtInExtensionsEnabledWithAutoUpdates?.includes(`arara.${name}`), `stable must allow builtin updates for ${name}`);
const tests = fs.readdirSync(path.join(extension, 'test')).filter(name => name.endsWith('.test.js')).map(name => path.join(extension, 'test', name));
assert.ok(tests.length > 0, 'arara-update must have unit tests');
const unit = spawnSync(process.execPath, ['--test', ...tests], { encoding: 'utf8' });
assert.equal(unit.status, 0, unit.stdout + unit.stderr);

const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'package.json'), 'utf8'));
const keys = [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map(match => match[1]).sort();
for (const nls of ['package.nls.json', 'package.nls.pt.json', 'package.nls.pt-br.json', 'package.nls.es.json']) {
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(extension, nls), 'utf8'))).sort(), keys, nls);
}
assert.deepEqual(manifest.contributes.commands.map(command => command.command), ['arara.update.open']);
const [updateCommand] = manifest.contributes.commands;
const [paletteItem] = manifest.contributes.menus.commandPalette;
assert.equal(paletteItem.command, updateCommand.command);
const enabled = (condition, state) => condition.split(' && ').every(key => key.startsWith('!') ? !state[key.slice(1)] : state[key]);
for (const [available, busy, installed, expected] of [
  [false, false, false, false],
  [true, false, false, true],
  [true, true, false, false],
  [true, false, true, false],
  [true, true, true, false],
]) {
  const context = { 'arara.update.available': available, 'arara.update.busy': busy, 'arara.update.installed': installed };
  assert.equal(enabled(paletteItem.when, context), expected);
  assert.equal(enabled(updateCommand.enablement, context), expected);
}
const parameters = text => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
const catalogs = Object.fromEntries(['en', 'pt', 'es'].map(locale => [locale, JSON.parse(fs.readFileSync(path.join(extension, 'src/locales', `${locale}.json`), 'utf8'))]));
for (const [locale, catalog] of Object.entries(catalogs)) {
  assert.deepEqual(Object.keys(catalog).sort(), Object.keys(catalogs.en).sort(), `keys: ${locale}`);
  for (const [key, text] of Object.entries(catalog)) assert.deepEqual(parameters(text), parameters(key), `${locale}: ${key}`);
}
const source = fs.readdirSync(path.join(extension, 'src')).filter(name => name.endsWith('.js')).map(name => fs.readFileSync(path.join(extension, 'src', name), 'utf8')).join('\n');
for (const [, message] of source.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) assert.ok(Object.hasOwn(catalogs.en, message), `uncataloged message: ${message}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara update release '));
try {
  const build = fs.readFileSync(path.join(root, 'scripts/build.sh'), 'utf8');
  const embed = build.match(/^embed_arara_update\(\) \{\n[\s\S]*?^\}/m)?.[0];
  assert.ok(embed, 'release staging function must exist');
  assert.equal(build.match(/^  embed_arara_update$/gm)?.length, 3, 'every platform must embed arara-update');
  const work = path.join(dir, 'work');
  const dest = path.join(work, 'vscode/extensions/arara-update');
  const script = path.join(dir, 'embed.sh');
  fs.writeFileSync(script, `set -euo pipefail\n${embed}\nembed_arara_update\n`);
  const result = spawnSync('bash', [script], { env: { ...process.env, ROOT: root, WORK: work }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const file of ['package.json', 'package.nls.json', 'package.nls.pt-br.json', 'src/extension.js', 'src/register.js', 'src/locales/es.json']) {
    assert.equal(fs.readFileSync(path.join(dest, file), 'utf8'), fs.readFileSync(path.join(extension, file), 'utf8'), file);
  }
  assert.ok(!fs.existsSync(path.join(dest, 'test')), 'tests must not ship');
  const live = spawnSync(process.execPath, [path.join(__dirname, 'arara-update-live.cjs')], { env: { ...process.env, ARARA_UPDATE_EXTENSION: dest }, encoding: 'utf8' });
  assert.equal(live.status, 0, live.stdout + live.stderr);
  console.log(`PASS: arara-update unit tests (${tests.length} files), catalogs, release staging and live HTTP update flow.`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
