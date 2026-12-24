process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readDaily, readKeptDays, readTiming, readOthers, readTyped, readPrs, readName, readPublicPlugins, usesT3 } from '../skills/wrapped/lib/sources.mjs';
import { makeHome, put } from './fixtures.mjs';

const sqlite = await import('node:sqlite').catch(() => null);
const fails = async () => { throw new Error('nope'); };

test('each reader returns null for an empty home', async () => {
  const home = makeHome();
  const claude = join(home, '.claude');
  assert.equal(readDaily(claude), null);
  assert.equal(readTiming(home), null);
  assert.equal(await readOthers(home, 2026), null);
  assert.equal(await readTyped(home), null);
  assert.equal(usesT3(home), false);
  assert.deepEqual(readPublicPlugins(claude), []);
});

test('daily totals in an unknown shape are not used', () => {
  assert.equal(readDaily(join(makeHome({ statsCache: { days: {} } }), '.claude')), null);
  const row = { date: '2026-12-01', sessionCount: 1, toolCallCount: 2 };
  const read = (statsCache) => readDaily(join(makeHome({ statsCache }), '.claude'));
  for (const bad of [null, { day: '2026-12-01' }, { ...row, date: 5 }, { date: row.date, sessions: 1 }]) assert.equal(read({ lastComputedDate: '2026-12-01', dailyActivity: [row, bad] }), null);
  assert.equal(read({ lastComputedDate: 'soon', dailyActivity: [row] }), null);
  const good = { lastComputedDate: '2026-12-01', dailyActivity: [row] };
  assert.deepEqual(readDaily(join(makeHome({ statsCache: good }), '.claude')), good);
});

const row = (ms, id) => [ms, 1, 0, 2, 100, 200, 77, 5, id, null, 0, null, null, 0];
test('timing: Claude rows are read, message ids match the chats, unknown shapes are not used', () => {
  const t3 = { models: ['a', 'claude-opus-5-5'], files: {
    '/h/a.jsonl': { p: 'claude', r: [row(1_790_000_000_500, 'msg_1:req_9')] },
    '/h/c.jsonl': { p: 'codex', r: [row(1, null)] },
  } };
  assert.deepEqual(readTiming(makeHome({ t3 })), [{ file: '/h/a.jsonl', messages: [['msg_1', 1_790_000_000, 'claude-opus-5-5', 77]] }]);
  assert.equal(readTiming(makeHome({ t3: { files: [] } })), null);
  assert.equal(readTiming(makeHome({ t3: { models: ['x'], files: { '/a': { p: 'claude', r: [['?', 9]] } } } })), null);
});

test('Codex running totals 10, 25, 25, 40 are 40 written, this year only', async () => {
  const count = (timestamp, n) => ({ timestamp, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { output_tokens: n } } } });
  const session = (y) => [
    { timestamp: `${y}-08-03T00:00:00Z`, type: 'turn_context', payload: { model: 'gpt-6-sol' } },
    ...[10, 25, 25, 40].map((n) => count(`${y}-08-03T00:00:0${n % 7}Z`, n)),
  ];
  const home = makeHome({ codex: { 'sessions/2026/08/rollout-a.jsonl': session(2026), 'archived_sessions/rollout-b.jsonl': session(2025) } });
  assert.deepEqual(await readOthers(home, 2026), [{ name: 'gpt-6-sol', app: 'Codex', out: 40, from: '2026-08-03' }]);
});

test('GitHub: one request gives opened, merged and 12 months', async () => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, args]);
    const data = Object.fromEntries(['opened', 'merged', ...Array.from({ length: 12 }, (_, i) => `m${i + 1}`)].map((k, i) => [k, { issueCount: i }]));
    return JSON.stringify({ data });
  };
  assert.deepEqual(await readPrs(run, 2026), { opened: 0, merged: 1, months: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] });
  assert.equal(calls.length, 1);
  assert.match(calls[0][1].join(' '), /created:2026-02-01\.\.2026-02-28/);
});

test('gh missing, logged out or answering nonsense gives no PRs; no git name gives null', async () => {
  assert.equal(await readPrs(fails, 2026), null);
  assert.equal(await readPrs(async () => '{"errors":[]}', 2026), null);
  assert.equal(await readName(fails), null);
  assert.equal(await readName(async () => '\n'), null);
  assert.equal(await readName(async () => 'Pat Doe\n'), 'Pat');
});

test('typed messages: only a person, only from a screen', { skip: !sqlite }, async () => {
  const home = makeHome();
  mkdirSync(join(home, '.t3/userdata'), { recursive: true });
  const db = new sqlite.DatabaseSync(join(home, '.t3/userdata/statev2.sqlite'));
  db.exec('create table orchestration_v2_projection_turn_items (turn_item_id text, type text, payload_json text)');
  const insert = db.prepare('insert into orchestration_v2_projection_turn_items values (?, ?, ?)');
  const item = (id, createdBy, creationSource, text) => insert.run(id, 'user_message', JSON.stringify({ createdBy, creationSource, text, startedAt: '2026-12-01T00:00:00Z' }));
  item('1', 'user', 'web', 'wtf');
  item('2', 'user', 'mobile', 'thanks');
  item('3', 'user', 'server', 'wtf');
  item('4', 'agent', 'web', 'wtf');
  item('5', 'user', 'web', 'wtf '.repeat(2000));
  db.close();
  assert.deepEqual((await readTyped(home)).map((t) => [t.id, t.curses.length]), [['1', 1], ['2', 0]]);
  assert.equal(usesT3(home), true);
});

test('public plugins are the ones from Anthropic marketplaces', () => {
  const home = makeHome();
  put(home, '.claude/plugins/known_marketplaces.json', JSON.stringify({ official: { source: { source: 'github', repo: 'anthropics/x' } }, mine: { source: { source: 'github', repo: 'pat/x' } } }));
  put(home, '.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'superpowers@official': [], 'acme@mine': [] } }));
  assert.deepEqual(readPublicPlugins(join(home, '.claude')), ['superpowers']);
});

test('chats are kept 30 days, or fewer when the person set fewer', () => {
  const kept = (settings) => {
    const home = makeHome();
    if (settings) put(home, '.claude/settings.json', JSON.stringify(settings));
    return readKeptDays(join(home, '.claude'));
  };
  assert.deepEqual([kept(), kept({ cleanupPeriodDays: 7 }), kept({ cleanupPeriodDays: 999 }), kept({ cleanupPeriodDays: 'x' })], [30, 7, 30, 30]);
});
