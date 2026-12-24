process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import { blanks, checkWords, plainWords } from '../skills/wrapped/lib/words.mjs';
import { fullStats, emptyStats } from './fixtures.mjs';

const topics = [{ name: '3D games', ids: [1, 2, 3] }, { name: 'Backend work', ids: [4] }];
const good = { title: 'The Orchestrator', why: '{peak} agents at once.', topics, lines: { tools: '{topDay} was wild.' } };
const check = (over = {}, stats = fullStats()) => checkWords({ ...good, ...over }, stats);
const problems = (over, stats) => { const r = check(over, stats); assert.equal(r.ok, false); return r.problems.join('\n'); };

test('numbers come from blanks, never from Claude', () => {
  assert.equal(check().words.lines.tools, 'December 23 was wild.');
  assert.equal(check().words.why, '31 agents at once.');
  assert.match(problems({ lines: { tools: 'December 23 was wild.' } }), /tools.*number/);
});

test('an unknown blank, and a blank with nothing behind it, are refused', () => {
  assert.match(problems({ why: '{cost} spent' }), /why.*\{cost\}/);
  assert.match(problems({ why: '{peak} agents' }, { ...fullStats(), peak: null }), /why.*\{peak\}/);
});

test('a private folder name is refused however it is written', () => {
  const stats = { ...fullStats(), blocked: ['acme-portal'] };
  for (const name of ['Acme Portal', 'acmeportal', 'The ACME portal app']) assert.match(problems({ topics: [{ name, ids: [1] }] }, stats), /topic 1/);
  assert.match(problems({ title: 'Acme Portal hero' }, stats), /title/);
});

test('general words that are also folder names are fine', () => {
  const stats = { ...fullStats(), blocked: ['backend', 'code', 'web-app', 'ios'] };
  assert.equal(check({ title: 'Code Conductor', topics: [{ name: 'Backend work', ids: [1] }, { name: 'A web app', ids: [2] }, { name: 'Curiosity', ids: [3] }] }, stats).ok, true);
});

test('a private name only counts as whole words', () => {
  assert.equal(check({ why: 'You review everything.' }, { ...fullStats(), blocked: ['view', 'revi'] }).ok, true);
});

test('too long is refused', () => {
  assert.match(problems({ title: 'x'.repeat(29) }), /title.*28/);
  assert.match(problems({ lines: { chats: 'x'.repeat(61) } }), /chats.*60/);
  assert.match(problems({ topics: [{ name: 'x'.repeat(29), ids: [1] }] }), /topic 1.*28/);
});

test('topic share is its chats out of all titles, biggest first, 5 at most', () => {
  assert.deepEqual(check().words.topics, [{ name: '3D games', share: 30 }, { name: 'Backend work', share: 10 }]);
  const many = Array.from({ length: 7 }, (_, i) => ({ name: `Topic ${i}`, ids: [i + 1] }));
  assert.equal(check({ topics: many }).words.topics.length, 5);
});

test('an id used twice, or one that does not exist, is refused', () => {
  assert.match(problems({ topics: [{ name: 'A', ids: [1] }, { name: 'B', ids: [1] }] }), /topic 2.*1/);
  assert.match(problems({ topics: [{ name: 'A', ids: [99] }] }), /topic 1.*99/);
});

test('missing pieces are named, not a crash', () => {
  assert.match(problems({ title: undefined, topics: undefined }), /title/);
  assert.equal(checkWords(null, fullStats()).ok, false);
  assert.match(problems({ lines: { cost: 'hi' } }), /cost/);
});

test('plain words work for full and empty histories and hold no blanks', () => {
  for (const stats of [fullStats(), emptyStats()]) {
    const w = plainWords(stats);
    assert.ok(w.title && w.why);
    assert.doesNotMatch(JSON.stringify(w), /[{]\w+[}]|undefined|null/);
  }
});

