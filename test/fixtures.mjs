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
