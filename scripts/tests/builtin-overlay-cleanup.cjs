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
const patch = path.join(repo, 'patches/code/0060-keep-newer-builtin-overlay.patch');
const extensionId = 'arara.arara-ai';

function compareVersions(left, right) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

async function loadCleanup(directory, patched) {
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
  const start = text.indexOf('private async removeStaleAutoUpdateBuiltinExtensions()');
  const end = text.indexOf('\n\tprivate async deleteExtensionsMarkedForRemoval()', start);
  assert.ok(start > 0 && end > start);
  const method = stripTypeScriptTypes(text.slice(start, end).replace('private async', 'async function'));
  return vm.runInNewContext('(' + method + ')', {
    areSameExtensions: (a, b) => a.id.toLowerCase() === b.id.toLowerCase(),
    semver: { lt: (a, b) => compareVersions(a, b) < 0 },
  });
}

function extension(version) {
  return { identifier: { id: extensionId }, manifest: { version }, location: `file:///extensions/${extensionId}-${version}` };
}

async function run(cleanup, userExtensions, profileVersion) {
  let profile = [{ identifier: { id: extensionId }, version: profileVersion, location: `file:///extensions/${extensionId}-${profileVersion}` }];
  const deleted = [];
  await cleanup.call({
    environmentService: {},
    productService: { builtInExtensionsEnabledWithAutoUpdates: [extensionId] },
    extensionsScannerService: {
      scanSystemExtensions: async () => [extension('0.4.187')],
      scanAllUserExtensions: async () => userExtensions,
    },
    userDataProfilesService: { defaultProfile: { extensionsResource: 'file:///profile/extensions.json' } },
    uriIdentityService: { extUri: { isEqual: (a, b) => String(a) === String(b) } },
    extensionsProfileScannerService: {
      scanProfileExtensions: async () => profile,
      removeExtensionsFromProfile: async identifiers => {
        profile = profile.filter(entry => !identifiers.some(identifier => identifier.id === entry.identifier.id));
      },
    },
    logService: { info() {} },
    deleteExtension: async e => { deleted.push(e.manifest.version); },
  });
  return { profile: profile.map(entry => entry.version), deleted };
}

async function verify(directory, patched) {
  const cleanup = await loadCleanup(directory, patched);
  const stale = ['0.4.182', '0.4.185'].map(extension);
  const newer = extension('0.4.188');

  const mixed = await run(cleanup, [...stale, newer], '0.4.188');
  assert.deepEqual(mixed.deleted, ['0.4.182', '0.4.185']);
  if (patched) assert.deepEqual(mixed.profile, ['0.4.188']);
  else assert.deepEqual(mixed.profile, []);

  if (!patched) return;
  const onlyStale = await run(cleanup, stale, '0.4.185');
  assert.deepEqual(onlyStale.deleted, ['0.4.182', '0.4.185']);
  assert.deepEqual(onlyStale.profile, []);

  const onlyNewer = await run(cleanup, [newer], '0.4.188');
  assert.deepEqual(onlyNewer.deleted, []);
  assert.deepEqual(onlyNewer.profile, ['0.4.188']);
}

(async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'arara-builtin-overlay-'));
  try {
    await verify(path.join(directory, 'before'), false);
    await verify(path.join(directory, 'after'), true);
    console.log('PASS: stale built-in overlays are removed while a newer overlay stays in the profile.');
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
