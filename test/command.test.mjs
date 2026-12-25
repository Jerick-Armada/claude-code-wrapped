import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { asks, fakeBrowser, makeHome, named, put, says } from './fixtures.mjs';

const script = resolve(import.meta.dirname, '../skills/wrapped/scripts/wrapped.mjs');
const own = resolve(import.meta.dirname, '../skills/wrapped');
const PAGE = `claude-code-wrapped-${new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear()}.html`;

// Only the made-up commands are on the path, so no test reaches GitHub or the real Claude.
// A browser on the path is tried first, so no test starts the real one.
function run(home, args, { claude, browser = 'dies' } = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'wrapped-bin-'));
  chmodSync(put(bin, 'google-chrome', fakeBrowser(browser)), 0o755);
  if (claude) chmodSync(put(bin, 'claude', `#!/bin/sh\n${claude}\n`), 0o755);
  const env = { PATH: bin, HOME: home, TMPDIR: tmpdir() };
  return spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
}

const now = Math.floor(Date.now() / 1000);
const pat = () => makeHome({
  chats: {
    'shop/one.jsonl': [asks({ text: 'hi', at: now - 60 }), named('Fix the cart'), says({ id: 'a', at: now - 50, tools: [['t1', 'Bash']] })],
    'shop/two.jsonl': [asks({ text: 'hi', at: now - 40 }), named('Draw a dragon'), says({ id: 'b', at: now - 30 })],
  },
});

const installed = (path) => JSON.stringify([
  { id: 'other@somewhere', scope: 'user', installPath: '/nope' },
  { id: 'wrapped@claude-code-wrapped', scope: 'user', installPath: path },
]);

function collect(home) {
  const out = run(home, ['collect']);
  assert.equal(out.status, 0, out.stderr);
  return { out: out.stdout, stats: out.stdout.match(/^Stats file: (.+)$/m)[1] };
}

const good = {
  title: 'The Dragon Tamer', why: 'You had {chats} chats and one had wings.',
  topics: [{ name: 'Games', ids: [1] }, { name: 'A shop app', ids: [2] }], lines: { chats: 'Small but mighty.' },
};

test('a newer version is used in the same run', () => {
  const out = run(pat(), ['latest'], { claude: `case "$*" in *list*) echo '${installed('/new/place')}';; esac` });
  assert.deepEqual(JSON.parse(out.stdout), { path: '/new/place/skills/wrapped', updated: true, note: null });
});

test('update fails -> path is the installed one, note says it ran the installed version', () => {
  const root = resolve(own, '../..');
  const out = JSON.parse(run(pat(), ['latest'], { claude: `case "$*" in *list*) echo '${installed(root)}';; *) exit 1;; esac` }).stdout);
  assert.equal(out.path, own);
  assert.equal(out.updated, false);
  assert.match(out.note, /installed version/);
});

test('no claude command -> this same version, with the note', () => {
  const out = JSON.parse(run(pat(), ['latest']).stdout);
  assert.equal(out.path, own);
  assert.match(out.note, /installed version/);
});

test('collect then build on a made-up home writes one HTML file and removes the temp folder', () => {
  const home = pat();
  const { out, stats } = collect(home);
  assert.match(out, /Fix the cart/);
  assert.match(out, /\{chats\} = 2/);
  const words = put(dirname(stats), 'words.json', JSON.stringify(good));
  const built = run(home, ['build', '--stats', stats, '--words', words, '--no-open']);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  assert.deepEqual(readdirSync(home).filter((f) => f.endsWith('.html')), [PAGE]);
  assert.match(readFileSync(join(home, PAGE), 'utf8'), /The Dragon Tamer[\s\S]*You had 2 chats/);
  assert.equal(existsSync(dirname(stats)), false);
});

