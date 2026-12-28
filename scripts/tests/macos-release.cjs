const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const root = path.join(__dirname, '..', '..');
const version = '1.135.07120';
const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');
const macos = fs.readFileSync(path.join(root, '.github/workflows/build-macos.yml'), 'utf8');
const job = name => workflow.split(`\n  ${name}:\n`)[1].split(/\n  [\w-]+:\n/)[0];

function tools(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'arara dmg '));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, 'bin'), log = path.join(directory, 'calls.log');
  fs.mkdirSync(bin);
  const fake = `#!/usr/bin/env node
const fs = require('node:fs'); const path = require('node:path');
const name = path.basename(process.argv[1]); const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALLS, JSON.stringify([name, ...args]) + '\\n');
if (name === 'ditto' && args[0] === '-x') for (const app of (process.env.APPS || 'Arara Code.app').split(',')) fs.mkdirSync(path.join(args.at(-1), app), { recursive: true });
if (name === 'python3' && args[1] === 'build') {
  if (process.env.LAYOUT_FAILURE) process.exit(1);
  fs.writeFileSync(args.at(-1), 'dmg');
}
if (name === 'PlistBuddy') process.stdout.write('Arara Code\\n');
if (name === 'lipo' && process.env.WRONG_ARCH) process.exit(1);
`;
  for (const name of ['ditto', 'lipo', 'codesign', 'python3', 'hdiutil', 'PlistBuddy']) { fs.writeFileSync(path.join(bin, name), fake); fs.chmodSync(path.join(bin, name), 0o755); }
  const script = fs.readFileSync(path.join(root, 'scripts/package-macos-dmg.sh'), 'utf8').replace('/usr/libexec/PlistBuddy', 'PlistBuddy');
  fs.writeFileSync(path.join(directory, 'package.sh'), script);
  const input = path.join(directory, 'in'), output = path.join(directory, 'out');
  fs.mkdirSync(input);
  const run = (arch, extra = {}, artifact = []) => spawnSync('bash', [path.join(directory, 'package.sh'), input, output, version, arch, ...artifact], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CALLS: log, ...extra } });
  const calls = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  return { run, calls, output };
}

test('packages one DMG per processor and verifies the binary matches it', t => {
  for (const [arch, cpu] of [['x64', 'x86_64'], ['arm64', 'arm64']]) {
    const f = tools(t);
    assert.equal(f.run(arch).status, 0);
    assert.deepEqual(fs.readdirSync(f.output), [`AraraCode-darwin-${arch}-${version}.dmg`]);
    assert.ok(f.calls().some(([name, , flag, value]) => name === 'lipo' && flag === '-verify_arch' && value === cpu));
    assert.ok(f.calls().some(([name, file]) => name === 'ditto' && file === '-x'));
    const [build, verify] = f.calls().slice(-2);
    assert.equal(build[0], 'python3');
    assert.equal(path.basename(build[1]), 'macos-dmg.py');
    assert.equal(build[2], 'build');
    assert.equal(path.basename(build[3]), 'Arara Code.app');
    assert.deepEqual(verify, ['hdiutil', 'verify', build[4]]);
  }
});

test('packages another Arara app with the same layout under its own artifact name', t => {
  const f = tools(t);
  assert.equal(f.run('arm64', { APPS: 'Arara Vibes.app' }, ['AraraVibes-mac']).status, 0);
  assert.deepEqual(fs.readdirSync(f.output), [`AraraVibes-mac-arm64-${version}.dmg`]);
  const extract = f.calls().find(([name, flag]) => name === 'ditto' && flag === '-x');
  assert.equal(path.basename(extract.at(-2)), `AraraVibes-mac-arm64-${version}.zip`);
  const build = f.calls().find(([name, , command]) => name === 'python3' && command === 'build');
  assert.equal(path.basename(build[3]), 'Arara Vibes.app');
  assert.equal(path.basename(build[4]), `AraraVibes-mac-arm64-${version}.dmg`);
});

