const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { stripTypeScriptTypes } = require('node:module');
const root = path.resolve(__dirname, '../..');
const sourceRoot = path.join(root, '.work/vscodium/vscode');

function prepare(patched = true) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'arara startup loader '));
  const original = require('./fixtures/esm-loader-upstream.json').source;
  fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'src/bootstrap-esm.ts'), original);
  if (patched) execFileSync('git', ['apply', path.join(root, 'patches/code/0059-sync-esm-loader.patch')], { cwd: directory });
  const source = fs.readFileSync(path.join(directory, 'src/bootstrap-esm.ts'), 'utf8');
  const body = source.slice(source.indexOf('function enableASARSupport()'), source.indexOf('\n//#region NLS helpers'));
  const loader = stripTypeScriptTypes("import * as fs from 'node:fs';\nimport {createRequire,isBuiltin,registerHooks,register} from 'node:module';\nimport {dirname,join} from 'node:path';\nimport {fileURLToPath,pathToFileURL} from 'node:url';\n" + body);
  if (patched) execFileSync('git', ['apply', '--reverse', path.join(root, 'patches/code/0059-sync-esm-loader.patch')], { cwd: directory });
  assert.equal(fs.readFileSync(path.join(directory, 'src/bootstrap-esm.ts'), 'utf8'), original);
  return { directory, loader, original };
}

async function verifyLoader(fixture, executable = process.execPath, electron = false) {
  const app = path.join(fixture.directory, 'app');
  fs.mkdirSync(path.join(app, 'out'), { recursive: true });
  fs.writeFileSync(path.join(app, 'out/loader.mjs'), fixture.loader);
  const write = (relative, content) => {
    const file = path.join(app, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  };
  const packages = {
    dual: { name: 'dual', exports: { import: './import.mjs', require: './require.cjs' } },
    legacy: { name: 'legacy', main: './index.cjs' },
    '@scope/dep': { name: '@scope/dep', exports: { '.': './index.mjs', './sub': './sub.mjs' } },
  };
  for (const [name, manifest] of Object.entries(packages)) write('node_modules.asar/' + name + '/package.json', manifest);
  write('node_modules.asar/dual/import.mjs', 'export default "import";');
  write('node_modules.asar/dual/require.cjs', 'module.exports="require";');
  write('node_modules.asar/legacy/index.cjs', 'module.exports="legacy";');
  write('node_modules.asar/@scope/dep/index.mjs', 'export default "scoped";');
  write('node_modules.asar/@scope/dep/sub.mjs', 'export default "subpath";');
  write('extensions/local/node_modules/dual/package.json', { name: 'dual', type: 'module', exports: './index.mjs' });
  write('extensions/local/node_modules/dual/index.mjs', 'export default "closer";');
  write('extensions/local/probe.mjs', 'export {default} from "dual";');
  const outer = path.join(fixture.directory, 'node_modules/foreign');
  fs.mkdirSync(outer, { recursive: true });
  fs.writeFileSync(path.join(outer, 'package.json'), JSON.stringify({ name: 'foreign', main: './index.cjs' }));
  fs.writeFileSync(path.join(outer, 'index.cjs'), 'throw Error("foreign dependency loaded");');
  if (electron) {
    const asar = require(require.resolve('asar', { paths: [sourceRoot] }));
    fs.renameSync(path.join(app, 'node_modules.asar'), path.join(app, 'archive-input'));
    await asar.createPackage(path.join(app, 'archive-input'), path.join(app, 'node_modules.asar'));
  }
  write('out/probe.mjs', `import './loader.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
assert.equal(process.report.getReport().workers.length,0,'loader must not start a worker thread');
assert.equal((await import('dual')).default,'import');
assert.equal((await import('legacy')).default,'legacy');
assert.equal((await import('@scope/dep')).default,'scoped');
assert.equal((await import('@scope/dep/sub')).default,'subpath');
assert.equal((await import('../extensions/local/probe.mjs')).default,'closer');
assert.equal(createRequire(new URL('../extensions/local/probe.mjs',import.meta.url))('dual').default,'closer');
await assert.rejects(import('foreign'), /Cannot find package/);
await assert.rejects(import('missing'), /Cannot find package/);
assert.equal(createRequire(import.meta.url)('node:fs').readFileSync instanceof Function,true);
${electron ? "assert.equal((await import('fs')).default,createRequire(import.meta.url)('original-fs'));\nassert.notEqual(createRequire(import.meta.url)('fs'),createRequire(import.meta.url)('original-fs'));" : ''}
console.log('PASS: real ESM imports, conditional exports, scoped subpath, legacy package, closer dependency, missing/foreign dependency rejection${electron ? ', real ASAR and original-fs' : ''}');`);
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.VSCODE_DEV;
  delete env.NODE_OPTIONS;
  delete env.VSCODE_ASAR_TRACE;
  const output = execFileSync(executable, [path.join(app, 'out/probe.mjs')], { env, encoding: 'utf8', stdio: 'pipe', timeout: 20000 });
  process.stdout.write(output);
}

if (require.main === module) {
  const fixture = prepare();
  Promise.resolve().then(async () => {
    const baseline = prepare(false);
    try {
      await assert.rejects(verifyLoader(baseline), error => String(error.stderr).includes('loader must not start a worker thread'));
      console.log('PASS: original loader fails the no-worker regression');
    } finally { fs.rmSync(baseline.directory, { recursive: true, force: true }); }
    await verifyLoader(fixture);
  }).finally(() => fs.rmSync(fixture.directory, { recursive: true, force: true })).catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { prepare, verifyLoader, sourceRoot };
