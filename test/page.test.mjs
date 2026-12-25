process.env.TZ = 'UTC';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { renderPage } from '../skills/wrapped/lib/page.mjs';
import { plainWords } from '../skills/wrapped/lib/words.mjs';
import { fullStats, emptyStats } from './fixtures.mjs';

const wordsFor = (stats, over = {}) => ({ ...plainWords(stats), topics: [{ name: 'Games', share: 60 }, { name: 'Websites', share: 40 }], ...over });
const page = (stats, over) => renderPage(stats, wordsFor(stats, over));
const cards = (html) => [...html.matchAll(/<section[^>]*data-card="(\w+)"/g)].map((m) => m[1]);
const card = (html, name) => html.match(new RegExp(`<section[^>]*data-card="${name}"[\\s\\S]*?</section>`))[0];

test('a full year has 14 cards in order', () => {
  assert.deepEqual(cards(page(fullStats())), ['opening', 'chats', 'days', 'tools', 'topics', 'skills', 'models', 'helpers', 'peak', 'hours', 'longest', 'prs', 'temper', 'share']);
});

test('a card with nothing to show is skipped', () => {
  const html = page({ ...fullStats(), peak: null, temper: null });
  assert.equal(cards(html).length, 12);
  assert.doesNotMatch(html, /Agents at once/);
});

test('an empty history has an opening and a share card', () => {
  assert.deepEqual(cards(renderPage(emptyStats(), plainWords(emptyStats()))), ['opening', 'share']);
});

test('everything is inside the one file', () => {
  const html = page(fullStats());
  assert.doesNotMatch(html, /https?:\/\/|<link|@import|src=/);
  assert.match(html, /url\(data:font\/woff2;base64,/);
  assert.doesNotMatch(html, /%%\w+%%/);
});

test('names and words are shown as text, never run', () => {
  const evil = '</script><b>x';
  const stats = { ...fullStats(), name: evil };
  const html = page(stats, { title: evil, why: evil, topics: [{ name: evil, share: 90 }], lines: { ...plainWords(stats).lines, peak: evil } });
  assert.doesNotMatch(html, /<b>x/);
  assert.equal(html.match(/<\/script>/g).length, html.match(/<script/g).length);
});

test('chat titles and private names never reach the page', () => {
  assert.doesNotMatch(page(fullStats()), /Private chat title|acme/i);
});

test('agent cards show their own start date', () => {
  const html = page(fullStats());
  assert.match(card(html, 'helpers'), /November 17/);
  assert.match(card(html, 'peak'), /December 22, 4:22 pm/);
  assert.match(card(html, 'hours'), /October 19/);
  assert.match(card(html, 'models'), /October 19[\s\S]*August 3/);
});

test('the cursing card shows a 0 too, and never reaches the share card', () => {
  const polite = { ...fullStats(), temper: { curses: 0, blames: 0, favorite: null, messages: 50, from: '2026-11-24' } };
  assert.match(card(page(polite), 'temper'), /data-n="0"/);
  assert.doesNotMatch(card(page(fullStats()), 'share'), /curse|blame|wtf/i);
  assert.doesNotMatch(page(fullStats()).match(/id="share-data">(.*?)<\/script>/s)[1], /curse|blame|wtf/i);
});

test('one of something reads right', () => {
  const s = { ...fullStats(), chats: { count: 1 }, helpers: { count: 1, from: '2026-12-01' }, temper: { curses: 1, blames: 1, favorite: 'wtf', messages: 1, from: '2026-12-01' } };
  const html = page(s);
  assert.match(card(html, 'chats'), />chat</);
  assert.match(card(html, 'helpers'), /helper sent/);
  assert.match(card(html, 'temper'), />time</);
});

test('a title or topic with a long word gets the smaller size, so the word is not cut in two', () => {
  const words = (title, topic) => ({ ...plainWords(fullStats()), title, topics: [{ name: topic, share: 60 }] });
  const html = renderPage(fullStats(), words('The Orchestrator', 'Infrastructure'));
  assert.match(card(html, 'share'), /class="h long">The Orchestrator/);
  assert.match(card(html, 'topics'), /class="h long">Infrastructure/);
  assert.match(card(renderPage(fullStats(), words('The Builder', 'Games')), 'share'), /class="h mid">The Builder/);
});

test('the tap areas sit under the cards, so the Save button works in older browsers', () => {
  const css = readFileSync(new URL('../skills/wrapped/assets/page.css', import.meta.url), 'utf8');
  const layer = (rule) => Number(css.match(new RegExp(`^\\${rule} \\{[^}]*z-index: (\\d+)`, 'm'))[1]);
  assert.ok(layer('.card') > layer('.tap'));
  assert.match(css, /^\.card \{[^}]*pointer-events: none/m);
  assert.match(css, /^\.save \{[^}]*pointer-events: auto/m);
});

test('printing shows every card and hides what only works on a screen', () => {
  const css = readFileSync(new URL('../skills/wrapped/assets/page.css', import.meta.url), 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /\.card \{[^}]*visibility: visible !important[^}]*break-after: page/);
  assert.match(print, /\.tap, \.save, \.start \{ display: none/);
  assert.match(card(page(fullStats()), 'opening'), /class="[^"]*\bstart\b[^"]*">Tap to start/);
});
