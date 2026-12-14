const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const upstream = process.env.ARARA_UPSTREAM_SOURCE || path.join(root, '.work/vscodium/vscode');
const { _electron: electron } = require(path.join(upstream, 'node_modules/playwright'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-repository-sort-'));
const workspace = path.join(dir, 'workspace');
const profile = path.join(dir, 'profile');
const repositories = [
  ['ac-docs', 'main', 1],
  ['ac-media', 'main', 0],
  ['ac-services', 'sandbox', 0],
  ['ac-web', 'sandbox', 2],
  ['arara-ai', 'development', 0],
  ['arara-bot', 'development', 0],
  ['arara-browser', 'development', 0],
  ['arara-code', 'development', 4],
  ['arara-desktop', 'development', 0],
  ['arara-orchestra', 'development', 0],
];
const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd });
const writeChanges = (cwd, count) => {
  for (let i = 0; i < count; i++) fs.writeFileSync(path.join(cwd, 'file-' + i + '.txt'), 'fixture\n');
};

(async () => {
  let app;
  let page;
  try {
    for (const [name, branch, count] of repositories) {
      const folder = path.join(workspace, name);
      fs.mkdirSync(folder, { recursive: true });
      git(folder, 'init', '-q', '-b', branch);
      git(folder, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'fixture');
      writeChanges(folder, count);
    }
    fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
    fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
      'workbench.startupEditor': 'none', 'workbench.colorTheme': 'Default Dark Modern',
      'security.workspace.trust.enabled': false, 'update.mode': 'none', 'extensions.autoUpdate': false,
      'git.autofetch': false, 'git.openRepositoryInParentFolders': 'never',
      'window.menuStyle': 'custom', 'window.confirmBeforeClose': 'never', 'window.confirmBeforeQuit': 'never', 'telemetry.telemetryLevel': 'off',
    }));
    fs.mkdirSync(path.join(profile, 'User/globalStorage'), { recursive: true });
    const { DatabaseSync } = require('node:sqlite');
    const database = new DatabaseSync(path.join(profile, 'User/globalStorage/state.vscdb'));
    database.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
    database.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('arara.arara-ai', JSON.stringify({ 'arara.setup.v1.completed': true }));
    database.close();
    const env = { ...process.env, VSCODE_DEV: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const executablePath = process.env.ARARA_ELECTRON_PATH || path.join(upstream, '.build/electron', process.platform === 'darwin' ? 'Arara Code.app/Contents/MacOS/Arara Code' : 'arara-code');
    app = await electron.launch({ executablePath, cwd: upstream, env, args: [
      '.', workspace, '--disable-gpu', '--skip-welcome', '--skip-release-notes', '--disable-extension=arara.arara-ai',
      '--disable-extension=vscode-icons-team.vscode-icons', '--disable-extension=arara.arara-bot', '--disable-extension=arara.arara-orchestra',
      '--user-data-dir=' + profile, '--extensions-dir=' + path.join(dir, 'extensions'),
    ] });
    page = await app.firstWindow();
    page.setDefaultTimeout(16000);
    await page.locator('.monaco-workbench').waitFor();
    await page.locator('.codicon-source-control-view-icon:visible').first().click();
    const panel = page.locator('.pane').filter({ has: page.locator('.scm-repositories-view') }).first();
    const labels = '.scm-repositories-view .scm-provider .label-name';
    const waitOrder = (...names) => page.waitForFunction(({ labels, names, count }) => {
      const rows = [...document.querySelectorAll(labels)].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      return rows.length === count && names.every((name, i) => rows[i].textContent === name);
    }, { labels, names, count: repositories.length });
    await waitOrder('arara-code', 'ac-web', 'ac-docs');
    const visibleCounts = panel.locator('.scm-provider > .count:visible');
    assert.equal(await visibleCounts.count(), 0, 'Repository counts are hidden by default');
    if (process.env.ARARA_SCM_SCREENSHOT) {
      const sidebar = await page.locator('.part.sidebar').boundingBox();
      await page.mouse.move(sidebar.x + sidebar.width, sidebar.y + 120);
      await page.mouse.down();
      await page.mouse.move(sidebar.x + 388, sidebar.y + 120, { steps: 8 });
      await page.mouse.up();
    }
    const selected = panel.locator('.monaco-list-row.selected .scm-provider .label-name');
    await selected.waitFor();
    const selection = await selected.textContent();
    const header = panel.locator('.pane-header');
    const sort = header.locator('.codicon-sort-precedence');
    const more = header.locator('.codicon-toolbar-more');
    const menu = page.locator('.monaco-menu:visible');
    const options = menu.locator('.action-menu-item');
    const choose = index => options.nth(index).click({ delay: 160 });
    const open = async () => {
      await header.hover();
      await sort.click();
      await menu.waitFor();
      assert.equal(await options.count(), 5);
    };
    if (process.env.ARARA_SCM_SCREENSHOT) {
      await header.hover();
      await panel.screenshot({ path: process.env.ARARA_SCM_SCREENSHOT + '.list.png' });
    }
    await open();
    assert.ok(await options.first().evaluate(item => item.classList.contains('checked')));
    console.log(await menu.innerText());
    assert.ok((await sort.boundingBox()).x < (await more.boundingBox()).x);
    if (process.env.ARARA_SCM_SCREENSHOT) {
      const bounds = await panel.boundingBox();
      const popup = await menu.boundingBox();
      await page.screenshot({ path: process.env.ARARA_SCM_SCREENSHOT, clip: {
        x: bounds.x, y: bounds.y, width: popup.x + popup.width - bounds.x + 16, height: bounds.height + 25,
      } });
    }
    await choose(1);
    await waitOrder('ac-docs', 'ac-media', 'ac-services');
    await open();
    await choose(2);
    await waitOrder('arara-ai', 'arara-bot', 'arara-browser');
    const media = path.join(workspace, 'ac-media');
    git(media, 'switch', '-qc', 'alpha');
    await waitOrder('ac-media', 'arara-ai');
    await open();
    await choose(0);
    await waitOrder('arara-code', 'ac-web', 'ac-docs');
    writeChanges(media, 5);
    await waitOrder('ac-media', 'arara-code', 'ac-web');
    git(media, 'add', '.');
    await waitOrder('arara-code', 'ac-web', 'ac-docs', 'ac-media', 'ac-services');
    assert.equal(await visibleCounts.count(), 0, 'Staging keeps repository counts hidden');
    if (process.env.ARARA_SCM_SCREENSHOT) {
      await header.hover();
      await panel.screenshot({ path: process.env.ARARA_SCM_SCREENSHOT + '.staged.png' });
    }
    git(media, 'restore', '--staged', 'file-0.txt');
    await waitOrder('ac-media', 'arara-code', 'ac-web');
    git(media, 'add', '.');
    await waitOrder('arara-code', 'ac-web', 'ac-docs', 'ac-media');
    git(media, 'restore', '--staged', '.');
    await waitOrder('ac-media', 'arara-code', 'ac-web');
    assert.equal(await selected.textContent(), selection);
    await open();
    await choose(3);
    await waitOrder('ac-docs', 'ac-media', 'ac-services');
    await open();
    await choose(4);
    await open();
    assert.ok(await options.nth(4).evaluate(item => item.classList.contains('checked')));
    await page.keyboard.press('Escape');
    await more.click();
    await menu.waitFor();
    assert.equal(await options.count(), 2);
    console.log('PASS: repository sort menu, position, default, name, live branch, mixed, staged-only and unstaged ordering');
  } catch (error) {
    if (process.env.ARARA_SCM_SCREENSHOT && page) await page.screenshot({ path: process.env.ARARA_SCM_SCREENSHOT + '.failure.png', scale: 'css' });
    if (page) console.error((await page.locator('body').innerText()).slice(0, 1300));
    throw error;
  } finally {
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
