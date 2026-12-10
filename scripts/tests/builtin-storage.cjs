const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { execFileSync } = require('node:child_process');
const { stripTypeScriptTypes } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const source = process.env.ARARA_CORE_PATH || path.join(repo, '.work/vscodium/vscode');
const service = 'src/vs/platform/extensionManagement/node/extensionManagementService.ts';
const patch = path.join(repo, 'patches/code/0052-preserve-builtin-extension-storage.patch');

async function verify(directory, patched) {
  const file = path.join(directory, service);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.copyFile(path.join(source, service), file);
  if (patched) {
    try { execFileSync('git', ['apply', '--reverse', '--check', patch], { cwd: directory, stdio: 'ignore' }); }
    catch { execFileSync('git', ['apply', patch], { cwd: directory }); }
  } else {
    try { execFileSync('git', ['apply', '--reverse', patch], { cwd: directory, stdio: 'ignore' }); }
    catch {}
  }
  const text = await fs.readFile(file, 'utf8');
  const start = text.indexOf('private async deleteExtensionsMarkedForRemoval()');
  const end = text.indexOf('\n\tprivate async removeTemporarilyDeletedFolders()', start);
  assert.ok(start > 0 && end > start);
  const method = stripTypeScriptTypes(text.slice(start, end).replace('private async', 'async function'));
  const cleanup = vm.runInNewContext('(' + method + ')', {
    ExtensionKey: { create: extension => extension.identifier.id },
    groupByExtension: extensions => extensions.map(extension => [extension]),
    Promises: { settled: values => Promise.all(values) },
  });
  const overlay = { identifier: { id: 'test.builtin' }, installedTimestamp: 1 };
  const uninstalled = { identifier: { id: 'test.uninstalled' }, installedTimestamp: 1 };
  const storage = extension => path.join(directory, extension.identifier.id);
  for (const extension of [overlay, uninstalled]) await fs.writeFile(storage(extension), 'existing data');
  const removed = [];
  await cleanup.call({
    withRemovedExtensions: async () => ({ 'test.builtin': true, 'test.uninstalled': true }),
    logService: { debug() {}, error(error) { throw error; } },
    scanAllUserExtensions: async () => [overlay, uninstalled],
    extensionsScannerService: { scanSystemExtensions: async () => [{ identifier: { id: 'TEST.Builtin' } }] },
    beforeRemovingExtension: extension => fs.unlink(storage(extension)),
    deleteExtension: async extension => { removed.push(extension.identifier.id); },
  });
  assert.deepEqual(removed, [overlay.identifier.id, uninstalled.identifier.id]);
  await assert.rejects(fs.access(storage(uninstalled)), { code: 'ENOENT' });
  if (patched) assert.equal(await fs.readFile(storage(overlay), 'utf8'), 'existing data');
  else await assert.rejects(fs.access(storage(overlay)), { code: 'ENOENT' });
}

(async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'arara-builtin-storage-'));
  try {
    await verify(path.join(directory, 'before'), false);
    await verify(path.join(directory, 'after'), true);
    console.log('PASS: obsolete overlays are removed and storage survives only when the built-in extension remains.');
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
