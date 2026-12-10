const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const iconTheme = require('../extensions.lock.json').find(extension => extension.name === 'vscode-icons-team.vscode-icons');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

function configureMacIconTheme(productPath) {
  const product = readJson(productPath);
  product.builtInExtensionsEnabledWithAutoUpdates = [...new Set([...product.builtInExtensionsEnabledWithAutoUpdates, iconTheme.name])];
  writeJson(productPath, product);
}

function stageMacIconTheme(app, cache, { name, version, sha256 } = iconTheme) {
  const resources = path.join(app, 'Contents', 'Resources', 'app');
  const extension = path.join(resources, 'extensions', name);
  const packagePath = path.join(extension, 'package.json');
  const manifest = readJson(packagePath);
  if (`${manifest.publisher}.${manifest.name}` !== name || manifest.version !== version) {
    throw new Error(`Unexpected bundled extension: ${name}@${version}`);
  }

  const archive = fs.readFileSync(path.join(cache, `${name}-${version}.vsix`));
  if (createHash('sha256').update(archive).digest('hex') !== sha256) {
    throw new Error(`Invalid checksum for ${name}@${version}`);
  }

  const bootstrap = 'vscode-icons-bootstrap.cjs';
  fs.copyFileSync(path.join(__dirname, bootstrap), path.join(extension, bootstrap));
  fs.writeFileSync(path.join(extension, 'upstream.vsix'), archive);
  delete manifest.browser;
  manifest.main = `./${bootstrap}`;
  manifest.version = `${version}-arara-bundled`;
  writeJson(packagePath, manifest);
}

if (require.main === module) {
  const [action, target] = process.argv.slice(2);
  if (action === 'configure') configureMacIconTheme(target);
  else if (action === 'stage') stageMacIconTheme(target, path.join(__dirname, '..', '.work', 'extensions'));
  else throw new Error('Expected configure or stage');
}

module.exports = { configureMacIconTheme, stageMacIconTheme };
