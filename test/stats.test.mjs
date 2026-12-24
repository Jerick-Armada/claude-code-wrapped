process.env.TZ = 'Asia/Manila';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStats } from '../skills/wrapped/lib/stats.mjs';

const at = (iso) => Date.parse(iso) / 1000;
const NOON = at('2026-12-01T04:00:00Z'); // 12:00 in Manila
const NOW = new Date('2026-12-25T04:00:00Z');
let n = 0;
const scan = (over = {}) => ({
  file: `/h/p/${n++}.jsonl`, sub: false, messages: [], tools: [], title: null, cwds: [], branches: [], typed: [], ...over,
});
const answers = (epochs, { model = 'claude-opus-5-5', out = 10, id = `f${n}` } = {}) => epochs.map((e, i) => [`${id}-${i}`, e, model, out]);
const every = (from, minutes) => Array.from({ length: minutes }, (_, i) => from + i * 60);
const build = (over) => buildStats({ scans: [], daily: null, timing: null, others: null, typed: null, prs: null, name: 'Pat', now: NOW, home: '/home/pat', hasT3: false, ...over });

test('a message copied into a forked chat counts only for the oldest file', () => {
  const messages = answers(every(NOON, 3));
  const s = build({ scans: [scan({ messages, tools: [['t', 'Bash', NOON, null]] }), scan({ messages, tools: [['t', 'Bash', NOON, null]] })] });
  assert.equal(s.tools.count, 1);
  assert.equal(s.peak, null);
  assert.equal(s.hours.agent, 0.1);
});

test('peak: three files answering in the same minute, one of them a copy, is 2', () => {
  const a = answers([NOON]);
  const s = build({ scans: [scan({ messages: a }), scan({ messages: answers([NOON + 5]) }), scan({ messages: a })] });
  assert.equal(s.peak.count, 2);
  assert.equal(s.peak.minute, NOON / 60);
});

test('an answer that starts in one minute and ends in the next counts in both', () => {
  const s = build({ scans: [scan({ messages: [['long', NOON, 'claude-opus-5-5', 5, NOON + 60]] }), scan({ messages: answers([NOON + 60]) })] });
  assert.deepEqual([s.peak.count, s.peak.minute], [2, NOON / 60 + 1]);
});

test('peak rows cover 23 minutes each side, one row per agent', () => {
  const s = build({ scans: [
    scan({ messages: answers([NOON - 24 * 60, NOON - 23 * 60, NOON]) }),
    scan({ messages: answers([NOON, NOON + 23 * 60, NOON + 24 * 60]) }),
  ] });
  assert.deepEqual(s.peak.rows, [[0, 23], [23, 46]]);
});

test('agent hours: 2 agents with 30 shared minutes is 1 agent hour in half an hour', () => {
  const s = build({ scans: [scan({ messages: answers(every(NOON, 30)) }), scan({ messages: answers(every(NOON, 30)) })] });
  assert.deepEqual([s.hours.agent, s.hours.clock, s.hours.average, s.hours.from], [1, 0.5, 2, '2026-12-01']);
});

test('longest run ends when a gap passes 5 minutes', () => {
  const s = build({ scans: [scan({ messages: answers([0, 5, 10, 16, 18].map((m) => NOON + m * 60)) })] });
  assert.deepEqual([s.longest.minutes, s.longest.start, s.longest.end], [10, NOON, NOON + 600]);
});

const daily = {
  lastComputedDate: '2026-12-01',
  dailyActivity: [
    { date: '2026-11-30', sessionCount: 4, toolCallCount: 100 },
    { date: '2026-12-01', sessionCount: 2, toolCallCount: 50 },
    { date: '2026-12-02', sessionCount: 9, toolCallCount: 900 },
  ],
};

test('daily totals win on days whose chats may be deleted, chats fill the days after', () => {
  const day = 86400;
  const scans = [0, 1].map((d) => scan({ messages: answers([NOON + d * day]), tools: [[`t${d}`, 'Bash', NOON + d * day, null]] }));
  const s = build({ scans, daily, keptDays: 20 });
  assert.equal(s.chats.count, 4 + 2 + 1);
  assert.deepEqual(s.tools, { count: 151, topDay: '2026-11-30', topDayCount: 100 });
  assert.deepEqual(s.days.active, ['2026-11-30', '2026-12-01', '2026-12-02']);
  assert.equal(s.from, '2026-11-30');
  assert.equal(s.to, '2026-12-25');
});

test('daily from an earlier year does not count for this year', () => {
  const old = { lastComputedDate: '2026-01-01', dailyActivity: [{ date: '2025-12-31', sessionCount: 7, toolCallCount: 7 }, { date: '2026-01-01', sessionCount: 1, toolCallCount: 1 }] };
  assert.equal(build({ daily: old }).chats.count, 1);
});

