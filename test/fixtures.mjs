import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

const iso = (at) => (typeof at === 'number' ? new Date(at * 1000).toISOString() : at);

export const says = ({ id, at, model = 'claude-opus-5-5', out = 10, tools = [], ...rest }) =>
  JSON.stringify({
    type: 'assistant', timestamp: iso(at), cwd: '/home/pat/code/acme-portal', ...rest,
    message: {
      id, model, usage: { output_tokens: out },
      content: tools.map(([toolId, name, input = {}]) => ({ type: 'tool_use', id: toolId, name, input })),
    },
  });

export const asks = ({ text, at = 1_790_000_000, ...rest }) =>
  JSON.stringify({ type: 'user', timestamp: iso(at), message: { role: 'user', content: text }, ...rest });

export const named = (customTitle) => JSON.stringify({ type: 'custom-title', customTitle });
export const aiNamed = (aiTitle) => JSON.stringify({ type: 'ai-title', aiTitle });

export function put(home, path, content) {
  const file = join(home, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

// chats: { 'project/chat.jsonl': [line, ...] }
export function makeHome({ chats = {}, statsCache, t3, codex = {} } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'wrapped-test-'));
  for (const [path, lines] of Object.entries(chats)) put(home, `.claude/projects/${path}`, lines.join('\n') + '\n');
  if (statsCache) put(home, '.claude/stats-cache.json', JSON.stringify(statsCache));
  if (t3) put(home, '.t3/userdata/usage-scan-cache-v21.json', JSON.stringify(t3));
  for (const [path, lines] of Object.entries(codex)) put(home, `.codex/${path}`, lines.map((l) => JSON.stringify(l)).join('\n'));
  return home;
}

export const emptyStats = () => ({
  name: 'Pat', year: 2026, from: '2026-12-25', to: '2026-12-25', chats: null, days: null, tools: null, skills: null, models: null,
  helpers: null, peak: null, hours: null, longest: null, prs: null, temper: null, titles: [], blocked: [], doubtful: [],
});

export const fullStats = () => ({
  name: 'Pat', year: 2026, from: '2026-08-31', to: '2026-12-25',
  chats: { count: 1234 },
  days: { active: ['2026-08-31', '2026-12-23', '2026-12-24', '2026-12-25'], total: 117, streak: 3, streakEnd: '2026-12-25' },
  tools: { count: 56789, topDay: '2026-12-23', topDayCount: 4321 },
  skills: [{ name: 'Brainstorming', count: 90 }, { name: 'Code review', count: 45 }],
  models: { items: [{ name: 'Opus 5.5', share: 80 }, { name: 'GPT, in Codex', share: 20 }], from: '2026-10-19', othersFrom: '2026-08-03' },
  helpers: { count: 321, from: '2026-11-17' },
  peak: { count: 31, minute: Date.parse('2026-12-22T16:22:00Z') / 60000, from: '2026-10-19', rows: Array.from({ length: 31 }, (_, i) => [i % 23, 23, 24 + (i % 20)]) },
  hours: { agent: 2126, clock: 539, average: 3.9, from: '2026-10-19' },
  longest: { minutes: 496, start: Date.parse('2026-12-18T14:00:00Z') / 1000, end: Date.parse('2026-12-18T22:16:00Z') / 1000 },
  prs: { opened: 300, merged: 290, months: [1, 2, 3, 4, 5, 90, 80, 30, 40, 20, 10, 15] },
  temper: { curses: 14, blames: 16, favorite: 'wtf', messages: 1960, from: '2026-11-24' },
  titles: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, title: `Private chat title ${i + 1}` })),
  blocked: ['acme-portal'], doubtful: [],
});

// A pretend browser that talks like Chrome does over its two extra pipes. `mode` is prints, empty, silent or dies.
export const fakeBrowser = (mode) => `#!${process.execPath}
const fs = require('node:fs');
const mode = '${mode}';
if (mode === 'dies') process.exit(1);
if (mode === 'silent') setInterval(() => {}, 1000);
else {
  const out = fs.createWriteStream(null, { fd: 4 });
  let text = '';
  let url;
  const say = (message) => out.write(JSON.stringify(message) + '\\0');
  fs.createReadStream(null, { fd: 3 }).on('data', (chunk) => {
    text += chunk;
    const parts = text.split('\\0');
    text = parts.pop();
    for (const { id, method, params, sessionId } of parts.map((p) => JSON.parse(p))) {
      if (method === 'Browser.close') process.exit(0);
      if (method === 'Page.navigate') url = params.url;
      const pdf = mode === 'empty' ? '' : '%PDF ' + url;
      const result = { 'Target.createTarget': { targetId: 'T' }, 'Target.attachToTarget': { sessionId: 'S' }, 'Page.printToPDF': { data: Buffer.from(pdf).toString('base64') } }[method] || {};
      say({ id, result, sessionId });
      if (method === 'Page.navigate') say({ method: 'Page.loadEventFired', params: {}, sessionId });
    }
  });
}
`;
