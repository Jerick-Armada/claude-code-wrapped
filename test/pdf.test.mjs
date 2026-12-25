import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browsers, savePdf } from '../skills/wrapped/lib/pdf.mjs';
import { fakeBrowser, put } from './fixtures.mjs';

const folder = () => mkdtempSync(join(tmpdir(), 'wrapped-pdf-test-'));
const fake = (dir, mode) => {
  const file = put(dir, 'browser', fakeBrowser(mode));
  chmodSync(file, 0o755);
  return file;
};

test('looks for the browsers people already have, on each system', () => {
  const mac = browsers('darwin', {}, '/Users/pat');
  assert.ok(mac.includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
  assert.ok(mac.includes('/Users/pat/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'));
  const windows = browsers('win32', { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, 'C:\\Users\\pat');
  assert.ok(windows.includes('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'));
  assert.ok(!windows.some((path) => path.includes('undefined')));
  assert.ok(browsers('linux', {}, '/home/pat').includes('chromium'));
});

test('a missing browser is passed over for the next one', async () => {
  const dir = folder();
  const pdf = join(dir, 'out.pdf');
  assert.equal(await savePdf(join(dir, 'page.html'), pdf, ['/not/here', fake(dir, 'prints')]), true);
  assert.equal(existsSync(pdf), true);
});

test('no browser at all -> no PDF', async () => {
  const dir = folder();
  assert.equal(await savePdf(join(dir, 'page.html'), join(dir, 'out.pdf'), ['/not/here']), false);
  assert.deepEqual(readdirSync(dir), []);
});

for (const mode of ['silent', 'dies', 'empty']) {
  test(`browser ${mode} -> no PDF, and an older PDF stays as it was`, async () => {
    const dir = folder();
    const pdf = join(dir, 'out.pdf');
    writeFileSync(pdf, '%PDF old');
    assert.equal(await savePdf(join(dir, 'page.html'), pdf, [fake(dir, mode)], 1500), false);
    assert.equal(readFileSync(pdf, 'utf8'), '%PDF old');
  });
}