test('no daily totals: counted from chats alone, helpers are not chats', () => {
  const s = build({ scans: [scan({ messages: answers([NOON]) }), scan({ sub: true, messages: answers([NOON]) })] });
  assert.equal(s.chats.count, 1);
  assert.deepEqual(s.days, { active: ['2026-12-01'], total: 25, streak: 1, streakEnd: '2026-12-01' });
});

test('work after midnight belongs to the local day', () => {
  const s = build({ scans: [scan({ messages: answers([at('2026-12-01T17:00:00Z')]) })] });
  assert.deepEqual(s.days.active, ['2026-12-02']);
});

test('streak: Nov 2 to Dec 19 with Dec 20 missing is 48, ending Dec 19', () => {
  const dailyActivity = [];
  for (let t = at('2026-11-02T04:00:00Z'); t < at('2026-12-23T00:00:00Z'); t += 86400) {
    const date = new Date(t * 1000).toISOString().slice(0, 10);
    if (date !== '2026-12-20') dailyActivity.push({ date, sessionCount: 1, toolCallCount: 1 });
  }
  const s = build({ daily: { lastComputedDate: '2026-12-22', dailyActivity } });
  assert.deepEqual([s.days.streak, s.days.streakEnd], [48, '2026-12-19']);
});

test('model shares add up to 100, by words written, with small and GPT models joined', () => {
  const m = (model, out) => scan({ messages: [[`x${n}`, NOON, model, out]] });
  const s = build({
    scans: [m('claude-opus-5-5', 700), m('claude-opus-4-1-20250805', 200), m('claude-haiku-4-5-20251001', 5), m('claude-3-5-haiku-20241022', 4)],
    others: [{ name: 'gpt-6-sol', app: 'Codex', out: 60 }, { name: 'gpt-5.6-sol', app: 'Codex', out: 31 }],
  });
  assert.deepEqual(s.models.items, [
    { name: 'Opus 5.5', share: 70 }, { name: 'Opus 4.1', share: 20 },
    { name: 'GPT, in Codex', share: 9.1 }, { name: 'Other Claude models', share: 0.9 },
  ]);
  assert.equal(s.models.items.reduce((t, i) => t + i.share, 0), 100);
});

test('helpers count Agent, Task and names ending in delegate_task', () => {
  const names = ['Agent', 'Task', 'mcp__x__delegate_task', 'TaskStop', 'Bash'];
  const s = build({ scans: [scan({ messages: answers([NOON]), tools: names.map((t, i) => [`${i}`, t, NOON, null]) })] });
  assert.deepEqual(s.helpers, { count: 3, from: '2026-12-01' });
});

test('skills: only public plugins and built-in ones, in plain words, 5 at most', () => {
  const used = { 'superpowers:test-driven-development': 9, 'secret-client:deploy': 8, 'code-review': 7, 'my-private-one': 6, 'superpowers:a': 5, 'superpowers:b': 4, 'superpowers:c': 3, 'superpowers:d': 2 };
  let i = 0;
  const tools = Object.entries(used).flatMap(([k, c]) => Array.from({ length: c }, () => [`s${i++}`, 'Skill', NOON, k]));
  const s = build({ scans: [scan({ tools })], publicPlugins: ['superpowers'] });
  assert.deepEqual(s.skills.map((k) => [k.name, k.count]), [['Test-driven development', 9], ['Code review', 7], ['A', 5], ['B', 4], ['C', 3]]);
});

test('titles: main chats only, at most 350, spread evenly', () => {
  const scans = Array.from({ length: 1200 }, (_, i) => scan({ title: `t${i}`, messages: [[`q${i}`, NOON + i, 'claude-opus-5-5', 1]] }));
  const s = build({ scans: [...scans, scan({ sub: true, title: 'helper' })] });
  assert.equal(s.titles.length, 350);
  assert.deepEqual([s.titles[0].title, s.titles[1].title, s.titles[0].id], ['t0', 't3', 1]);
  assert.ok(!s.titles.some((t) => t.title === 'helper'));
});

test('private names: folders below home and branches', () => {
  const s = build({ scans: [scan({ cwds: ['/home/pat/code/acme-portal'], branches: ['fix/acme-login'] })] });
  assert.deepEqual(s.blocked.toSorted(), ['acme', 'acme-portal', 'code', 'fix/acme-login', 'portal']);
});

test('temper: needs the T3 Code record when T3 Code is used, and strong words get stars', () => {
  const t = (id, curses, blames) => ({ id, epochSec: NOON, curses, blames });
  const scans = [scan({ typed: [t('p', ['fucking', 'fucking', 'wtf'], 2)] }), scan({ typed: [t('p', ['fucking'], 2)] })];
  assert.deepEqual(build({ scans }).temper, { curses: 3, blames: 2, favorite: 'f*****g', messages: 1, from: '2026-12-01' });
  assert.equal(build({ scans, hasT3: true }).temper, null);
  assert.equal(build({ scans, hasT3: true, typed: [t('q', ['wtf'], 0)] }).temper.messages, 2);
  assert.deepEqual(build({ scans: [scan({ typed: [t('p', [], 0)] })] }).temper, { curses: 0, blames: 0, favorite: null, messages: 1, from: '2026-12-01' });
});

