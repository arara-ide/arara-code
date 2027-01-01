const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { stripTypeScriptTypes } = require('node:module');
const { validatePatch, checkDirectory } = require('../check-patches.cjs');
require('./system-notification.cjs');
const root = path.resolve(__dirname, '../..');

const fixture = '--- /dev/null\n+++ b/example.ts\n@@ -0,0 +1,2 @@\n+if (true) {\n+}\n';
validatePatch(fixture);
validatePatch(fixture.replace(/\n/g, '\r\n'));
assert.throws(() => validatePatch(fixture.replace('+1,2', '+1,1')), /outside a hunk/);
assert.throws(() => validatePatch(fixture.replace('+1,2', '+1,3')), /incomplete hunk|truncated hunk/);
assert.throws(() => validatePatch('--- a/a\n+++ b/a\n@@ -1 +1 @@\n-before\n+after\n+ignored\n'), /outside a hunk/);
validatePatch('--- a/a\n+++ b/a\n@@ -1 +1 @@\n-before\n+after\n\\ No newline at end of file\n');
const count = checkDirectory(path.join(root, 'patches'));
const auxiliaryPatch = fs.readFileSync(path.join(root, 'patches/code/0011-aux-bar-close-button.patch'), 'utf8');
assert.match(auxiliaryPatch, /id: MenuId\.AuxiliaryBarTitle,\n\+\s+when: ContextKeyExpr\.notIn\('activeAuxiliary', 'arara\.hideAuxiliaryMaximize'\),\n\s+group: 'navigation',\n\s+order: 1,/);
assert.ok(auxiliaryPatch.includes('-\twhen: ContextKeyExpr.equals(`config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`, ActivityBarPosition.DEFAULT)'));
const modalPatch = fs.readFileSync(path.join(root, 'patches/code/0019-blocking-webview-modal.patch'), 'utf8');
assert.ok(modalPatch.includes("arara.overlayModal.viewType"));
assert.ok(modalPatch.includes('.monaco-modal-editor-block.overlay-modal'));
assert.ok(modalPatch.includes('modal: blocking ? { maximized: true } : overlay ? {} : undefined'));
const startupPatch = fs.readFileSync(path.join(root, 'patches/code/0020-startup-webview.patch'), 'utf8');
assert.ok(startupPatch.includes('placeholder.ariaLabel = product.nameLong;'));
assert.ok(startupPatch.includes('arara-contour'));
assert.ok(startupPatch.includes('prefers-reduced-motion'));
assert.ok(!startupPatch.includes('Welcome to Arara Code'));
assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'branding/product.overlay.json'), 'utf8')).startupWebview.title, 'Arara Code');
assert.deepEqual(require('../../branding/product.overlay.json').requiredBuiltinExtensions, ['arara.arara-ai', 'arara.arara-orchestra']);


