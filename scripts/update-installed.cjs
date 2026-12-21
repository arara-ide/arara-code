#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ALL_EXTENSIONS, EXTENSIONS, buildExtension, stageExtension } = require('./extension-layout.cjs');
const { embeddedTarget } = require('./embed-arara-desktop.cjs');

const APP_NAME = 'Arara Code';
const APP_ID = 'arara-code';
const AI_EXTENSION_ID = 'arara.arara-ai';
const DESKTOP = 'arara-desktop';

function installCandidates(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === 'darwin') return [`/Applications/${APP_NAME}.app`, path.join(home, 'Applications', `${APP_NAME}.app`)].map(app => path.join(app, 'Contents', 'Resources', 'app'));
  if (platform === 'win32') return [path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', APP_ID), path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', APP_NAME), path.join(env.ProgramFiles || 'C:\\Program Files', APP_NAME)].map(dir => path.join(dir, 'resources', 'app'));
  return [`/usr/share/${APP_ID}`, `/opt/${APP_NAME}`, `/opt/${APP_ID}`, path.join(home, '.local', 'share', APP_ID)].map(dir => path.join(dir, 'resources', 'app'));
}

function appRoot(input) {
  const resolved = path.resolve(input);
  const options = [
    resolved,
    path.join(resolved, 'resources', 'app'),
    path.join(resolved, 'Resources', 'app'),
    path.join(resolved, 'Contents', 'Resources', 'app'),
  ];
  const found = options.find(dir => fs.existsSync(path.join(dir, 'product.json')) && fs.existsSync(path.join(dir, 'extensions')));
  return found && fs.realpathSync.native(found);
}

function findInstallation(explicit, candidates = installCandidates()) {
  if (explicit) {
    const found = appRoot(explicit);
    if (!found) throw new Error(`No ${APP_NAME} installation at ${explicit}: expected product.json and extensions/ under resources/app.`);
    return found;
  }
  const found = candidates.find(dir => appRoot(dir));
  if (!found) throw new Error(`${APP_NAME} not found in:\n  ${candidates.join('\n  ')}\nPass the folder with --app <path>.`);
  return appRoot(found);
}

function parseArgs(argv) {
  const options = { only: [...EXTENSIONS], desktop: 'auto', build: true, environment: 'production', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => { const next = argv[++i]; if (!next || next.startsWith('--')) throw new Error(`${arg} needs a value.`); return next; };
    if (arg === '--app') options.app = value();
    else if (arg === '--workspace') options.workspace = value();
    else if (arg === '--only') {
      const names = value().split(',').map(name => name.trim()).filter(Boolean).map(name => name.startsWith('arara-') ? name : `arara-${name}`);
      options.desktop = names.includes(DESKTOP) ? 'required' : 'off';
      options.only = names.filter(name => name !== DESKTOP);
    }
    else if (arg === '--skip-desktop') options.desktop = 'off';
    else if (arg === '--environment') options.environment = value();
    else if (arg === '--backup-dir') options.backupDir = value();
    else if (arg === '--skip-build') options.build = false;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  const unknown = options.only.filter(name => !ALL_EXTENSIONS.includes(name));
  if (unknown.length || !options.only.length && options.desktop !== 'required') throw new Error(`--only accepts ${[...ALL_EXTENSIONS, DESKTOP].map(name => name.replace('arara-', '')).join(', ')}.`);
  if (!['production', 'local'].includes(options.environment)) throw new Error('--environment accepts production or local.');
  return options;
}

function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  }).sort();
}

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function digest(dir) {
  return Object.fromEntries(files(dir).map(file => [file, sha256(path.join(dir, file))]));
}

function mismatches(expected, actual) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].filter(key => expected[key] !== actual[key]).sort();
}

