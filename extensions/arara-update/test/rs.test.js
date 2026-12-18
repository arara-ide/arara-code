'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RELEASES_URL, UpdateChecker } = require('../src/checker');
const { installerName, updateTarget, UpdateDownloads } = require('../src/downloads');
const { companionAsset, installedCompanion, latestCompanion } = require('../src/companion');
const { macDestination } = require('../src/mac-install');
const { productId, RS_REPOSITORY } = require('../src/products');
const { catalogs } = require('../src/i18n');
const { RS_INVITE_AFTER_MS, RS_INVITE_DONE_KEY, RS_INVITE_TICK_MS, RS_INVITE_USAGE_KEY, registerRsInvite } = require('../src/rs-invite');

const rs = { applicationName: 'arara-code-rs' };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('the product comes from applicationName', () => {
  assert.equal(productId(rs), 'arara-code-rs');
  assert.equal(productId({ applicationName: 'arara-code' }), 'arara-code');
  assert.equal(productId(undefined), 'arara-code');
  assert.equal(RS_REPOSITORY, 'arara-ide/arara-code-rs');
});

test('RS targets use the RS asset names', () => {
  assert.equal(installerName('1.2.3', updateTarget('darwin', 'arm64', rs, '/Applications/Arara Code RS.app/Contents/Resources', false)), 'AraraCodeRS-darwin-arm64-1.2.3.dmg');
  assert.equal(installerName('1.2.3', updateTarget('darwin', 'x64', rs, '/x', false)), 'AraraCodeRS-darwin-x64-1.2.3.dmg');
  assert.equal(installerName('1.2.3', updateTarget('linux', 'x64', rs, '/usr/share/arara-code-rs/resources', true)), 'arara-code-rs_1.2.3_amd64.deb');
  assert.equal(installerName('1.2.3', updateTarget('linux', 'x64', rs, '/opt/rs', false)), 'AraraCodeRS-linux-x64-1.2.3.tar.gz');
  assert.throws(() => installerName('1.2.3', updateTarget('linux', 'arm64', rs, '/opt/rs', false)));
  assert.throws(() => installerName('1.2.3', updateTarget('win32', 'x64', rs, 'C:\\rs', false)));
});

test('Electron targets and URLs stay unchanged', () => {
  const electron = { applicationName: 'arara-code' };
  assert.deepEqual(updateTarget('darwin', 'arm64', electron, '/x', false), { platform: 'darwin', arch: 'arm64', format: 'dmg' });
  assert.equal(installerName('1.2.3', updateTarget('linux', 'x64', electron, '/usr/share/arara-code/resources', true)), 'arara-code_1.2.3_amd64.deb');
  assert.equal(RELEASES_URL, 'https://api.github.com/repos/arara-ide/arara-code/releases?per_page=100');
  assert.equal(macDestination('arara-code'), '/Applications/Arara Code.app');
  assert.equal(macDestination('arara-code-rs'), '/Applications/Arara Code RS.app');
});

test('the RS checker and downloads use the RS repository', async () => {
  const urls = [];
  const fetchImpl = async url => { urls.push(url); return { ok: true, json: async () => [{ tag_name: '1.2.3', assets: [{ name: 'AraraCodeRS-darwin-arm64-1.2.3.dmg', state: 'uploaded', size: 1 }, { name: 'SHA256SUMS', state: 'uploaded', size: 1 }] }], text: async () => '' }; };
  const target = updateTarget('darwin', 'arm64', rs, '/x', false);
  const found = await new UpdateChecker({ currentVersion: '1.0.0', target, product: 'arara-code-rs', fetchImpl }).latest();
  assert.equal(found.latest, '1.2.3');
  await assert.rejects(new UpdateDownloads('/tmp/arara-rs-none', target, fetchImpl).prepare('1.2.3'));
  assert.deepEqual(urls, ['https://api.github.com/repos/arara-ide/arara-code-rs/releases?per_page=100', 'https://github.com/arara-ide/arara-code-rs/releases/download/1.2.3/SHA256SUMS']);
});

test('RS companion assets, installed app and releases', async () => {
  const assets = ['AraraCode-darwin-arm64-1.0.0.dmg', 'AraraCodeRS-darwin-arm64-1.0.0.dmg', 'arara-code_1.0.0_amd64.deb', 'arara-code-rs_1.0.0_amd64.deb'].map(name => ({ name }));
  assert.equal(companionAsset(assets, 'arara-code-rs', 'darwin', 'arm64').name, 'AraraCodeRS-darwin-arm64-1.0.0.dmg');
  assert.equal(companionAsset(assets, 'arara-code-rs', 'linux', 'x64').name, 'arara-code-rs_1.0.0_amd64.deb');
  assert.equal(companionAsset(assets, 'arara-code', 'darwin', 'arm64').name, 'AraraCode-darwin-arm64-1.0.0.dmg');
  assert.equal(companionAsset(assets, 'arara-code-rs', 'win32', 'x64'), undefined);
  assert.equal(installedCompanion('arara-code-rs', 'darwin', '/home/u', {}, path => path === '/Applications/Arara Code RS.app'), '/Applications/Arara Code RS.app');
  assert.equal(installedCompanion('arara-code-rs', 'linux', '/home/u', {}, path => path === '/usr/bin/arara-code-rs'), '/usr/bin/arara-code-rs');
  assert.equal(installedCompanion('arara-code-rs', 'win32', '/home/u', {}, () => true), undefined);
  let url;
  const tag = await latestCompanion('arara-code-rs', { platform: 'linux', arch: 'x64', fetch: async value => { url = value; return { ok: true, json: async () => [{ tag_name: '1.0.0', assets: [...assets, { name: 'SHA256SUMS' }] }] }; } });
  assert.equal(tag, '1.0.0');
  assert.equal(url, 'https://api.github.com/repos/arara-ide/arara-code-rs/releases?per_page=30');
});

