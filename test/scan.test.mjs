import test from 'node:test';
import assert from 'node:assert/strict';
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