function assertWritable(dir) {
  try { fs.accessSync(dir, fs.constants.W_OK); }
  catch {
    const rerun = process.platform === 'win32' ? 'Open the terminal as administrator and run' : 'Run';
    const sudo = process.platform === 'win32' ? '' : 'sudo ';
    throw new Error(`No write permission in ${dir}. The local build is ready. ${rerun}: ${sudo}node scripts/update-installed.cjs --skip-build ${process.argv.slice(2).filter(arg => arg !== '--skip-build').join(' ')}`.trim());
  }
}

const elevated = () => typeof process.getuid === 'function' && process.getuid() === 0;

function userHome(env = process.env) {
  if (!elevated() || !env.SUDO_USER || !/^[\w.-]+$/.test(env.SUDO_USER)) return os.homedir();
  return process.platform === 'darwin' ? path.join('/Users', env.SUDO_USER) : path.join('/home', env.SUDO_USER);
}

function enableProposals(app, stagedAi, backup) {
  const productPath = path.join(app, 'product.json');
  const product = JSON.parse(fs.readFileSync(productPath, 'utf8'));
  const wanted = JSON.parse(fs.readFileSync(path.join(stagedAi, 'package.json'), 'utf8')).enabledApiProposals ?? [];
  const current = product.extensionEnabledApiProposals?.[AI_EXTENSION_ID] ?? [];
  const missing = wanted.filter(name => !current.includes(name));
  if (!missing.length) return [];
  fs.mkdirSync(backup, { recursive: true });
  fs.copyFileSync(productPath, path.join(backup, 'product.json'));
  product.extensionEnabledApiProposals = { ...product.extensionEnabledApiProposals, [AI_EXTENSION_ID]: [...current, ...missing] };
  fs.writeFileSync(productPath, JSON.stringify(product, null, '\t') + '\n');
  return missing;
}

