import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eachLine, parse } from './scan.mjs';
import { typedEntry } from './temper.mjs';

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function readDaily(claudeDir) {
  const d = readJson(join(claudeDir, 'stats-cache.json'));
  const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v);
  const known = Array.isArray(d?.dailyActivity) && isDate(d.lastComputedDate)
    && d.dailyActivity.every((r) => isDate(r?.date) && Number.isFinite(r.sessionCount) && Number.isFinite(r.toolCallCount));
  return known ? d : null;
}

// Claude Code deletes chats after 30 days unless the person set another number.
export function readKeptDays(claudeDir) {
  const days = readJson(join(claudeDir, 'settings.json'))?.cleanupPeriodDays;
  return Number.isFinite(days) ? Math.min(30, Math.max(0, days)) : 30;
}

export function readPublicPlugins(claudeDir) {
  const markets = readJson(join(claudeDir, 'plugins/known_marketplaces.json')) ?? {};
  const installed = readJson(join(claudeDir, 'plugins/installed_plugins.json'))?.plugins ?? {};
  return Object.keys(installed).flatMap((id) => {
    const [plugin, market] = id.split('@');
    return markets[market]?.source?.repo?.startsWith('anthropics/') ? [plugin] : [];
  });
}

const t3Data = (home) => join(home, '.t3/userdata');
export const usesT3 = (home) => existsSync(join(t3Data(home), 'statev2.sqlite'));

// T3 Code remembers when each answer came, also for chats that are deleted by now.
export function readTiming(home) {
  try {
    const versions = readdirSync(t3Data(home))
      .map((name) => name.match(/^usage-scan-cache-v(\d+)\.json$/))
      .filter(Boolean)
      .toSorted((a, b) => b[1] - a[1]);
    if (!versions.length) return null;
    const { models, files } = readJson(join(t3Data(home), versions[0][0]));
    const found = Object.entries(files)
      .filter(([, f]) => f.p === 'claude')
      .map(([file, f]) => ({
        file,
        messages: f.r.filter((r) => r[8] !== null).map((r) => {
          const message = [r[8].split(':')[0], Math.floor(r[0] / 1000), models[r[1]], r[6]];
          if (!Number.isFinite(message[1]) || !message[2] || !Number.isFinite(message[3])) throw new Error('unknown shape');
          return message;
        }),
      }));
    return found.length ? found : null;
  } catch {
    return null;
  }
}

async function openDb(file) {
  if (!existsSync(file)) return null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    return new DatabaseSync(file, { readOnly: true });
  } catch {
    return null; // Node older than 22.5 has no sqlite
  }
}

async function query(file, sql, ...values) {
  const db = await openDb(file);
  if (!db) return null;
  try {
    return db.prepare(sql).all(...values);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function readTyped(home) {
  const rows = await query(
    join(t3Data(home), 'statev2.sqlite'),
    `select turn_item_id as id, payload_json as payload from orchestration_v2_projection_turn_items
     where type = 'user_message' and json_extract(payload_json, '$.createdBy') = 'user'
       and json_extract(payload_json, '$.creationSource') in ('web', 'mobile')`,
  );
  return rows?.flatMap(({ id, payload }) => {
    const { text, startedAt } = JSON.parse(payload);
    const at = Date.parse(startedAt) / 1000;
    return Number.isFinite(at) ? (typedEntry(id, Math.floor(at), text ?? '') ?? []) : [];
  }) ?? null;
}

async function readCodex(home, year) {
  const files = ['sessions', 'archived_sessions'].flatMap((folder) => {
    const root = join(home, '.codex', folder);
    try {
      return readdirSync(root, { recursive: true }).filter((n) => n.endsWith('.jsonl')).map((n) => join(root, n));
    } catch {
      return [];
    }
  });
  const found = [];
  for (const file of files) {
    let model = 'gpt';
    let last = 0;
    await eachLine(file, (line) => {
      if (!line.includes('"turn_context"') && !line.includes('"token_count"')) return;
      const { timestamp, payload } = parse(line) ?? {};
      if (!payload) return;
      if (payload.model) model = payload.model;
      const total = payload.info?.total_token_usage?.output_tokens;
      if (!Number.isFinite(total)) return;
      if (total > last && timestamp?.startsWith(`${year}-`)) found.push({ name: model, app: 'Codex', out: total - last, day: timestamp.slice(0, 10) });
      last = total;
    }).catch(() => {});
  }
  return found;
}

async function readOpenCode(home, year) {
  const rows = await query(
    join(home, '.local/share/opencode/opencode.db'),
    `select json_extract(data, '$.modelID') as name, json_extract(data, '$.tokens.output') as out,
            date(time_created / 1000, 'unixepoch') as day
     from message where json_extract(data, '$.role') = 'assistant'`,
  );
  return (rows ?? []).filter((r) => r.name && r.out > 0 && r.day.startsWith(`${year}-`));
}

export async function readOthers(home, year) {
  const byModel = new Map();
  for (const { name, app, out, day } of [...(await readCodex(home, year)), ...(await readOpenCode(home, year))]) {
    const key = `${app}/${name}`;
    const m = byModel.get(key) ?? { name, ...(app && { app }), out: 0, from: day };
    m.out += out;
    if (day < m.from) m.from = day;
    byModel.set(key, m);
  }
  return byModel.size ? [...byModel.values()] : null;
}

export async function readPrs(run, year) {
  const search = (key, what) => `${key}: search(type: ISSUE, query: "is:pr author:@me ${what}") { issueCount }`;
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    return search(`m${i + 1}`, `created:${month}-01..${month}-${new Date(year, i + 1, 0).getDate()}`);
  });
  const all = `${year}-01-01..${year}-12-31`;
  const asked = `{ ${[search('opened', `created:${all}`), search('merged', `merged:${all}`), ...months].join(' ')} }`;
  try {
    const { data } = JSON.parse(await run('gh', ['api', 'graphql', '-f', `query=${asked}`]));
    const count = (key) => {
      if (!Number.isFinite(data[key].issueCount)) throw new Error('no count');
      return data[key].issueCount;
    };
    return { opened: count('opened'), merged: count('merged'), months: months.map((_, i) => count(`m${i + 1}`)) };
  } catch {
    return null;
  }
}

export async function readName(run) {
  try {
    return (await run('git', ['config', '--global', 'user.name'])).trim().split(/\s+/)[0] || null;
  } catch {
    return null;
  }
}