const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-launcher-patch-'));
try {
  const file = 'src/vs/workbench/contrib/arara/electron-browser/araraTitleLauncher.contribution.ts';
  const patch = path.join(root, 'patches/code/0030-title-bar-launcher.patch');
  const css = 'src/vs/workbench/contrib/arara/electron-browser/media/araraTitleLauncher.css';
  execFileSync('git', ['apply', `--include=${file}`, `--include=${css}`, '--check', patch], { cwd: dir });
  execFileSync('git', ['apply', `--include=${file}`, `--include=${css}`, patch], { cwd: dir });
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  const menus = new Map();
  const compatibility = new Map();
  const viewItems = new Map();
  class MenuItemAction {}
  class MenuEntryActionViewItem {}
  const MenuId = class {
    constructor(id) { this.id = id; }
  };
  for (const name of ['LayoutControlMenu', 'MenubarViewMenu', 'MenubarPreferencesMenu', 'GlobalActivity']) MenuId[name] = new MenuId(name);
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\n/gm, '').replace(/@(IContextKeyService|IActionViewItemService) /g, '')), {
    Codicon: { wand: 'wand', organization: 'organization', commentDiscussionSparkle: 'comment-discussion-sparkle' },
    Disposable: class { _register() {} },
    ThemeIcon: { fromId: id => id },
    localize: (_, title) => title,
    MenuId,
    MenuItemAction,
    MenuEntryActionViewItem,
    MenuRegistry: {
      appendMenuItem(menu, item) {
        if (!menus.has(menu)) menus.set(menu, []);
        menus.get(menu).push(item);
      },
    },
    ContextKeyExpr: {
      and: (...conditions) => state => conditions.filter(Boolean).every(condition => condition(state)),
      or: (...conditions) => state => conditions.some(condition => condition(state)),
      not: key => state => !state[key],
      has: key => state => Boolean(state[key]),
    },
    IsAuxiliaryWindowContext: { negate: () => state => !state.auxiliary },
    WorkbenchPhase: { BlockRestore: 1 },
    registerWorkbenchContribution2: (_, Contribution) => new Contribution(
      { createKey: (key, value) => compatibility.set(key, value) },
      { register: (menu, actionId, factory) => {
        assert.equal(menu, MenuId.LayoutControlMenu);
        viewItems.set(actionId, factory);
      } },
    ),
  });
  const [orchestraEntry, titleEntry, friendsEntry] = menus.get(MenuId.LayoutControlMenu);
  const [viewEntry] = menus.get(MenuId.MenubarViewMenu);
  assert.equal(menus.get(MenuId.LayoutControlMenu).length, 3);
  assert.equal(friendsEntry.command.id, 'arara.ui.titleLauncher4.run');
  assert.equal(friendsEntry.command.title, 'Friends');
  assert.equal(friendsEntry.command.icon, 'organization');
  assert.equal(friendsEntry.group, 'navigation');
  assert.ok(friendsEntry.order > titleEntry.order && friendsEntry.order < 0, 'Friends sits right of Arara Chat');
  assert.ok(friendsEntry.when({ 'arara.ui.titleLauncher4': true }));
  assert.ok(!friendsEntry.when({ 'arara.ui.titleLauncher4': true, auxiliary: true }));
  assert.ok(!friendsEntry.when({ 'arara.ui.titleLauncher': 'Arara AI' }));
  assert.equal(viewEntry.title, 'Arara');
  assert.deepEqual([orchestraEntry.command.title, titleEntry.command.title], ['Orchestra', 'Arara Chat']);
  assert.deepEqual([orchestraEntry.command.icon, titleEntry.command.icon], ['wand', 'comment-discussion-sparkle']);
  assert.ok(orchestraEntry.order < titleEntry.order);
  assert.equal(titleEntry.command.id, 'arara.ui.titleLauncher.run');
  assert.equal(orchestraEntry.command.id, 'arara.ui.titleLauncher3.run');
  const updateOrders = [...fs.readFileSync(path.join(root, 'patches/code/0015-ide-update.patch'), 'utf8').matchAll(/id: MenuId\.LayoutControlMenu, group: 'navigation', order: (-?[\d.]+)/g)].map(match => Number(match[1]));
  assert.ok(updateOrders.length > 0, 'Update and Updating are in the title bar');
  assert.ok(updateOrders.every(order => orchestraEntry.order > order && titleEntry.order < 0), 'Orchestra sits right of Update/Updating');
  const visible = (menu, state) => menus.get(menu).filter(item => item.when(state));
  const configured = {
    'arara.ui.titleLauncher': 'Arara AI',
    'arara.ui.titleLauncher2': 'Bots',
    'arara.ui.titleLauncher3': 'Orchestra',
    'arara.obsidian.available': true,
  };
  const panels = ['arara.ui.titleLauncher3.run', 'arara.ui.titleLauncher.run'];
  const obsidian = ['arara.obsidian.open', 'arara.obsidian.sync', 'arara.obsidian.export', 'arara.obsidian.import'];
  const actions = (state) => visible(viewEntry.submenu, state).map(item => item.command.id);
  assert.deepEqual(actions(configured), [...panels, ...obsidian, 'arara.openSettings']);
  assert.deepEqual(visible(viewEntry.submenu, configured).slice(0, panels.length).map(item => item.command.title), ['Open Orchestra', 'Show Arara Chat']);
  const activeChat = visible(viewEntry.submenu, { ...configured, 'arara.ui.titleLauncher.active': true }).filter(item => item.command.id === panels[1]);
  assert.deepEqual(activeChat.map(item => [item.command.title, item.command.tooltip]), [['Minimize Arara Chat', 'Minimize Arara Chat']]);
  const botOnly = { 'arara.ui.titleLauncher2': 'Bots' };
  assert.deepEqual(actions(botOnly), []);
  assert.equal(visible(MenuId.LayoutControlMenu, botOnly).length, 0);
  assert.equal(visible(MenuId.MenubarViewMenu, botOnly).length, 0);
  assert.deepEqual(actions({ 'arara.obsidian.available': true }), obsidian);
  assert.deepEqual(actions({}), []);
  assert.equal(visible(MenuId.LayoutControlMenu, {}).length, 0);
  assert.deepEqual(actions({ 'arara.ui.titleLauncher4': true }), ['arara.ui.titleLauncher4.run']);
  assert.deepEqual(actions({ ...configured, 'arara.ui.titleLauncher4': true }), [...panels, 'arara.ui.titleLauncher4.run', ...obsidian, 'arara.openSettings']);
  assert.equal(visible(MenuId.LayoutControlMenu, { ...configured, auxiliary: true }).length, 0);
  assert.equal(visible(MenuId.MenubarViewMenu, { ...configured, auxiliary: true }).length, 1);
  for (const menu of [MenuId.MenubarPreferencesMenu, MenuId.GlobalActivity]) {
    assert.equal(visible(menu, configured)[0].command.id, 'arara.openSettings');
  }
  assert.equal(viewItems.size, 3);
  const friendsAction = new MenuItemAction();
  const friendsInstantiation = { createInstance: (ViewItem, action) => { assert.equal(action, friendsAction); return ViewItem; } };
  assert.ok(viewItems.get('arara.ui.titleLauncher4.run')(friendsAction, {}, friendsInstantiation).prototype instanceof MenuEntryActionViewItem);
  assert.equal(viewItems.get('arara.ui.titleLauncher4.run')({}, {}, friendsInstantiation), undefined);
  const launcherCss = fs.readFileSync(path.join(dir, 'src/vs/workbench/contrib/arara/electron-browser/media/araraTitleLauncher.css'), 'utf8');
  assert.match(launcherCss, /\.arara-title-button > \.action-label \{[^}]*align-items: center;[^}]*gap: 0\.2em;/);
  assert.match(launcherCss, /\.arara-title-button > \.action-label::before \{[^}]*flex: none;[^}]*inline-size: 1em;/);
  assert.doesNotMatch(launcherCss, /arara-logo/, 'Chat uses an outline codicon instead of the Arara logo');
  assert.match(launcherCss, /\.codicon-wand::before \{\s*color: var\(--vscode-terminal-ansiMagenta\);/);
  assert.match(launcherCss, /\.codicon-organization::before \{\s*color: var\(--vscode-terminal-ansiGreen\);/);
  assert.match(launcherCss, /arara-title-badge::after/);
  assert.match(launcherCss, /--vscode-activityBarBadge-background/);
  assert.doesNotMatch(launcherCss, /#[0-9a-f]{3,8}\b/i);
  assert.ok(source.includes("friendsLauncher + '.badge'"));
  assert.ok(source.includes("classList.toggle('arara-title-badge'"));
  const chatMenu = [...menus.keys()].find(menu => menu.id === 'AraraChatContext');
  assert.deepEqual(visible(chatMenu, configured).map(item => item.command.id), [...obsidian, 'arara.openSettings']);
  assert.deepEqual(visible(chatMenu, { 'arara.ui.titleLauncher': true }).map(item => item.command.id), ['arara.openSettings']);
  for (const entry of [titleEntry, orchestraEntry]) {
    const factory = viewItems.get(entry.command.id);
    assert.ok(factory(friendsAction, {}, friendsInstantiation).prototype instanceof MenuEntryActionViewItem);
    assert.equal(factory({}, {}, friendsInstantiation), undefined);
  }
  assert.deepEqual([...compatibility], [['arara.ui.titleLauncher2Available', true], ['arara.ui.titleLauncher3Available', true]]);
  assert.ok(!fs.readdirSync(path.join(root, 'patches/code')).some(name => name.includes('aux-bar-launcher')), 'the side bar header has no launcher');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
execFileSync(process.execPath, [path.join(__dirname, 'editor-breakpoints.cjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'optimized-statusbar.cjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'background-window.cjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'terminal-renderer.cjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'console-logger-eio.cjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'git-autofetch.cjs')], { stdio: 'inherit' });
console.log(`PASS: ${count} patches, invalid hunk regressions and actual launcher source applied by Git.`);

const surfacePatch = fs.readFileSync(path.join(root, 'patches/code/0050-workspace-surface.patch'), 'utf8');
assert.match(surfacePatch, /arara\.ui\.surfaceSwitch/);
assert.match(surfacePatch, /arara\.ui\.surfaceViewType/);
assert.match(surfacePatch, /aria-pressed/);
assert.doesNotMatch(surfacePatch, /^\+.*arara\.studio/m);