function replaceExtension(staged, target, backup) {
  const next = `${target}.arara-next`;
  fs.rmSync(next, { recursive: true, force: true });
  fs.cpSync(staged, next, { recursive: true });
  if (fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.cpSync(target, backup, { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
  }
  fs.renameSync(next, target);
}

function packagedRoot(app, platform = process.platform) {
  return path.resolve(app, platform === 'darwin' ? '../../..' : '../..');
}

function desktopTargets(app, platform = process.platform, home = userHome()) {
  const embedded = { label: 'embedded', dir: embeddedTarget(platform, packagedRoot(app, platform)), required: true };
  const managed = platform === 'darwin'
    ? [path.join(home, 'Applications', 'Arara Desktop.app'), '/Applications/Arara Desktop.app', path.join(home, '.arara', 'desktop', 'Arara Desktop.app')]
    : [path.join(home, '.arara', 'desktop')];
  return [embedded, ...managed.map((dir, index) => ({ label: `managed-${index + 1}`, dir, required: false }))];
}

function desktopEntries(platform = process.platform) {
  return platform === 'darwin' ? ['Arara Desktop.app'] : platform === 'win32' ? ['arara-desktop.exe', 'version.json'] : ['arara-desktop', 'version.json', 'arara-desktop.png'];
}

function stageDesktop(repo, dest, platform = process.platform) {
  const dist = path.join(repo, 'dist');
  const entries = desktopEntries(platform);
  const missing = entries.filter(entry => entry !== 'arara-desktop.png' && !fs.existsSync(path.join(dist, entry)));
  if (missing.length) throw new Error(`${DESKTOP}: missing build files in dist/: ${missing.join(', ')}. Run npm run build in ${repo}.`);
  fs.mkdirSync(dest, { recursive: true });
  if (platform === 'darwin') fs.cpSync(path.join(dist, entries[0]), dest, { recursive: true, verbatimSymlinks: true });
  else for (const entry of entries) if (fs.existsSync(path.join(dist, entry))) fs.copyFileSync(path.join(dist, entry), path.join(dest, entry));
}

function buildDesktop(repo, spawn = spawnSync) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  for (const args of [...(fs.existsSync(path.join(repo, 'node_modules')) ? [] : [['ci', '--no-audit', '--no-fund']]), ['run', '--silent', 'build']]) {
    const result = spawn(npm, args, { cwd: repo, stdio: 'inherit', shell: process.platform === 'win32' });
    if (result.status !== 0) throw new Error(`${DESKTOP}: npm ${args.join(' ')} failed`);
  }
}

function signedDesktopIdentity(bundle) {
  const run = args => spawnSync('/usr/bin/codesign', [...args, bundle], { encoding: 'utf8' });
  if (run(['--verify', '--strict', '--deep']).status !== 0) return undefined;
  const details = run(['-d', '--verbose=3', '-r-']);
  if (details.status !== 0) return undefined;
  const text = details.stdout + '\n' + details.stderr;
  const code = text.match(/^CandidateCDHashFull sha256=([a-f0-9]{64})$/m)?.[1];
  const requirement = text.match(/^designated => (.+)$/m)?.[1];
  return code && requirement ? code + ':' + requirement : undefined;
}

function sameDesktop(staged, stagedDigest, installed, platform) {
  if (!fs.existsSync(installed)) return false;
  const differences = mismatches(stagedDigest, digest(installed));
  if (platform !== 'darwin') return !differences.length;
  const binary = 'Contents/MacOS/arara-desktop';
  const executable = dir => fs.statSync(path.join(dir, binary)).mode & 0o111;
  if (!stagedDigest[binary] || !fs.existsSync(path.join(installed, binary)) || executable(staged) !== executable(installed)) return false;
  if (!differences.length) return true;
  if (process.platform !== 'darwin' || differences.length !== 1 || differences[0] !== binary) return false;
  const identity = signedDesktopIdentity(staged);
  return !!identity && identity === signedDesktopIdentity(installed);
}

function updateDesktop({ app, repo, stagingRoot, backupRoot, dryRun, platform = process.platform, home }, log) {
  const staged = path.join(stagingRoot, DESKTOP);
  stageDesktop(repo, staged, platform);
  const targets = desktopTargets(app, platform, home).filter(target => target.required || fs.existsSync(target.dir));
  const stagedDigest = digest(staged);
  const updated = [];
  for (const target of targets) {
    if (sameDesktop(staged, stagedDigest, target.dir, platform)) {
      log(`unchanged: ${target.dir}`);
      continue;
    }
    if (dryRun) { log(`would replace ${target.dir} (${files(staged).length} files)`); continue; }
    assertWritable(path.dirname(target.dir));
    replaceExtension(staged, target.dir, path.join(backupRoot, DESKTOP, target.label));
    const bad = mismatches(stagedDigest, digest(target.dir));
    if (bad.length) throw new Error(`${DESKTOP}: installed files differ from the local build at ${target.dir}: ${bad.slice(0, 5).join(', ')}`);
    updated.push(target.dir);
    log(`✓ ${DESKTOP}: ${target.dir} (${files(target.dir).length} files checked by SHA-256)`);
  }
  if (updated.length && platform === 'darwin') log('macOS: check Arara Desktop permissions if the signing identity changed.');
  return updated;
}

function updateInstalled(options, log = console.log, build = buildExtension, desktopBuild = buildDesktop) {
  const workspace = path.resolve(options.workspace || path.join(__dirname, '..', '..'));
  const app = findInstallation(options.app);
  const extensionsDir = path.join(app, 'extensions');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.resolve(options.backupDir || path.join(userHome(), '.arara-code', 'local-update-backups'), stamp);
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-update-installed-'));
  const repos = Object.fromEntries(options.only.map(name => [name, path.join(workspace, name)]));
  const result = { app, backup: backupRoot, updated: [], proposals: [], desktop: [] };
  const desktopRepo = path.join(workspace, DESKTOP);
  const desktop = options.desktop === 'required' || options.desktop === 'auto' && fs.existsSync(path.join(desktopRepo, 'package.json'));
  try {
    for (const [name, repo] of Object.entries(repos)) if (!fs.existsSync(path.join(repo, 'package.json'))) throw new Error(`${name} not found at ${repo}.`);
    if (options.desktop === 'required' && !fs.existsSync(path.join(desktopRepo, 'package.json'))) throw new Error(`${DESKTOP} not found at ${desktopRepo}.`);
    log(`Installation: ${app}`);
    if (options.build && elevated()) throw new Error('Do not build as root: it leaves root-owned files in the repositories. Run without sudo first; it builds and tells you the next command.');
    for (const [name, repo] of Object.entries(repos)) {
      if (options.build) { log(`» Building ${name}…`); build(name, repo); }
      stageExtension(name, repo, path.join(stagingRoot, name), options.environment);
    }
    if (desktop && options.build) { log(`» Building ${DESKTOP}…`); desktopBuild(desktopRepo); }
    if (!options.dryRun) assertWritable(extensionsDir);
    if (options.dryRun) {
      for (const name of options.only) log(`would replace ${path.join(extensionsDir, name)} (${files(path.join(stagingRoot, name)).length} files)`);
      if (desktop) updateDesktop({ app, repo: desktopRepo, stagingRoot, backupRoot, dryRun: true, platform: options.platform, home: options.home }, log);
      return result;
    }
    for (const name of options.only) {
      const staged = path.join(stagingRoot, name), target = path.join(extensionsDir, name);
      replaceExtension(staged, target, path.join(backupRoot, name));
      const bad = mismatches(digest(staged), digest(target));
      if (bad.length) throw new Error(`${name}: installed files differ from the local build: ${bad.slice(0, 5).join(', ')}`);
      result.updated.push(name);
      log(`✓ ${name}: ${files(target).length} files checked by SHA-256`);
    }
    if (desktop) result.desktop = updateDesktop({ app, repo: desktopRepo, stagingRoot, backupRoot, dryRun: false, platform: options.platform, home: options.home }, log);
    if (options.only.includes('arara-ai')) result.proposals = enableProposals(app, path.join(stagingRoot, 'arara-ai'), backupRoot);
    if (!result.updated.length && !result.desktop.length && !result.proposals.length) return result;
    if (result.proposals.length) log(`product.json: enabled API proposals ${result.proposals.join(', ')} for ${AI_EXTENSION_ID}`);
    log(`Backup: ${backupRoot}`);
    log(result.proposals.length ? `Close and reopen ${APP_NAME} to load the new product.json.` : `Run "Developer: Reload Window" in ${APP_NAME}, or close and reopen it.`);
    if (process.platform === 'darwin') log('macOS: changing files inside the app removes its signature seal; the next official update or DMG install restores it.');
    return result;
  } finally {
    fs.rmSync(stagingRoot, { recursive: true, force: true });
  }
}

const USAGE = `Usage: node scripts/update-installed.cjs [options]

Builds ${EXTENSIONS.join(', ')} and ${DESKTOP} from the sibling folders and replaces the copies
embedded in the installed ${APP_NAME} (Linux, macOS and Windows), plus any downloaded ${DESKTOP}
(~/.arara/desktop, and on macOS /Applications or ~/Applications). Each replaced folder is backed up first.

  --app <path>           installation folder, .app bundle or resources/app (default: auto-detect)
  --only ${[...ALL_EXTENSIONS, DESKTOP].map(name => name.replace('arara-', '')).join(',')}  update only these components
  --skip-desktop         leave ${DESKTOP} untouched
  --workspace <path>     folder with the arara-* repositories (default: parent of arara-code)
  --environment <name>   production (default) or local API and panel URLs for arara-ai
  --backup-dir <path>    backups root (default: ~/.arara-code/local-update-backups)
  --skip-build           use the current dist/ of each repository
  --dry-run              build and stage, but change nothing in the installation`;

module.exports = { sameDesktop, desktopTargets, digest, findInstallation, installCandidates, mismatches, parseArgs, updateInstalled };

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) console.log(USAGE);
    else updateInstalled(options);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
