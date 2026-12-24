import { relative, isAbsolute } from 'node:path';

const MINUTE = 60;
const RUN_GAP = 5; // minutes of silence that end a run
const PEAK_SIDE = 23; // minutes shown on each side of the peak
const MAX_TITLES = 350;
const BUILT_IN_SKILLS = new Set(['code-review', 'simplify', 'init', 'security-review', 'run', 'loop', 'schedule']);
const MILD_WORDS = new Set(['wtf', 'damn', 'goddamn', 'crap', 'stupid', 'idiot']);

const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (epochSec) => {
  const d = new Date(epochSec * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const utcDay = (day) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const nextDay = (day) => new Date((utcDay(day) + 1) * 86_400_000).toISOString().slice(0, 10);
const oneDecimal = (n) => Math.round(n * 10) / 10;
const add = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
const biggestFirst = (map) => [...map].toSorted((a, b) => b[1] - a[1]);

// In January people still want the year that just ended.
export function wrappedYear(now) {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

// Forked chats carry a copy of the old one. Each answer belongs to the oldest file that has it.
function ownAnswers(scans, timing, inYear) {
  const owner = new Map();
  const answers = new Map();
  for (const { file, messages } of [...scans, ...(timing ?? [])]) {
    for (const [id, at, model, out, end = at] of messages) {
      if (!inYear(at)) continue;
      if (!owner.has(id)) owner.set(id, file);
      if (owner.get(id) !== file) continue;
      const known = answers.get(id);
      if (known) {
        known.out = Math.max(known.out, out);
        known.times.push(at, end);
      } else answers.set(id, { file, at, model, out, times: [at, end] });
    }
  }
  return [...answers.values()];
}

function agentMinutes(answers) {
  const byAgent = new Map();
  for (const { file, times } of answers) {
    if (!byAgent.has(file)) byAgent.set(file, new Set());
    for (const at of times) byAgent.get(file).add(Math.floor(at / MINUTE));
  }
  return [...byAgent.values()].map((s) => [...s].toSorted((a, b) => a - b));
}

function teamwork(agents, from) {
  if (!agents.length) return { hours: null, peak: null, longest: null };
  const busy = new Map();
  let longest = { minutes: 0 };
  for (const minutes of agents) {
    let start = minutes[0];
    minutes.forEach((m, i) => {
      add(busy, m);
      if (i && m - minutes[i - 1] > RUN_GAP) start = m;
      if (m - start > longest.minutes) longest = { minutes: m - start, start: start * MINUTE, end: m * MINUTE };
    });
  }
  const total = agents.reduce((n, m) => n + m.length, 0);
  let minute;
  let count = 0;
  for (const [m, n] of busy) if (n > count || (n === count && m < minute)) [minute, count] = [m, n];

  const rows = agents
    .filter((m) => m.includes(minute))
    .map((m) => m.map((x) => x - minute + PEAK_SIDE).filter((x) => x >= 0 && x <= 2 * PEAK_SIDE))
    .toSorted((a, b) => a[0] - b[0] || b.length - a.length);

  return {
    hours: { agent: oneDecimal(total / 60), clock: oneDecimal(busy.size / 60), average: oneDecimal(total / busy.size), from },
    peak: count > 1 ? { count, minute, rows, from } : null,
    longest: longest.minutes ? longest : null,
  };
}

function modelName(id) {
  const model = id.split('/').at(-1).replace(/^.*anthropic\./, '');
  const m = model.replace(/\[.*/, '').match(/^claude-(?:([a-z]+)-(\d+)(?:-(\d{1,2}))?|(\d+)(?:-(\d{1,2}))?-([a-z]+))(?:-|$)/);
  if (m) {
    const [family, major, minor] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[4], m[5]];
    return `${family[0].toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`;
  }
  return model;
}

// Shares with one decimal that still add up to exactly 100.
export function shares(entries) {
  const total = entries.reduce((n, [, v]) => n + v, 0);
  const parts = entries.map(([name, v]) => ({ name, exact: (v / total) * 1000 }));
  let left = 1000 - parts.reduce((n, p) => n + Math.floor(p.exact), 0);
  const order = parts.toSorted((a, b) => (b.exact % 1) - (a.exact % 1));
  const extra = new Set(order.slice(0, left));
  return parts.map((p) => ({ name: p.name, share: (Math.floor(p.exact) + (extra.has(p) ? 1 : 0)) / 10 }));
}

function modelShares(answers, others, from) {
  const claude = new Map();
  for (const { model, out } of answers) if (model && out) add(claude, modelName(model), out);
  const all = [...claude.values(), ...(others ?? []).map((o) => o.out)].reduce((n, v) => n + v, 0);
  const rest = (others ?? []).filter((o) => o.out / all >= 0.0005); // less would show as 0.0%
  const total = [...claude.values(), ...rest.map((o) => o.out)].reduce((n, v) => n + v, 0);
  if (!total) return null;

  const named = new Map();
  const small = new Map();
  for (const [name, out] of claude) {
    if (out / total < 0.01 && claude.size > 1) add(small, 'Other Claude models', out);
    else add(named, name, out);
  }
  for (const { name, app, out } of rest) add(named, app === 'Codex' && name.startsWith('gpt') ? 'GPT, in Codex' : modelName(name), out);
  return {
    items: shares([...biggestFirst(named), ...small]).filter((i) => i.share > 0),
    from,
    othersFrom: rest.map((o) => o.from).filter(Boolean).toSorted()[0] ?? null,
  };
}

function streakOf(days) {
  let best = 0;
  let end = null;
  let run = 0;
  days.forEach((day, i) => {
    run = i && nextDay(days[i - 1]) === day ? run + 1 : 1;
    if (run > best) [best, end] = [run, day];
  });
  return [best, end];
}

function skillName(raw, publicPlugins) {
  if (!raw) return null;
  const [plugin, skill] = raw.includes(':') ? raw.split(':') : [null, raw];
  if (plugin ? !publicPlugins.includes(plugin) : !BUILT_IN_SKILLS.has(skill)) return null;
  const words = skill.replace(/-(?!driven)|_/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
}

const withStars = (word) => (MILD_WORDS.has(word) ? word : word[0] + '*'.repeat(word.length - 2) + word.at(-1));

function temperOf(typed) {
  if (!typed?.length) return null;
  const words = new Map();
  for (const t of typed) for (const w of t.curses) add(words, w);
  const top = biggestFirst(words)[0];
  return {
    curses: typed.reduce((n, t) => n + t.curses.length, 0),
    blames: typed.reduce((n, t) => n + t.blames, 0),
    favorite: top ? withStars(top[0]) : null,
    messages: typed.length,
    from: dayOf(Math.min(...typed.map((t) => t.epochSec))),
  };
}

const partsOf = (name) => name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const nameLike = (part) => part.length > 2 && !/^\d+$/.test(part);

// "acme-portal" also blocks "acme". Longer folder names and branch names are full of ordinary words, so their parts are only doubtful.
function privateNames(scans, home) {
  const blocked = new Set();
  const doubtful = new Set();
  for (const { cwds, branches } of scans) {
    for (const cwd of cwds) {
      const below = relative(home, cwd);
      const path = below.startsWith('..') || isAbsolute(below) ? cwd : below;
      for (const folder of path.split(/[\\/]/).filter(Boolean)) {
        const parts = partsOf(folder);
        blocked.add(folder);
        for (const part of parts.filter(nameLike)) (parts.length <= 4 ? blocked : doubtful).add(part);
      }
    }
    for (const branch of branches) {
      blocked.add(branch);
      for (const part of partsOf(branch).filter(nameLike)) doubtful.add(part);
    }
  }
  return { blocked: [...blocked], doubtful: [...doubtful] };
}

const uniqueBy = (list, key) => [...new Map(list.toReversed().map((x) => [key(x), x])).values()].toReversed();

export function buildStats({ scans, daily, timing, others, typed, prs, name, now, home, hasT3 = false, publicPlugins = [], keptDays = 30 }) {
  const year = wrappedYear(now);
  const inYear = (at) => new Date(at * 1000).getFullYear() === year;
  const lastDay = `${year}-12-31`;
  const today = dayOf(now.getTime() / 1000);
  const to = today < lastDay ? today : lastDay;

  const answers = ownAnswers(scans, timing, inYear);
  const answerDays = new Set(answers.map((a) => dayOf(a.at)));
  const firstAnswer = [...answerDays].toSorted()[0] ?? null;
  const tools = uniqueBy(scans.flatMap((s) => s.tools), (t) => t[0]).filter((t) => inYear(t[2]));

  // Claude Code's saved totals count a copied chat twice, so they are used only for days whose chats may be deleted by now.
  const beforeKept = dayOf(now.getTime() / 1000 - keptDays * 86_400);
  const lastSaved = daily && (daily.lastComputedDate < beforeKept ? daily.lastComputedDate : beforeKept);
  const saved = daily ? daily.dailyActivity.filter((d) => d.date.startsWith(`${year}-`) && d.date <= daily.lastComputedDate) : [];
  const totals = saved.filter((d) => d.date <= lastSaved);
  const covered = totals.length ? lastSaved : '';

  // Chats: each main file counts on the day of its first own answer.
  const chatStart = new Map();
  const main = new Set(scans.filter((s) => !s.sub).map((s) => s.file));
  for (const { file, at } of answers) if (main.has(file)) chatStart.set(file, Math.min(at, chatStart.get(file) ?? Infinity));
  const chatCount = totals.reduce((n, d) => n + (d.sessionCount ?? 0), 0)
    + [...chatStart.values()].filter((at) => dayOf(at) > covered).length;

  const toolDays = new Map(totals.filter((d) => d.toolCallCount).map((d) => [d.date, d.toolCallCount]));
  for (const [, , at] of tools) if (dayOf(at) > covered) add(toolDays, dayOf(at));
  const [topDay, topDayCount] = biggestFirst(toolDays)[0] ?? [];

  const active = [...new Set([...saved.map((d) => d.date), ...answerDays])].toSorted();
  const [streak, streakEnd] = streakOf(active);
  const from = active[0] ?? to;

  const helpers = tools.filter(([, tool]) => /^(Agent|Task)$|delegate_task$/.test(tool));
  const skills = new Map();
  for (const [, tool, , detail] of tools) {
    const skill = tool === 'Skill' && skillName(detail, publicPlugins);
    if (skill) add(skills, skill);
  }

  const scanned = new Set(scans.map((s) => s.file));
  const firstScanned = answers.filter((a) => scanned.has(a.file)).reduce((m, a) => Math.min(m, a.at), Infinity);
  // T3 Code marks what a person typed in its own record. Without that record the count would be wrong.
  const typedHere = hasT3 && !typed ? null : [...(typed ?? []), ...uniqueBy(scans.flatMap((s) => s.typed), (t) => t.id)];

  const titled = scans
    .filter((s) => s.title && chatStart.has(s.file))
    .toSorted((a, b) => chatStart.get(a.file) - chatStart.get(b.file));
  const step = Math.max(1, titled.length / MAX_TITLES);
  const titles = Array.from({ length: Math.min(MAX_TITLES, titled.length) }, (_, i) => ({ id: i + 1, title: titled[Math.floor(i * step)].title }));

  return {
    name, year, from, to,
    chats: chatCount ? { count: chatCount } : null,
    days: active.length ? { active, total: utcDay(to) - utcDay(from) + 1, streak, streakEnd } : null,
    tools: topDay ? { count: [...toolDays.values()].reduce((n, v) => n + v, 0), topDay, topDayCount } : null,
    skills: skills.size ? biggestFirst(skills).slice(0, 5).map(([skill, count]) => ({ name: skill, count })) : null,
    models: modelShares(answers, others, firstAnswer),
    helpers: helpers.length ? { count: helpers.length, from: dayOf(helpers.reduce((m, h) => Math.min(m, h[2]), firstScanned)) } : null,
    ...teamwork(agentMinutes(answers), firstAnswer),
    prs: prs?.opened ? prs : null,
    temper: temperOf(typedHere?.filter((t) => inYear(t.epochSec))),
    titles,
    ...privateNames(scans, home),
  };
}
