const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExtension } = require('../extension-layout.cjs');
const { desktopTargets, findInstallation, installCandidates, parseArgs, updateInstalled } = require('../update-installed.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arara update installed '));
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = file => fs.readFileSync(file, 'utf8');

try {
  const workspace = path.join(dir, 'workspace');
  const ai = path.join(workspace, 'arara-ai');
  write(path.join(ai, 'package.json'), JSON.stringify({
    publisher: 'arara', name: 'arara-ai', enabledApiProposals: ['quickPickSortByLabel', 'environmentPower'],
    devDependencies: { esbuild: '1' }, scripts: { build: 'x' },
    contributes: { configuration: { properties: { 'arara.apiUrl': { description: '%apiUrl%' }, 'arara.webUrl': {} } } },
  }));
  for (const [file, text] of Object.entries({ 'package.nls.json': '{}', 'package.nls.pt-br.json': '{}', 'dist/extension.js': 'new ai', 'dist/extension.js.map': '{}', 'media/task-list.cjs': 'tasks', 'themes/t.json': '{}', 'src/x.ts': 'source' })) write(path.join(ai, file), text);
  const orch = path.join(workspace, 'arara-orchestra');
  for (const [file, text] of Object.entries({ 'package.json': '{"name":"arara-orchestra"}', 'dist/extension.js': 'new orch', 'dist/webview/webview.js': 'view', 'media/o.css': 'css' })) write(path.join(orch, file), text);
  const bot = path.join(workspace, 'arara-bot');
  write(path.join(bot, 'package.json'), '{}');
  for (const [file, text] of Object.entries({ 'package.json': '{"name":"arara-bot"}', LICENSE: 'L', NOTICE: 'N', 'dist/extension.js': 'e', 'dist/hub.js': 'h', 'dist/bridge.js': 'b', 'dist/webview.js': 'w', 'media/m.svg': 's', 'server/index.js': 'srv', 'skills/a/SKILL.md': '#' })) write(path.join(bot, 'extension', file), text);
  const studio = path.join(workspace, 'arara-studio');
  for (const [file, text] of Object.entries({ 'package.json': '{"name":"arara-studio"}', 'dist/extension.js': 'new studio', 'dist/l10n/bundle.l10n.en.json': '{}', 'media/studio.js': 'studio js', 'media/studio.css': 'studio css', 'media/skills/site-builder/SKILL.md': '#' })) write(path.join(studio, file), text);

  const install = path.join(dir, 'Arara Code.app');
  const app = path.join(install, 'Contents', 'Resources', 'app');
  write(path.join(app, 'product.json'), JSON.stringify({ nameShort: 'Arara Code', extensionEnabledApiProposals: { 'arara.arara-ai': ['quickPickSortByLabel'], other: ['x'] } }));
  write(path.join(app, 'extensions/arara-ai/dist/extension.js'), 'old ai');
  write(path.join(app, 'extensions/arara-ai/obsolete.js'), 'old');
  write(path.join(app, 'extensions/arara-orchestra/dist/extension.js'), 'old orch');
  write(path.join(app, 'extensions/vscode.git/package.json'), '{}');

  const real = fs.realpathSync.native(app);
  assert.equal(findInstallation(install), real);
  assert.equal(findInstallation(path.join(install, 'Contents')), real);
  assert.equal(findInstallation(app), real);
  const linuxInstall = path.join(dir, 'opt', 'arara-code');
  const linuxApp = path.join(linuxInstall, 'resources', 'app');
  write(path.join(linuxApp, 'product.json'), '{}');
  fs.mkdirSync(path.join(linuxApp, 'extensions'));
  assert.equal(findInstallation(linuxInstall), fs.realpathSync.native(linuxApp));
  assert.throws(() => findInstallation(path.join(dir, 'missing')), /No Arara Code installation/);
  assert.throws(() => findInstallation(undefined, [path.join(dir, 'nowhere')]), /--app <path>/);
  assert.ok(installCandidates('darwin', '/Users/u').includes('/Applications/Arara Code.app/Contents/Resources/app'));
  assert.ok(installCandidates('linux', '/home/u').includes('/usr/share/arara-code/resources/app'));
  assert.ok(installCandidates('win32', 'C:\\Users\\u', { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local', ProgramFiles: 'C:\\Program Files' }).some(item => item.includes('Programs') && item.endsWith(path.join('resources', 'app'))));

  assert.deepEqual(parseArgs(['--only', 'ai,orchestra,studio', '--skip-build']).only, ['arara-ai', 'arara-orchestra', 'arara-studio']);
  assert.deepEqual(parseArgs(['--only', 'bot']).only, ['arara-bot']);
  assert.throws(() => parseArgs(['--only', 'vibes']), /--only accepts/);
  assert.throws(() => parseArgs(['--environment', 'staging']), /production or local/);
  assert.throws(() => parseArgs(['--app']), /needs a value/);
  assert.throws(() => parseArgs(['--force']), /Unknown option/);

  const quiet = () => {};
  const built = [];
  const dry = updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--dry-run']), backupDir: path.join(dir, 'backups') }, quiet, name => built.push(name));
  assert.deepEqual(built, ['arara-ai', 'arara-orchestra', 'arara-studio']);
  assert.deepEqual(dry.updated, []);
  assert.equal(read(path.join(app, 'extensions/arara-ai/dist/extension.js')), 'old ai');
  assert.ok(!fs.existsSync(path.join(dir, 'backups')));

  const result = updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'ai,orchestra,studio']), backupDir: path.join(dir, 'backups') }, quiet, () => assert.fail('must not build'));
  assert.deepEqual(result.updated, ['arara-ai', 'arara-orchestra', 'arara-studio']);
  assert.equal(read(path.join(app, 'extensions/arara-ai/dist/extension.js')), 'new ai');
  assert.equal(read(path.join(app, 'extensions/arara-ai/media/task-list.cjs')), 'tasks');
  assert.ok(!fs.existsSync(path.join(app, 'extensions/arara-ai/obsolete.js')), 'stale files are removed');
  assert.ok(!fs.existsSync(path.join(app, 'extensions/arara-ai/src')), 'sources stay out');
  assert.ok(!fs.existsSync(path.join(app, 'extensions/arara-ai/dist/extension.js.map')));
  const manifest = JSON.parse(read(path.join(app, 'extensions/arara-ai/package.json')));
  assert.equal(manifest.araraEnvironment, 'production');
  assert.equal(manifest.scripts, undefined);
  assert.equal(read(path.join(app, 'extensions/arara-orchestra/dist/webview/webview.js')), 'view');
  assert.equal(read(path.join(app, 'extensions/arara-studio/media/studio.js')), 'studio js');
  assert.ok(!fs.existsSync(path.join(app, 'extensions/arara-bot')), '--only leaves other extensions alone');
  assert.ok(fs.existsSync(path.join(app, 'extensions/vscode.git/package.json')));
  assert.equal(read(path.join(result.backup, 'arara-ai/dist/extension.js')), 'old ai');
  assert.equal(read(path.join(result.backup, 'arara-ai/obsolete.js')), 'old');
  assert.equal(read(path.join(result.backup, 'arara-orchestra/dist/extension.js')), 'old orch');
  assert.deepEqual(result.proposals, ['environmentPower']);
  const product = JSON.parse(read(path.join(app, 'product.json')));
  assert.deepEqual(product.extensionEnabledApiProposals, { 'arara.arara-ai': ['quickPickSortByLabel', 'environmentPower'], other: ['x'] });
  assert.deepEqual(JSON.parse(read(path.join(result.backup, 'product.json'))).extensionEnabledApiProposals['arara.arara-ai'], ['quickPickSortByLabel']);
  assert.equal(fs.readdirSync(path.join(app, 'extensions')).filter(name => name.includes('.arara-next')).length, 0);

  const again = updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'ai']), backupDir: path.join(dir, 'backups') }, quiet);
  assert.deepEqual(again.proposals, [], 'proposals are added once');

  fs.rmSync(path.join(orch, 'dist/webview/webview.js'));
  assert.throws(() => updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'orchestra']), backupDir: path.join(dir, 'backups') }, quiet), /missing release files: dist\/webview\/webview.js/);
  assert.equal(read(path.join(app, 'extensions/arara-orchestra/dist/webview/webview.js')), 'view', 'a broken build never reaches the installation');

  assert.deepEqual(parseArgs([]).desktop, 'auto');
  assert.deepEqual(parseArgs(['--only', 'desktop']), { ...parseArgs([]), only: [], desktop: 'required' });
  assert.equal(parseArgs(['--only', 'ai,desktop']).desktop, 'required');
  assert.equal(parseArgs(['--only', 'ai']).desktop, 'off');
  assert.equal(parseArgs(['--skip-desktop']).desktop, 'off');
  assert.throws(() => updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'desktop']), backupDir: path.join(dir, 'backups') }, quiet), /arara-desktop not found/);

  const desktopRepo = path.join(workspace, 'arara-desktop');
  write(path.join(desktopRepo, 'package.json'), '{}');
  const home = path.join(dir, 'home');
  write(path.join(app, '..', '..', 'Helpers', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop'), 'old embedded');
  write(path.join(home, '.arara', 'desktop', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop'), 'old downloaded');
  assert.throws(() => updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'desktop']), backupDir: path.join(dir, 'backups'), platform: 'darwin', home }, quiet), /missing build files in dist\/: Arara Desktop.app/);
  assert.equal(read(path.join(app, '..', '..', 'Helpers', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop')), 'old embedded', 'a missing build never reaches the installation');
  write(path.join(desktopRepo, 'dist', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop'), 'new desktop');
  write(path.join(desktopRepo, 'dist', 'Arara Desktop.app', 'Contents', 'Resources', 'locales', 'pt.json'), '{}');
  const desktopBuilds = [];
  const dryDesktop = updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--dry-run', '--only', 'desktop']), backupDir: path.join(dir, 'backups'), platform: 'darwin', home }, quiet, () => assert.fail('extensions are not built'), repo => desktopBuilds.push(repo));
  assert.deepEqual(desktopBuilds, [desktopRepo]);
  assert.deepEqual(dryDesktop.desktop, []);
  assert.equal(read(path.join(home, '.arara', 'desktop', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop')), 'old downloaded');
  const desktopResult = updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'desktop']), backupDir: path.join(dir, 'backups'), platform: 'darwin', home }, quiet);
  const embedded = path.join(install, 'Contents', 'Helpers', 'Arara Desktop.app');
  assert.deepEqual(desktopResult.desktop.map(item => fs.realpathSync.native(item)), [fs.realpathSync.native(embedded), fs.realpathSync.native(path.join(home, '.arara', 'desktop', 'Arara Desktop.app'))]);
  assert.equal(read(path.join(embedded, 'Contents', 'MacOS', 'arara-desktop')), 'new desktop');
  assert.equal(read(path.join(home, '.arara', 'desktop', 'Arara Desktop.app', 'Contents', 'MacOS', 'arara-desktop')), 'new desktop');
  assert.ok(fs.existsSync(path.join(embedded, 'Contents', 'Resources', 'locales', 'pt.json')));
  assert.equal(read(path.join(desktopResult.backup, 'arara-desktop', 'embedded', 'Contents', 'MacOS', 'arara-desktop')), 'old embedded');
  assert.equal(read(path.join(desktopResult.backup, 'arara-desktop', 'managed-3', 'Contents', 'MacOS', 'arara-desktop')), 'old downloaded');
  assert.ok(!fs.existsSync(path.join(home, 'Applications', 'Arara Desktop.app')), 'copies that were never downloaded are not created');
  assert.equal(read(path.join(app, 'extensions/arara-ai/dist/extension.js')), 'new ai', '--only desktop leaves extensions alone');

  const inode = fs.statSync(embedded).ino;
  const repeatDesktop = () => updateInstalled({ ...parseArgs(['--app', install, '--workspace', workspace, '--skip-build', '--only', 'desktop']), backupDir: path.join(dir, 'repeat-backups'), platform: 'darwin', home }, quiet);
  assert.deepEqual(repeatDesktop().desktop, []);
  assert.equal(fs.statSync(embedded).ino, inode);
  const downloaded = path.join(home, '.arara', 'desktop', 'Arara Desktop.app');
  write(path.join(downloaded, 'Contents', 'Resources', 'locales', 'pt.json'), '{"changed":true}');
  assert.deepEqual(repeatDesktop().desktop.map(item => fs.realpathSync.native(item)), [fs.realpathSync.native(downloaded)]);
  assert.equal(fs.statSync(embedded).ino, inode);

  const linuxDesktop = desktopTargets(linuxApp, 'linux', '/home/u');
  assert.equal(linuxDesktop[0].dir, path.join(linuxApp, 'resources', 'arara-desktop'));
  assert.deepEqual(linuxDesktop.slice(1).map(target => target.dir), [path.join('/home/u', '.arara', 'desktop')]);
  const windowsApp = path.join(dir, 'Arara Code', 'resources', 'app');
  assert.equal(desktopTargets(windowsApp, 'win32', home)[0].dir, path.join(windowsApp, 'resources', 'arara-desktop'));
  assert.deepEqual(desktopTargets(windowsApp, 'win32', home).slice(1).map(target => target.dir), [path.join(home, '.arara', 'desktop')]);

  const calls = [];
  const spawn = (command, args, options) => { calls.push([path.relative(workspace, options.cwd), command, ...args]); return { status: 0 }; };
  fs.mkdirSync(path.join(bot, 'node_modules'), { recursive: true });
  buildExtension('arara-bot', bot, spawn);
  assert.deepEqual(calls, [
    ['arara-bot', 'pnpm', 'build:server'],
    [path.join('arara-bot', 'extension'), 'npm', 'ci', '--no-audit', '--no-fund'],
    [path.join('arara-bot', 'extension'), 'npm', 'run', '--silent', 'build'],
    [path.join('arara-bot', 'extension'), 'npm', 'run', '--silent', 'stage'],
  ]);
  assert.throws(() => buildExtension('arara-ai', ai, () => ({ status: 2 })), /npm ci --no-audit --no-fund failed/);
  console.log('PASS: update-installed finds the installation, backs up, replaces only built release files, checks SHA-256, enables API proposals, refreshes embedded and downloaded Arara Desktop copies and refuses broken builds.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