test('timing adds deleted chats, and a message in both counts once', () => {
  const kept = answers(every(NOON, 30), { id: 'kept' });
  const s = build({
    scans: [scan({ file: '/h/a.jsonl', messages: kept })],
    timing: [{ file: '/h/a.jsonl', messages: kept }, { file: '/h/gone.jsonl', messages: answers(every(NOON - 86400, 30), { id: 'gone' }) }],
  });
  assert.equal(s.hours.agent, 1);
  assert.equal(s.hours.from, '2026-11-30');
});

test('one agent only has no peak; an empty history has no numbers and does not fail', () => {
  assert.equal(build({ scans: [scan({ messages: answers([NOON]) })] }).peak, null);
  const s = build();
  for (const k of ['chats', 'days', 'tools', 'skills', 'models', 'helpers', 'peak', 'hours', 'longest', 'prs', 'temper']) assert.equal(s[k], null, k);
});

test('run in January, it covers the year that just ended', () => {
  const s = build({ now: new Date('2027-01-05T04:00:00Z'), scans: [scan({ messages: answers([NOON, at('2027-01-02T04:00:00Z')]) })] });
  assert.deepEqual([s.year, s.to, s.days.active], [2026, '2026-12-31', ['2026-12-01']]);
});

test('a model too small to show does not set the date', () => {
  const s = build({ scans: [scan({ messages: [['z', NOON, 'claude-opus-5-5', 1e6]] })], others: [{ name: 'ollama/gemma4:12b', out: 3, from: '2026-07-01' }] });
  assert.deepEqual([s.models.items.length, s.models.othersFrom], [1, null]);
});

test('a model used through another tool joins the same name', () => {
  const s = build({ scans: [scan({ messages: [['z', NOON, 'claude-opus-5-5', 50]] })], others: [{ name: 'anthropic/claude-opus-5-5', out: 50, from: '2026-08-01' }] });
  assert.deepEqual(s.models, { items: [{ name: 'Opus 5.5', share: 100 }], from: '2026-12-01', othersFrom: '2026-08-01' });
});

test('private names: parts of a short folder name count, parts of a sentence do not', () => {
  const s = build({ scans: [scan({ cwds: ['/home/pat/AcmePortal/bdo/2026-12-24-do-you-know-the-thing'] })] });
  assert.deepEqual(s.blocked.toSorted(), ['2026-12-24-do-you-know-the-thing', 'Acme', 'AcmePortal', 'Portal', 'bdo']);
  assert.ok(s.doubtful.includes('know'));
});

test('the last 30 days come from the chats, so a copied chat in the saved totals is not counted twice', () => {
  const messages = answers([NOON]);
  const daily = { lastComputedDate: '2026-12-20', dailyActivity: [
    { date: '2026-11-10', sessionCount: 5, toolCallCount: 50 }, { date: '2026-12-01', sessionCount: 2, toolCallCount: 4 },
  ] };
  const scans = [scan({ messages, tools: [['t', 'Bash', NOON, null]] }), scan({ messages, tools: [['t', 'Bash', NOON, null]] })];
  const s = build({ scans, daily, keptDays: 30 });
  assert.deepEqual([s.chats.count, s.tools.count], [6, 51]);
  const short = build({ scans, daily, keptDays: 7 });
  assert.deepEqual([short.chats.count, short.tools.count], [7, 54]);
});

test('model names: a GPT model outside Codex is not called Codex, and cloud names are cleaned', () => {
  const s = build({
    scans: [scan({ messages: answers([NOON], { model: 'us.anthropic.claude-sonnet-4-20250514-v1:0', out: 50 }) })],
    others: [{ name: 'gpt-5.2', out: 30, from: '2026-12-01' }, { name: 'gpt-5.2', app: 'Codex', out: 20, from: '2026-12-01' }],
  });
  assert.deepEqual(s.models.items.map((i) => i.name), ['Sonnet 4', 'gpt-5.2', 'GPT, in Codex']);
});

test('private names: four-word folders and three-letter parts count, branch words are doubtful', () => {
  const s = build({ scans: [scan({ cwds: ['/home/pat/acme-customer-portal-app', '/home/pat/bdo-portal'], branches: ['feat/zenith-checkout'] })] });
  for (const name of ['acme', 'customer', 'bdo']) assert.ok(s.blocked.includes(name), name);
  assert.ok(!s.blocked.includes('zenith'));
  assert.ok(s.doubtful.includes('zenith'));
});
