const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

if (process.platform !== 'darwin') {
  console.log('SKIP: the macOS notification permission test requires macOS');
} else {
  const root = mkdtempSync(path.join(tmpdir(), 'arara-notification-permission-'));
  try {
    const contents = path.join(root, 'Fixture.app', 'Contents');
    const executable = path.join(contents, 'MacOS', 'arara-notification-permission');
    const plist = path.join(contents, 'Info.plist');
    const identifier = 'com.arara.notification-permission-fixture';
    mkdirSync(path.dirname(executable), { recursive: true });
    writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${identifier}</string>
<key>CFBundleExecutable</key><string>Fixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>`);
    execFileSync('xcrun', [
      'clang', '-mmacosx-version-min=12.0', '-fobjc-arc', '-framework', 'Foundation', '-framework', 'UserNotifications',
      '-Wl,-sectcreate,__TEXT,__info_plist,' + plist, path.resolve(__dirname, '../macos-notification-permission.m'), '-o', executable,
    ]);
    execFileSync('xcrun', ['clang', '-x', 'c', '-', '-o', path.join(contents, 'MacOS', 'Fixture')], { input: 'int main(void) { return 0; }' });
    execFileSync('codesign', ['--sign', '-', '--deep', path.join(root, 'Fixture.app')]);
    const signature = spawnSync('codesign', ['-dv', executable], { encoding: 'utf8' });
    assert.equal(signature.status, 0, signature.stderr);
    assert.ok(signature.stderr.includes('Identifier=' + identifier), signature.stderr);
    assert.match(execFileSync(executable, { encoding: 'utf8', timeout: 4000 }).trim(), /^(allowed|blocked|undecided)$/);
    console.log('PASS: signed macOS fixture queried its system notification authorization without requesting permission');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