test('refuses an unsafe artifact name and an archive without exactly one application', t => {
  for (const [extra, artifact] of [[{}, ['../AraraVibes']], [{}, ['Arara Vibes']], [{ APPS: 'Arara Code.app,Arara Vibes.app' }, []]]) {
    const f = tools(t);
    assert.notEqual(f.run('arm64', extra, artifact).status, 0);
    assert.ok(!f.calls().some(([name, , command]) => name === 'python3' && command === 'build'));
    assert.equal(fs.existsSync(f.output) ? fs.readdirSync(f.output).length : 0, 0);
  }
});

test('stops on layout failure and preserves an existing installer', t => {
  const f = tools(t);
  assert.notEqual(f.run('arm64', { LAYOUT_FAILURE: '1' }).status, 0);
  assert.deepEqual(fs.readdirSync(f.output), []);
  assert.ok(!f.calls().some(([name]) => name === 'hdiutil'));
  const existing = path.join(f.output, `AraraCode-darwin-arm64-${version}.dmg`);
  fs.writeFileSync(existing, 'original');
  assert.notEqual(f.run('arm64').status, 0);
  assert.equal(fs.readFileSync(existing, 'utf8'), 'original');
});

test('ships matching standard and Retina Finder backgrounds', () => {
  for (const scale of [1, 2]) {
    const png = fs.readFileSync(path.join(root, 'branding', scale === 1 ? 'dmg.png' : 'dmg@2x.png'));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [640 * scale, 340 * scale]);
  }
});

test('refuses an unknown processor, an invalid version and a binary of the wrong architecture', t => {
  const f = tools(t);
  assert.notEqual(f.run('universal').status, 0);
  assert.notEqual(f.run('x64', { WRONG_ARCH: '1' }).status, 0);
  assert.equal(fs.existsSync(f.output) ? fs.readdirSync(f.output).length : 0, 0);
});

test('the workflow builds, tests and publishes Intel and Apple Silicon separately, without a merge step', () => {
  assert.doesNotMatch(workflow + macos, /universal|macos_source_run|merge-tools/);
  assert.match(job('macos-x64'), /runner: macos-15-intel/);
  assert.match(job('macos-arm64'), /runner: macos-15\n/);
  assert.match(job('release-macos-x64'), /needs: \[version, macos-x64\]/);
  assert.match(job('release-macos-arm64'), /needs: \[version, macos-arm64\]/);
  assert.match(macos, /package-macos-dmg\.sh dist release "\$RELEASE_VERSION" "\$ARCH"/);
  assert.match(macos, /test-macos-dmg\.sh "release\/AraraCode-darwin-\$\{ARCH\}-\$\{RELEASE_VERSION\}\.dmg"/);
  assert.match(macos, /Testar DMG real nesta arquitetura\n\s+env:\n\s+ARCH: \$\{\{ inputs\.arch \}\}\n\s+ARARA_BOT_SHA: \$\{\{ inputs\.bot \}\}\n\s+ARARA_STUDIO_SHA: \$\{\{ inputs\.studio \}\}/);
  assert.match(macos, /arara-code-development-macos-\{0\}/);
  assert.match(job('release-macos-x64'), /github\.ref == 'refs\/heads\/main'/);
});

test('the DMG test requires Bot and Studio only when the build embeds them', () => {
  const script = fs.readFileSync(path.join(root, 'scripts/test-macos-dmg.sh'), 'utf8');
  assert.match(script, /EXTENSIONS=\(arara-ai arara-orchestra arara-update\)/);
  assert.match(script, /if \[\[ -n "\$\{ARARA_BOT_SHA:-\}" \]\]; then EXTENSIONS\+=\(arara-bot\); fi/);
  assert.match(script, /if \[\[ -n "\$\{ARARA_STUDIO_SHA:-\}" \]\]; then EXTENSIONS\+=\(arara-studio\); fi/);
  assert.match(script, /FAIL: missing built-in extension \$extension/);
});
