const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const source = process.env.ARARA_CODE_SOURCE || path.join(root, '.work/vscodium/vscode');
const product = require(path.join(source, 'product.json'));
const mac = process.platform === 'darwin';
const executable = mac ? path.join(product.nameLong + '.app', 'Contents/MacOS', product.nameShort)
  : process.platform === 'win32' ? product.nameShort + '.exe' : product.applicationName;
const overrides = path.join(source, 'product.overrides.json');
const id = 'test.overlay';

function writeExtension(directory, version) {
  fs.mkdirSync(path.join(directory, 'media'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name: 'overlay', publisher: 'test', version, engines: { vscode: '*' } }));
  fs.writeFileSync(path.join(directory, 'media/chat.css'), 'body{}\n');
}

function sharedLogFiles(profile) {
  const logs = path.join(profile, 'logs');
  if (!fs.existsSync(logs)) return [];
  return fs.readdirSync(logs).map(session => path.join(logs, session, 'sharedprocess.log')).filter(file => fs.existsSync(file));
}

function sharedLog(profile) {
  return sharedLogFiles(profile).map(file => fs.readFileSync(file, 'utf8')).join('\n');
}

async function launch(directory, profile, done) {
  const env = { ...process.env, VSCODE_DEV: '1', NODE_ENV: 'development' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(process.env.ARARA_ELECTRON_PATH || path.join(source, '.build/electron', executable), ['.',
    '--user-data-dir=' + profile, '--extensions-dir=' + path.join(directory, 'user-extensions'),
    '--builtin-extensions-dir=' + path.join(directory, 'builtins'), '--use-inmemory-secretstorage',
    '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--new-window', path.join(directory, 'workspace')],
  { cwd: source, env, stdio: 'ignore' });
  try {
    const deadline = Date.now() + 60000;
    while (!done(profile)) {
      assert.ok(Date.now() < deadline, 'Timed out waiting for the shared process cleanup.');
      assert.equal(child.exitCode, null, 'The IDE exited before the cleanup ran.');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    await new Promise(resolve => setTimeout(resolve, 3000));
  } finally {
    child.kill();
    await new Promise(resolve => setTimeout(resolve, 1500));
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

(async () => {
  assert.ok(!fs.existsSync(overrides), 'Remove ' + overrides + ' before running this test.');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-builtin-overlay-live-'));
  fs.writeFileSync(overrides, JSON.stringify({ builtInExtensionsEnabledWithAutoUpdates: [id] }));
  try {
    const userExtensions = path.join(directory, 'user-extensions');
    const newer = path.join(userExtensions, id + '-1.0.8');
    fs.mkdirSync(path.join(directory, 'workspace'));
    writeExtension(path.join(directory, 'builtins/overlay'), '1.0.5');
    writeExtension(path.join(userExtensions, id + '-1.0.2'), '1.0.2');
    writeExtension(newer, '1.0.8');
    const profileFile = path.join(userExtensions, 'extensions.json');
    fs.writeFileSync(profileFile, JSON.stringify([{ identifier: { id }, version: '1.0.8', location: { $mid: 1, path: newer, scheme: 'file' },
      relativeLocation: id + '-1.0.8', metadata: { isBuiltin: true, installedTimestamp: 1, source: 'vsix' } }]));

    await launch(directory, path.join(directory, 'first'), profile => sharedLog(profile).includes('Deleted stale auto-update builtin extension from disk ' + id));
    const firstLog = sharedLog(path.join(directory, 'first'));
    assert.match(firstLog, /Removing stale auto-update builtin extensions: test\.overlay@1\.0\.2\s*$/m);
    assert.doesNotMatch(firstLog, /Marked extension as removed test\.overlay-1\.0\.8/);

    await launch(directory, path.join(directory, 'second'), profile => sharedLogFiles(profile).length > 0);
    assert.deepEqual(fs.readdirSync(userExtensions).filter(name => name.startsWith(id)), [id + '-1.0.8']);
    assert.deepEqual(JSON.parse(fs.readFileSync(profileFile, 'utf8')).map(entry => entry.version), ['1.0.8']);
    assert.ok(fs.existsSync(path.join(newer, 'media/chat.css')));
    console.log('PASS: the real IDE deletes the stale overlay and keeps the newer overlay installed across restarts.');
  } finally {
    fs.rmSync(overrides, { force: true });
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
