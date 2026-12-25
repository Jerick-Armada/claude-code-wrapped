import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';

const ON_PATH = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'];
const WINDOWS = [['Google', 'Chrome', 'chrome.exe'], ['Microsoft', 'Edge', 'msedge.exe'], ['BraveSoftware', 'Brave-Browser', 'brave.exe']];

// Every place a browser that can print to PDF may be. Most will not exist.
export function browsers(platform, env, home) {
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    return WINDOWS.flatMap(([maker, app, exe]) => roots.map((root) => win32.join(root, maker, app, 'Application', exe)));
  }
  if (platform !== 'darwin') return ON_PATH;
  return [...ON_PATH, ...MAC.flatMap((app) => ['/Applications', join(home, 'Applications')].map((root) => `${root}/${app}.app/Contents/MacOS/${app}`))];
}

// Talks to the browser over two extra pipes, one JSON message at a time with a zero byte after each.
// The simpler `--print-to-pdf` is not used because Brave hangs on it.
async function print(child, page) {
  const waiting = new Map();
  let last = 0;
  let loaded;
  const load = new Promise((done) => { loaded = done; });
  let text = '';
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    const parts = (text + chunk).split('\0');
    text = parts.pop();
    for (const message of parts.map((part) => JSON.parse(part))) {
      if (message.method === 'Page.loadEventFired') loaded();
      waiting.get(message.id)?.(message.result ?? {});
    }
  });
  const ask = (method, params = {}, sessionId = undefined) => new Promise((done) => {
    waiting.set(++last, done);
    child.stdio[3].write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
  });

  const { targetId } = await ask('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await ask('Target.attachToTarget', { targetId, flatten: true });
  await ask('Page.enable', {}, sessionId);
  await ask('Page.navigate', { url: pathToFileURL(page).href }, sessionId);
  await load;
  await ask('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => 1)', awaitPromise: true }, sessionId);
  const { data } = await ask('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, sessionId);
  ask('Browser.close');
  return Buffer.from(data ?? '', 'base64');
}

// Gives the PDF, `null` when the browser could not make one, or `undefined` when it is not on this computer.
function printWith(browser, page, profile, timeout) {
  return new Promise((done) => {
    const child = spawn(browser, [
      '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      '--disable-background-networking', '--disable-component-update', '--use-mock-keychain', '--password-store=basic',
      `--user-data-dir=${profile}`, '--remote-debugging-pipe', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    let pdf = null;
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    const finish = (value) => { clearTimeout(timer); done(value); };
    child.on('error', (error) => finish(error.code === 'ENOENT' ? undefined : null));
    child.on('close', () => finish(pdf));
    for (const pipe of child.stdio.slice(3)) pipe?.on('error', () => {}); // a browser that quits early breaks its pipes; `close` reports it
    if (child.pid) print(child, page).then((made) => { pdf = made; }, () => child.kill('SIGKILL'));
  });
}

// The browser gets its own empty profile, so it never touches the person's open windows, sign-ins or keychain.
export async function savePdf(page, pdf, candidates, timeout = 20_000) {
  const temp = mkdtempSync(join(tmpdir(), 'claude-code-wrapped-pdf-'));
  try {
    for (const browser of candidates) {
      const made = await printWith(browser, page, join(temp, 'profile'), timeout);
      if (made === undefined) continue;
      if (!made?.subarray(0, 4).equals(Buffer.from('%PDF'))) return false;
      writeFileSync(pdf, made);
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    try {
      rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {} // a browser still closing can hold a file; the system clears its temp folder later
  }
}