test('refused words exit 2 and write no page', () => {
  const home = pat();
  const { stats } = collect(home);
  const words = put(dirname(stats), 'words.json', JSON.stringify({ ...good, why: 'You had 9000 chats.' }));
  const built = run(home, ['build', '--stats', stats, '--words', words, '--no-open']);
  assert.equal(built.status, 2);
  assert.match(built.stdout, /has a number/);
  assert.equal(existsSync(join(home, PAGE)), false);
  assert.equal(existsSync(stats), true);
});

test('words that are not JSON are refused, and --plain still makes the page', () => {
  const home = pat();
  const { stats } = collect(home);
  const words = put(dirname(stats), 'words.json', '{ "title": ');
  assert.equal(run(home, ['build', '--stats', stats, '--words', words, '--no-open']).status, 2);
  assert.equal(run(home, ['build', '--stats', stats, '--plain', '--no-open']).status, 0);
  assert.match(readFileSync(join(home, PAGE), 'utf8'), /The Builder/);
});

test('build never deletes a folder that collect did not make', () => {
  const home = pat();
  const { stats } = collect(home);
  const mine = put(home, 'my-folder/stats.json', readFileSync(stats, 'utf8'));
  assert.equal(run(home, ['build', '--stats', mine, '--plain', '--no-open']).status, 0);
  assert.equal(existsSync(mine), true);
});

test('collect output holds no blocked name list', () => {
  const { out, stats } = collect(pat());
  assert.ok(JSON.parse(readFileSync(stats, 'utf8')).blocked.includes('acme-portal'));
  assert.doesNotMatch(out, /acme-portal|blocked/);
});

test('collect output fits in one tool result, however many chats', () => {
  const chats = {};
  for (let i = 0; i < 700; i++) chats[`p/${i}.jsonl`] = [asks({ text: 'hi', at: now - 5000 + i }), named(`Chat ${i} ${'long title '.repeat(20)}`), says({ id: `m${i}`, at: now - 5000 + i })];
  assert.ok(collect(makeHome({ chats })).out.length < 29_000);
});

test('doubtful words stop the page until Claude has checked them', () => {
  const home = makeHome({ chats: { 'p/a.jsonl': [asks({ text: 'hi', at: now - 60 }), says({ id: 'a', at: now - 50, tools: [['t', 'Bash']], gitBranch: 'feat/zenith-checkout' })] } });
  const { out, stats } = collect(home);
  assert.doesNotMatch(out, /zenith/i);
  const words = put(dirname(stats), 'words.json', JSON.stringify({ title: 'The Zenith Whisperer', why: 'You asked nicely.', topics: [{ name: 'Games', ids: [1] }] }));
  const stopped = run(home, ['build', '--stats', stats, '--words', words, '--no-open']);
  assert.equal(stopped.status, 2);
  assert.match(stopped.stdout, /title uses "zenith"[\s\S]*--checked/);
  assert.equal(existsSync(join(home, PAGE)), false);
  assert.equal(run(home, ['build', '--stats', stats, '--words', words, '--no-open', '--checked']).status, 0);
});

const PDF = PAGE.replace('.html', '.pdf');

test('build saves a PDF of the page next to it', () => {
  const home = pat();
  const built = run(home, ['build', '--stats', collect(home).stats, '--plain', '--no-open'], { browser: 'prints' });
  assert.equal(built.status, 0, built.stderr);
  assert.ok(built.stdout.includes(`PDF: ${join(home, PDF)}`));
  assert.ok(readFileSync(join(home, PDF), 'utf8').includes(`file://${join(home, PAGE)}`));
});

test('a browser that fails costs only the PDF, never the page', () => {
  const home = pat();
  const built = run(home, ['build', '--stats', collect(home).stats, '--plain', '--no-open'], { browser: 'dies' });
  assert.equal(built.status, 0, built.stderr);
  assert.match(built.stdout, /No PDF/);
  assert.equal(existsSync(join(home, PAGE)), true);
  assert.equal(existsSync(join(home, PDF)), false);
});