test('plain words that are also folder names are fine', () => {
  const stats = { ...fullStats(), blocked: ['reports', 'Calendar', 'photos', 'customers', 'team', 'schedule'] };
  const words = { title: 'The Team Player', why: 'Reports, photos and a calendar.', topics: [{ name: 'Reports for customers', ids: [1] }] };
  assert.equal(checkWords(words, stats).ok, true);
});

test('a refusal names the word, so the next try can avoid it', () => {
  const result = checkWords({ title: 'The Acme Portal Hero', why: 'Because.', topics: [{ name: 'Games', ids: [1] }] }, fullStats());
  assert.match(result.problems.join('\n'), /title uses "acme portal"/);
});

test('the longest run has blanks for its day and times, so a line can be true', () => {
  const b = blanks(fullStats());
  assert.equal(b.longestDay, 'December 18');
  assert.match(b.longestFrom, /^\d+(:\d\d)? [ap]m$/);
  assert.match(b.longestTo, /^\d+(:\d\d)? [ap]m$/);
});

test('a client name that is only part of a folder name is refused', () => {
  const stats = { ...fullStats(), blocked: ['acme-portal', 'acme', 'portal', 'bdo'] };
  assert.match(problems({ title: 'The Acme Whisperer' }, stats), /title uses "acme"/);
  assert.match(problems({ topics: [{ name: 'BDO tools', ids: [1] }] }, stats), /topic 1 uses "bdo"/);
});

test('everyday words are fine even when a folder uses them', () => {
  const stats = { ...fullStats(), blocked: ['one', 'run', 'get', 'there', 'fast', 'turns', 'board', 'src', 'api'] };
  assert.equal(check({ why: 'One run, and you get there fast.' }, stats).ok, true);
});

test('cursing numbers stay on the cursing card', () => {
  assert.equal(check({ lines: { temper: '{curses} and {blames}.' } }).ok, true);
  assert.match(problems({ why: 'You cursed {curses} times.' }), /why.*\{curses\}/);
  assert.match(problems({ title: 'Blamed {blames} times' }), /title.*\{blames\}/);
  assert.match(problems({ lines: { chats: '{curses} bad words' } }), /chats.*\{curses\}/);
});

test('a big number in a title or topic is refused, a name like 3D games is not', () => {
  assert.match(problems({ title: 'Boss of 10,000 Agents' }), /title.*number/);
  assert.match(problems({ topics: [{ name: '900 fixes', ids: [1] }] }), /topic 1.*number/);
  assert.equal(check({ title: 'The 3D Printer' }).ok, true);
});

test('a filled-in date or count is never taken for a private name', () => {
  assert.equal(check({}, { ...fullStats(), blocked: ['december', '31'] }).ok, true);
});

test('a blank with spaces works, and a broken one is refused', () => {
  assert.equal(check({ why: '{ peak } agents at once.' }).words.why, '31 agents at once.');
  assert.match(problems({ why: '{peak agents at once.' }), /why.*\{/);
});

test('words from branch names are doubts, listed once with where they are used', () => {
  const result = check({ title: 'The Zenith Whisperer', lines: { chats: 'Zenith again.' } }, { ...fullStats(), doubtful: ['zenith', 'checkout'] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.doubts, ['title uses "zenith".', 'line "chats" uses "zenith".']);
});

test('a name made only of everyday words is a doubt, a single everyday word is not', () => {
  const stats = { ...fullStats(), blocked: ['fresh-start', 'reports'] };
  assert.deepEqual(check({ title: 'The Fresh Start Hero' }, stats).doubts, ['title uses "fresh start".']);
  assert.deepEqual(check({ why: 'So many reports.' }, stats).doubts, []);
});

test('everyday English and words from our own cards are never doubts', () => {
  const words = 'that not days day first just once right second merged fixes office helpers agents skills whole'.split(' ');
  const stats = { ...fullStats(), blocked: ['helpers', 'skills'], doubtful: words };
  const result = check({ title: 'The Second Opinion', why: 'That was not just once.', lines: { helpers: '{helpers} helpers, whole days.', prs: 'First fixes, right?' } }, stats);
  assert.deepEqual([result.ok, result.doubts], [true, []]);
});
