const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { digest, sameDesktop } = require('../update-installed.cjs');

async function check() {
  const desktop = path.resolve(__dirname, '../../../arara-desktop');
  const { desktopSigning } = await import(path.join(desktop, 'scripts/signing.mjs'));
  const flags = desktopSigning();
  assert.notEqual(flags[1], '-');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-desktop-signing-'));
  try {
    const installed = path.join(root, 'Applications', 'Arara Desktop.app');
    const staged = path.join(root, 'arara-desktop');
    fs.cpSync(path.join(desktop, 'dist', 'Arara Desktop.app'), installed, { recursive: true });
    fs.cpSync(installed, staged, { recursive: true });
    const sign = () => execFileSync('/usr/bin/codesign', ['-f', ...flags, '--identifier', 'br.app.code.arara.desktop', staged]);
    await new Promise(resolve => setTimeout(resolve, 1100));
    sign();
    const binary = 'Contents/MacOS/arara-desktop';
    assert.notEqual(digest(staged)[binary], digest(installed)[binary]);
    assert.equal(sameDesktop(staged, digest(staged), installed, 'darwin'), true);
    fs.copyFileSync('/usr/bin/true', path.join(staged, binary));
    sign();
    assert.equal(sameDesktop(staged, digest(staged), installed, 'darwin'), false);
    const requirement = bundle => execFileSync('/usr/bin/codesign', ['-dr', '-', bundle], { encoding: 'utf8' });
    assert.equal(requirement(staged), requirement(installed));
    console.log('PASS: unchanged re-sign preserved, changed executable detected, signing requirement stable');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
