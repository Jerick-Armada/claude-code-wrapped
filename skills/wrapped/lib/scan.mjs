import { createReadStream } from 'node:fs';
import { basename } from 'node:path';
import { ownWords, typedEntry } from './temper.mjs';

const MAX_LINE = 32 * 1024 * 1024;
const NEWLINE = 10;

// Calls onLine with each line as bytes. A line over MAX_LINE is dropped, not kept in memory.
export async function eachLine(file, onLine) {
  let parts = [];
  let size = 0;
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
    let start = 0;
    for (let end; (end = chunk.indexOf(NEWLINE, start)) !== -1; start = end + 1) {
      size += end - start;
      if (size <= MAX_LINE) {
        const tail = chunk.subarray(start, end);
        onLine(parts.length ? Buffer.concat([...parts, tail]) : tail);
      }
      parts = [];
      size = 0;
    }
    size += chunk.length - start;
    if (size <= MAX_LINE) parts.push(chunk.subarray(start));
    else parts = [];
  }
  if (size && size <= MAX_LINE) onLine(Buffer.concat(parts));
}

export function parse(line) {
  try {
    return JSON.parse(line.toString());
  } catch {
    return null;
  }
}

const seconds = (timestamp) => Math.floor(Date.parse(timestamp) / 1000);

function promptText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
}

function isTyped(o, text) {
  if (o.isMeta || o.isSidechain || o.isCompactSummary || text.startsWith('[Request interrupted by user')) return false;
  if (o.turnOrigin || o.promptSource) return o.turnOrigin === 'human' || o.promptSource === 'typed';
  return o.entrypoint === 'cli' && !text.startsWith('<');
}

export async function scanFile(file) {
  const messages = new Map();
  const tools = new Map();
  const cwds = new Set();
  const branches = new Set();
  const typed = new Map();
  let custom = null;
  let auto = null;
  let first = null;

  await eachLine(file, (line) => {
    const isAnswer = line.includes('"type":"assistant"');
    const isPrompt = !isAnswer && line.includes('"type":"user"') && !line.includes('"type":"tool_result"');
    if (!isAnswer && !isPrompt && !line.subarray(0, 80).includes('itle"')) return;
    const o = parse(line);
    if (!o) return;
    if (o.type === 'custom-title') custom = o.customTitle || custom;
    if (o.type === 'ai-title') auto = o.aiTitle || auto;
    if (o.type !== 'assistant' && o.type !== 'user') return;
    if (o.cwd) cwds.add(o.cwd);
    if (o.gitBranch) branches.add(o.gitBranch);
    const at = seconds(o.timestamp);
    if (!Number.isFinite(at)) return;

    if (o.type === 'user') {
      const text = ownWords(promptText(o.message?.content));
      if (!text) return;
      first ??= text.replace(/\s+/g, ' ').slice(0, 80);
      if (isTyped(o, text)) {
        const id = o.promptId ?? o.uuid ?? `${file}:${at}`;
        const entry = typedEntry(id, at, text);
        if (entry && !typed.has(id)) typed.set(id, entry);
      }
      return;
    }

    const { id, model, usage, content } = o.message ?? {};
    if (!id || model === '<synthetic>') return;
    const out = usage?.output_tokens ?? 0;
    const known = messages.get(id);
    if (known) {
      known[3] = Math.max(known[3], out);
      known[4] = Math.max(known[4], at);
    } else messages.set(id, [id, at, model, out, at]);
    for (const c of Array.isArray(content) ? content : []) {
      if (c?.type !== 'tool_use' || tools.has(c.id)) continue;
      tools.set(c.id, [c.id, c.name, at, c.name === 'Skill' ? (c.input?.skill ?? null) : null]);
    }
  });

  return {
    file,
    sub: /[\\/]subagents[\\/]/.test(file) || basename(file).startsWith('agent-'),
    messages: [...messages.values()],
    tools: [...tools.values()],
    title: custom ?? auto ?? first,
    cwds: [...cwds],
    branches: [...branches],
    typed: [...typed.values()],
  };
}
