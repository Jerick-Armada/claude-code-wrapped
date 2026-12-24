import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { scanFile } from '../skills/wrapped/lib/scan.mjs';
import { scanAll } from '../skills/wrapped/lib/pool.mjs';
import { temper } from '../skills/wrapped/lib/temper.mjs';
import { makeHome, put, says, asks, named, aiNamed } from './fixtures.mjs';

const T = 1_790_000_000;
const scan = (lines) => {
  const home = makeHome({ chats: { 'p/a.jsonl': lines } });
  return scanFile(join(home, '.claude/projects/p/a.jsonl'));
};

test('one message on three lines counts once, with its largest token count', async () => {
  const s = await scan([5, 9, 9].map((out, i) => says({ id: 'msg_1', at: T + i * 40, out })));
  assert.deepEqual(s.messages, [['msg_1', T, 'claude-opus-5-5', 9, T + 80]]);
});

test('a repeated tool id counts once', async () => {
  const line = says({ id: 'msg_1', at: T, tools: [['t1', 'Bash'], ['t2', 'Skill', { skill: 'superpowers:brainstorming' }]] });
  const s = await scan([line, line]);
  assert.deepEqual(s.tools, [['t1', 'Bash', T, null], ['t2', 'Skill', T, 'superpowers:brainstorming']]);
});

test('title is the last custom-title, else ai-title, else first prompt cut to 80 characters', async () => {
  const first = asks({ text: 'x'.repeat(100) });
  assert.equal((await scan([first, aiNamed('Auto'), named('Old'), named('New')])).title, 'New');
  assert.equal((await scan([first, aiNamed('Auto')])).title, 'Auto');
  assert.equal((await scan([first])).title, 'x'.repeat(80));
});

test('<synthetic> model messages are ignored', async () => {
  assert.deepEqual((await scan([says({ id: 'm', at: T, model: '<synthetic>' })])).messages, []);
});

test('a half-written last line and a 50 MB line are skipped, the rest is counted', async () => {
  const huge = asks({ text: 'y'.repeat(50 * 1024 * 1024) });
  const s = await scan([says({ id: 'a', at: T }), huge, says({ id: 'b', at: T + 1 }), '{"type":"assistant","mess']);
  assert.deepEqual(s.messages.map((m) => m[0]), ['a', 'b']);
});

test('scanAll gives the same result with 1 and 4 workers, and knows helpers from main chats', async () => {
  const chats = {};
  for (let i = 0; i < 12; i++) chats[`p/${i}.jsonl`] = [says({ id: `m${i}`, at: T + i })];
  chats['p/0/subagents/agent-x.jsonl'] = [says({ id: 'sub', at: T })];
  const root = join(makeHome({ chats }), '.claude/projects');
  const one = await scanAll(root, { workers: 1 });
  assert.deepEqual(await scanAll(root, { workers: 4 }), one);
  assert.equal(one.length, 13);
  assert.deepEqual(one.filter((s) => s.sub).map((s) => s.messages[0][0]), ['sub']);
  assert.deepEqual(await scanAll(join(root, 'missing')), []);
});

test('typed: only what a person typed counts', async () => {
  const s = await scan([
    asks({ text: 'wtf', turnOrigin: 'human', promptSource: 'typed', promptId: 'p1' }),
    asks({ text: 'wtf', turnOrigin: 'sdk', promptSource: 'sdk' }),
    asks({ text: 'wtf', turnOrigin: 'task_notification', promptSource: 'system' }),
    asks({ text: [{ type: 'tool_result', content: 'wtf' }], turnOrigin: 'human' }),
    asks({ text: 'hello <pasted_content id="1">wtf</pasted_content>', turnOrigin: 'human', promptId: 'p2' }),
    asks({ text: 'wtf', entrypoint: 'cli', promptId: 'p3' }),
    asks({ text: 'wtf', entrypoint: 'sdk-cli' }),
  ]);
  assert.deepEqual(s.typed.map((t) => [t.id, t.curses.length]), [['p1', 1], ['p2', 0], ['p3', 1]]);
});

test('"wtf, I told you" is 1 curse and 1 blame; class, assess and putative are none', () => {
  assert.deepEqual(temper('wtf, I told you'), { curses: ['wtf'], blames: 1 });
  assert.deepEqual(temper('class assess putative scrap'), { curses: [], blames: 0 });
  assert.deepEqual(temper('Tangina, you’re wrong'), { curses: ['tangina'], blames: 1 });
});

test('friendly phrases are not blame', () => {
  for (const text of ['You keep the tests green, thanks', 'you never know', 'can you keep going']) assert.equal(temper(text).blames, 0, text);
  for (const text of ['you keep breaking it', 'you never listen', 'you kept ignoring me']) assert.equal(temper(text).blames, 1, text);
});

test('typed: a summary of an old chat and an interrupt marker are not typed', async () => {
  const home = makeHome({ chats: { 'p/a.jsonl': [
    asks({ text: 'they said wtf you broke it', entrypoint: 'cli', isCompactSummary: true, uuid: 'u1' }),
    asks({ text: '[Request interrupted by user]', entrypoint: 'cli', uuid: 'u2' }),
    asks({ text: '[Request interrupted by user for tool use]', entrypoint: 'cli', uuid: 'u3' }),
    asks({ text: 'hello', entrypoint: 'cli', uuid: 'u4' }),
  ] } });
  assert.deepEqual((await scanFile(join(home, '.claude/projects/p/a.jsonl'))).typed.map((t) => t.id), ['u4']);
});

test('one folder that cannot be read does not lose the others', { skip: process.platform === 'win32' || process.getuid() === 0 }, async () => {
  const home = makeHome({ chats: { 'ok/a.jsonl': [says({ id: 'a', at: 1_790_000_000 })], 'locked/b.jsonl': [says({ id: 'b', at: 1_790_000_000 })] } });
  const locked = join(home, '.claude/projects/locked');
  chmodSync(locked, 0o000);
  try {
    assert.equal((await scanAll(join(home, '.claude/projects'), { workers: 1 })).length, 1);
  } finally {
    chmodSync(locked, 0o755);
  }
});
