const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const upstream = path.join(root, '.work/vscodium/vscode');
const esbuild = require(path.join(upstream, 'build/node_modules/esbuild'));
const patch = path.join(root, 'patches/code/0055-scm-repository-sort.patch');
const base = 'src/vs/workbench/contrib/scm';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-repository-sort-unit-'));
try {
  const originals = new Map();
  for (const [, file] of fs.readFileSync(patch, 'utf8').matchAll(/^\+\+\+ b\/(.+)$/gm)) {
    const original = execFileSync('git', ['show', 'HEAD:' + file], { cwd: upstream });
    const target = path.join(dir, file);
    originals.set(target, original);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, original);
  }
  const apply = (...flags) => execFileSync('git', ['apply', ...flags, patch], { cwd: dir });
  apply('--check');
  apply();
  const read = file => fs.readFileSync(path.join(dir, base, file), 'utf8');
  const service = read('browser/scmViewService.ts');
  const common = read('common/scm.ts');
  const util = fs.readFileSync(path.join(upstream, base, 'browser/util.ts'), 'utf8');
  const bundle = path.join(dir, 'service.cjs');
  const contents = [
    ...service.match(/^import .* from '.*\/base\/common\/.*';$/gm),
    "export { observableValue, Emitter, Event };",
    common.slice(common.indexOf('export const enum ISCMRepositorySortKey'), common.indexOf('export const ISCMViewService =')),
    util.match(/export function getRepositoryResourceCount[^]*?\n}/)[0],
    service.slice(service.indexOf('function getProviderStorageKey'), service.indexOf('export const RepositoryContextKeys')),
    'const SCMMenus = class {}, StorageScope = {}, StorageTarget = {};',
    'const observableConfigValue = (key, fallback, config) => observableValue(key, config.getValue(key) ?? fallback);',
    'const RepositoryContextKeys = new Proxy({}, { get: () => ({ bindTo: () => ({ set() {} }) }) });',
    service.slice(service.indexOf('export class SCMViewService')).replace(/@I\w+ /g, '').replace('@debounce(5000)', ''),
  ].join('\n');
  esbuild.buildSync({
    stdin: { contents, loader: 'ts', resolveDir: path.join(upstream, base, 'browser') },
    bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
  });
  const { SCMViewService, observableValue, Emitter, Event } = require(bundle);
  const add = new Emitter(), remove = new Emitter();
  const scm = { repositories: [], onDidAddRepository: add.event, onDidRemoveRepository: remove.event };
  let state;
  const storage = { get: () => state, store: (_, value) => { state = value; }, onWillSaveState: Event.None };
  const config = { getValue: key => key === 'scm.repositories.sortOrder' ? 'changes' : undefined };
  const create = () => {
    const instance = new SCMViewService(scm, {}, { onDidActiveEditorChange: Event.None }, { onWillStop: Event.None }, { createInstance() {} }, config, storage, {});
    instance.onDidChangeVisibleRepositories(() => {}, undefined, instance.disposables);
    return instance;
  };
  const serviceInstance = create();
  const repo = (label, count, name, providerId = 'other') => {
    const resources = new Emitter();
    const ref = observableValue(label, name ? { name } : undefined);
    const provider = {
      providerId, label, count: observableValue(label, count), groups: [{ id: 'index', resources: [] }],
      historyProvider: observableValue(label, { historyItemRef: ref }), onDidChangeResources: resources.event,
    };
    const repository = { provider, resources, ref };
    add.fire(repository);
    return repository;
  };
  const order = (...expected) => assert.deepEqual(serviceInstance.repositories.map(r => r.provider.label), expected);
  order();
  const a = repo('a', 0), c = repo('c', 2, 'dev'), b = repo('b', 2, 'main'), d = repo('d', undefined, 'dev');
  order('b', 'c', 'a', 'd');
  serviceInstance.visibleRepositories = [a];
  let updates = 0;
  serviceInstance.onDidChangeRepositories(e => { if (e.orderChanged) updates++; });
  d.provider.groups[0].resources.push({}, {}, {});
  d.resources.fire();
  order('d', 'b', 'c', 'a');
  assert.equal(updates, 1);
  d.provider.count.set(4, undefined);
  assert.equal(updates, 1);
  d.provider.count.set(0, undefined);
  order('b', 'c', 'a', 'd');
  const git = repo('z', 5, 'main', 'git');
  const setGroups = (index, workingTree, untracked = 0, merge = 0) => {
    git.provider.groups = Object.entries({ index, workingTree, untracked, merge })
      .map(([id, length]) => ({ id, resources: Array(length).fill({}) }));
    git.resources.fire();
  };
  setGroups(0, 5);
  order('z', 'b', 'c', 'a', 'd');
  setGroups(5, 0);
  order('b', 'c', 'z', 'a', 'd');
  setGroups(4, 1);
  order('z', 'b', 'c', 'a', 'd');
  git.provider.count.set(0, undefined);
  setGroups(4, 0, 1);
  order('z', 'b', 'c', 'a', 'd');
  setGroups(4, 0, 0, 1);
  order('z', 'b', 'c', 'a', 'd');
  setGroups(4, 0);
  order('b', 'c', 'z', 'a', 'd');
  setGroups(0, 0);
  order('b', 'c', 'a', 'd', 'z');
  remove.fire(git);
  git.resources.dispose();
  serviceInstance.toggleSortKey('branch');
  order('c', 'd', 'b', 'a');
  b.ref.set({ name: 'alpha' }, undefined);
  order('b', 'c', 'd', 'a');
  c.provider.historyProvider.set(undefined, undefined);
  order('b', 'd', 'a', 'c');
  assert.deepEqual(serviceInstance.visibleRepositories, [a]);
  serviceInstance.onWillSaveState();
  const restored = create();
  assert.equal(restored._repositoriesSortKey, 'branch');
  restored.dispose();
  remove.fire(b);
  b.ref.set({ name: 'test' }, undefined);
  order('d', 'a', 'c');
  assert.equal(serviceInstance.sortListeners.has(b), false);
  serviceInstance.toggleSortKey('name');
  assert.equal(serviceInstance.sortListeners.size, 0);
  c.provider.count.set(20, undefined);
  order('a', 'c', 'd');
  serviceInstance.dispose();
  add.dispose();
  remove.dispose();
  for (const repository of [a, b, c, d]) repository.resources.dispose();
  apply('--reverse');
  for (const [target, original] of originals) assert.deepEqual(fs.readFileSync(target), original);
  console.log('PASS: repository sort, ties, fallback, live updates, selection, persistence, disposal and patch reversal');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
