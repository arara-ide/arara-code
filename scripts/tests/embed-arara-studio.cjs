const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara studio release '));
const extension = path.join(dir, 'arara-studio');
const work = path.join(dir, 'work');
const dest = path.join(work, 'vscode/extensions/arara-studio');
const write = (file, text, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode ? { mode } : undefined);
};

try {
  const source = fs.readFileSync(path.join(root, 'scripts/build.sh'), 'utf8');
  const embed = source.match(/^embed_arara_studio\(\) \{\n[\s\S]*?^\}/m)?.[0];
  assert.ok(embed, 'release staging function must exist');
  const active = source.match(/^embed_active_extensions\(\) \{\n[\s\S]*?^\}/m)?.[0];
  assert.ok(active, 'active extension staging dispatcher must exist');
  assert.equal(source.match(/^  embed_active_extensions$/gm)?.length, 3, 'every platform must embed active extensions');
  const script = path.join(dir, 'embed.sh');
  write(script, `set -euo pipefail\n${embed}\nembed_arara_studio\n`);
  write(path.join(dir, 'bin/npm'), '#!/bin/bash\nexit 0\n', 0o755);
  fs.mkdirSync(path.join(extension, 'node_modules'), { recursive: true });
  write(path.join(extension, 'package.json'), JSON.stringify({ publisher: 'arara', name: 'arara-studio', main: './dist/extension.js', l10n: './dist/l10n', extensionDependencies: ['arara.arara-ai'] }));
  const assets = {
    'package.nls.json': '{"displayName":"Arara Studio"}',
    'package.nls.pt-br.json': '{"displayName":"Arara Studio"}',
    'package.nls.es.json': '{"displayName":"Arara Studio"}',
    'dist/extension.js': 'module.exports = {};',
    'dist/l10n/bundle.l10n.en.json': '{}',
    'dist/l10n/bundle.l10n.pt-br.json': '{}',
    'dist/l10n/bundle.l10n.es.json': '{}',
    'media/studio.css': 'body {}',
    'media/studio.js': 'window.studio = {};',
    'media/skills/site-builder/SKILL.md': '# Site Builder',
  };
  for (const [file, text] of Object.entries(assets)) write(path.join(extension, file), text);
  write(path.join(extension, 'dist/extension.js.map'), '{}');
  write(path.join(extension, 'src/extension.ts'), 'export {};');
  const env = {
    ...process.env,
    PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`,
    ROOT: root,
    ARARA_STUDIO_DIR: extension,
    WORK: work,
    ARARA_ENVIRONMENT: 'production',
  };
  const run = () => spawnSync('bash', [script], { env, encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const [file, text] of Object.entries(assets)) {
    assert.equal(fs.readFileSync(path.join(dest, file), 'utf8'), text, file);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dest, 'package.json'))).extensionDependencies, ['arara.arara-ai']);
  assert.ok(!fs.existsSync(path.join(dest, 'dist/extension.js.map')));
  assert.ok(!fs.existsSync(path.join(dest, 'src')));

  const dispatchScript = path.join(dir, 'dispatch.sh');
  const called = path.join(dir, 'called.log');
  write(dispatchScript, `set -euo pipefail\nembed_arara_ai() { echo arara-ai >> "${called}"; }\nembed_arara_bot() { echo arara-bot >> "${called}"; }\nembed_arara_orchestra() { echo arara-orchestra >> "${called}"; }\nembed_arara_studio() { echo arara-studio >> "${called}"; }\n${active}\nembed_active_extensions\n`);
  const dispatched = spawnSync('bash', [dispatchScript], { env, encoding: 'utf8' });
  assert.equal(dispatched.status, 0, dispatched.stderr);
  assert.deepEqual(fs.readFileSync(called, 'utf8').trim().split('\n'), ['arara-ai', 'arara-orchestra', 'arara-studio']);

  fs.unlinkSync(path.join(extension, 'media/studio.js'));
  assert.notEqual(run().status, 0, 'missing webview script must fail the release');
  console.log('PASS: release includes Arara Studio assets, embeds active extensions without Bot, and fails if a required asset is missing.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