function harness(options = {}) {
  const store = new Map(Object.entries(options.state ?? {}));
  const state = { messages: [], prepared: [], installs: [], external: [], timers: [] };
  const context = { subscriptions: [], globalState: { get: key => store.get(key), update: async (key, value) => { store.set(key, value); } } };
  const vscode = { env: { language: 'en', appRoot: '/app', openExternal: async uri => { state.external.push(uri); return true; } }, ProgressLocation: { Notification: 15 }, Uri: { file: file => file }, window: { showInformationMessage: async (text, ...items) => { state.messages.push(text); return options.choice === 'install' ? items[0] : options.choice === 'later' ? items[1] : undefined; }, withProgress: (_o, work) => work() } };
  const deps = {
    env: {}, platform: options.platform ?? 'darwin',
    readFileSync: () => JSON.stringify({ applicationName: options.app ?? 'arara-code' }),
    installedCompanion: () => options.installed,
    prepareCompanion: async (...args) => { state.prepared.push(args[0]); if (options.noRelease) throw new Error('Compatible stable release unavailable'); return '/cache/rs.dmg'; },
    installMacDmg: async (...args) => { state.installs.push(args); return '/Applications/Arara Code RS.app'; },
    setInterval: fn => { state.timers.push(fn); return {}; }, clearInterval: () => {},
  };
  const run = async ms => { for (let i = 0; i < ms / RS_INVITE_TICK_MS; i++) state.timers.forEach(fn => fn()); await tick(); await tick(); };
  return { store, state, context, vscode, deps, run };
}

test('the RS invite appears once after one hour and installs on accept', async () => {
  const h = harness({ choice: 'install' });
  registerRsInvite(h.context, h.vscode, h.deps);
  await h.run(RS_INVITE_AFTER_MS - RS_INVITE_TICK_MS);
  assert.equal(h.state.messages.length, 0);
  assert.equal(h.store.get(RS_INVITE_USAGE_KEY), RS_INVITE_AFTER_MS - RS_INVITE_TICK_MS);
  await h.run(RS_INVITE_TICK_MS);
  assert.equal(h.state.messages.length, 1);
  assert.deepEqual(h.state.installs, [['/cache/rs.dmg', 'arara-code-rs', undefined]]);
  assert.equal(h.store.get(RS_INVITE_DONE_KEY), true);
  await h.run(RS_INVITE_AFTER_MS);
  assert.equal(h.state.messages.length, 1);
});

test('usage persists across restarts and Not now never asks again', async () => {
  const first = harness();
  registerRsInvite(first.context, first.vscode, first.deps);
  await first.run(30 * 60_000);
  const second = harness({ choice: 'later', state: Object.fromEntries(first.store) });
  registerRsInvite(second.context, second.vscode, second.deps);
  await second.run(30 * 60_000);
  assert.equal(second.state.messages.length, 1);
  assert.deepEqual(second.state.installs, []);
  const third = harness({ state: Object.fromEntries(second.store) });
  registerRsInvite(third.context, third.vscode, third.deps);
  assert.equal(third.state.timers.length, 0);
});

test('the Linux invite opens the deb installer', async () => {
  const h = harness({ platform: 'linux', choice: 'install' });
  registerRsInvite(h.context, h.vscode, h.deps);
  await h.run(RS_INVITE_AFTER_MS);
  assert.deepEqual(h.state.external, ['/cache/rs.dmg']);
});

test('the RS invite stays hidden inside RS, on Windows, when installed or without a release', async () => {
  for (const options of [{ app: 'arara-code-rs' }, { platform: 'win32' }, { installed: '/Applications/Arara Code RS.app' }]) {
    const h = harness(options);
    registerRsInvite(h.context, h.vscode, h.deps);
    assert.equal(h.state.timers.length, 0);
  }
  const h = harness({ noRelease: true });
  registerRsInvite(h.context, h.vscode, h.deps);
  await h.run(RS_INVITE_AFTER_MS);
  assert.equal(h.state.messages.length, 0);
  assert.equal(h.store.get(RS_INVITE_DONE_KEY), undefined);
});

test('locale catalogs share keys and placeholders', () => {
  const keys = Object.keys(catalogs.en).sort();
  for (const language of ['pt', 'es']) {
    assert.deepEqual(Object.keys(catalogs[language]).sort(), keys);
    for (const key of keys) assert.deepEqual(catalogs[language][key].match(/\{\d+\}/g)?.sort() ?? [], catalogs.en[key].match(/\{\d+\}/g)?.sort() ?? []);
  }
  for (const key of ['Install Arara Code RS', 'Not now']) assert.ok(catalogs.pt[key] && catalogs.es[key]);
});

test('component checks identify the exact RS installer without changing Electron requests', async () => {
  const { ComponentDownloads } = require('../src/component-updates');
  const keys = [];
  const downloads = new ComponentDownloads('/tmp', async url => {
    keys.push(new URL(url).searchParams.get('rsTarget'));
    return Response.json({ components: [] });
  });
  for (const target of [undefined, updateTarget('darwin', 'arm64', rs), updateTarget('darwin', 'x64', rs), updateTarget('linux', 'x64', rs, '/usr/share/arara-code-rs/app', true), updateTarget('linux', 'x64', rs, '/opt/app', false)]) {
    await downloads.check({ origin: 'https://example.invalid', target, ideVersion: '0.1.5', installed: [], signal: new AbortController().signal });
  }
  assert.deepEqual(keys, [null, 'mac-arm64', 'mac-x64', 'linux-x64', 'linux-x64-tar']);
});
