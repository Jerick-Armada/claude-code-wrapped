import { clock, count, day, duration } from './format.mjs';
import { dayOf } from './stats.mjs';

const MAX_NAME = 28;
const MAX_LINE = 60;
export const LINES = ['chats', 'days', 'tools', 'topics', 'skills', 'models', 'helpers', 'peak', 'hours', 'longest', 'prs', 'temper'];

// Words that say nothing about who the work is for, though folders and branches use them.
const GENERAL = new Set(
  ('app apps api web site website websites backend frontend server servers client docs doc test tests code coding src main master dev '
  + 'staging tools tool scripts mobile database data desktop downloads documents projects project work worktrees scratch users home '
  + 'claude codex github agent agents skill skills plugin plugins game games shop store phone cloud review reviews research design '
  + 'system library build fix feat feature chore the and for with report reports photo photos picture pictures image images video videos '
  + 'music book books calendar schedule form forms page pages job jobs task tasks customer customers user order orders payment payments '
  + 'invoice invoices bill bills team teams people public private admin settings config configuration service services worker workers '
  + 'infra infrastructure security finance marketing sales email emails mail chat chats message messages maps dashboard dashboards '
  + 'analytics charts model models training learning components features rules plan plans spec specs steps practice laptop production '
  + 'release releases deploy deploys trial start next time files folder folders import export sync search blog news recipes notes '
  + 'get there one two three only out stop win wins big fast free half size wait count run runs card cards turn turns check checks audit '
  + 'board boards core copy draft drafts fork general goal goals guard head history hub join kit lab lane lesson lessons life link links '
  + 'live load log logs machine merge monitor notebook number numbers package packages point points proof prototype push record records '
  + 'role roles room rule screen screens sheet sheets shot shots speed summary tab tabs template templates watch watcher week weekly '
  + 'attention break breaks critical comment comments commit controls domain footer fresh module modules native node react storage token '
  + 'tokens update updates setup context contexts architecture compliance integration integrations migration migrations product products '
  + 'schema secret secrets scaling hook hooks settled small new old src lib libs api apis tmp var aws ios pdf css you know thing things '
  + 'a an it its this that these those he she they we our your their his her my me him them us who what when where why how which not no '
  + 'yes all any some every each more most less least much many few lot lots other another same such own both either than then so as at by '
  + 'to of in on off up down into onto over under about after before again still never always ever once twice also even just very too back '
  + 'is are was were be been being am do does did done will would can could should may might must have has had having make makes made making '
  + 'keep keeps kept say says said go goes going went gone come comes came take takes took let lets got give gives gave want wants need '
  + 'needs see sees saw seen look looks show shows find finds use uses used ask asks asked tell tells told try tries tried first last '
  + 'second third day days night nights month months year years hour hours minute minutes today now later soon early late morning lunch '
  + 'dinner coffee sleep rest good better best bad worse worst great nice kind real right wrong left long short high low open opens close '
  + 'closed full empty whole part parts way ways hand hands head heads eye eyes name names word words line lines fixes fixed bug bugs '
  + 'merged merges reviewer reviewers helper helpers boss bosses doubt opinion office person thanks please hello world party '
  + 'browser windows android layout preview checkout contacts permits crews coverage measure expected libraries').split(' '),
);

export function blanks(stats) {
  const { chats, days, tools, helpers, peak, hours, longest, prs, models, temper } = stats;
  const peakAt = peak && peak.minute * 60;
  return Object.fromEntries(Object.entries({
    chats: chats && count(chats.count),
    activeDays: days && count(days.active.length),
    streak: days && count(days.streak),
    tools: tools && count(tools.count),
    topDay: tools && day(tools.topDay),
    topDayTools: tools && count(tools.topDayCount),
    helpers: helpers && count(helpers.count),
    peak: peak && count(peak.count),
    peakTime: peak && `${day(dayOf(peakAt))} at ${clock(peakAt)}`,
    agentHours: hours && count(Math.round(hours.agent)),
    agentDays: hours && hours.agent >= 48 && count(Math.floor(hours.agent / 24)),
    longest: longest && duration(longest.minutes),
    longestDay: longest && day(dayOf(longest.start)),
    longestFrom: longest && clock(longest.start),
    longestTo: longest && clock(longest.end),
    prs: prs && count(prs.opened),
    merged: prs && count(prs.merged),
    topModel: models && models.items[0].name,
    curses: temper && count(temper.curses),
    blames: temper && count(temper.blames),
  }).filter(([, v]) => v));
}

const BLANK = /\{\s*(\w*)\s*\}/g;
const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Finds a name in a text however it is written: "acme-portal", "Acme Portal", "acmeportal".
function finder(names) {
  const known = new Set(names);
  const longest = Math.max(0, ...names.map((n) => n.length));
  return (text) => {
    const words = wordsOf(text);
    for (let i = 0; i < words.length; i++) {
      let run = '';
      for (let j = i; j < words.length && run.length <= longest; j++) if (known.has(run += words[j])) return words.slice(i, j + 1).join(' ');
    }
    return null;
  };
}

function nameFinders({ blocked, doubtful }) {
  const names = blocked.map(wordsOf).filter((parts) => parts.join('').length > 2);
  const everyday = (parts) => parts.every((p) => GENERAL.has(p));
  const join = (list) => list.map((parts) => parts.join(''));
  return {
    privateIn: finder(join(names.filter((parts) => !everyday(parts)))),
    doubtIn: finder([
      ...join(names.filter((parts) => parts.length > 1 && everyday(parts))),
      ...join(doubtful.map(wordsOf).filter((parts) => !everyday(parts))),
    ]),
  };
}

export function checkWords(input, stats) {
  const problems = [];
  const known = blanks(stats);
  const doubts = [];
  const { privateIn, doubtIn } = nameFinders(stats);
  const w = input && typeof input === 'object' ? input : {};

  const check = (label, text, max, { digits, temper = false }) => {
    if (typeof text !== 'string' || !text.trim()) {
      problems.push(`${label} is missing.`);
      return '';
    }
    for (const [blank, key] of text.matchAll(BLANK)) {
      if (!Object.hasOwn(known, key)) problems.push(`${label} uses ${blank}, which has no value here.`);
      else if (!temper && /^(curses|blames)$/.test(key)) problems.push(`${label} uses ${blank}, which belongs only on the temper card.`);
    }
    const own = text.replace(BLANK, ' | ');
    if (/[{}]/.test(own)) problems.push(`${label} has a { or } that is not part of a blank.`);
    if ((digits ? /\d[\d.,]*\d/ : /\d/).test(own)) problems.push(`${label} has a number in it. Use a blank like {chats} instead.`);
    const filled = text.trim().replace(BLANK, (blank, key) => known[key] ?? blank);
    if (filled.length > max) problems.push(`${label} is longer than ${max} characters.`);
    const found = privateIn(own);
    if (found) problems.push(`${label} uses "${found}", one of this person's folder, project or branch names. Say what kind of thing it is instead.`);
    const doubt = !found && doubtIn(own);
    if (doubt) doubts.push(`${label} uses "${doubt}".`);
    return filled;
  };

  const title = check('title', w.title, MAX_NAME, { digits: true });
  const why = check('why', w.why, MAX_LINE, { digits: false });

  const lines = {};
  for (const [key, text] of Object.entries(w.lines ?? {})) {
    if (LINES.includes(key)) lines[key] = check(`line "${key}"`, text, MAX_LINE, { digits: false, temper: key === 'temper' });
    else problems.push(`There is no card called "${key}".`);
  }

  const ids = new Set(stats.titles.map((t) => t.id));
  const used = new Set();
  const topics = (Array.isArray(w.topics) ? w.topics : []).map((topic, i) => {
    const label = `topic ${i + 1}`;
    const name = check(label, topic?.name, MAX_NAME, { digits: true });
    const own = Array.isArray(topic?.ids) ? topic.ids : [];
    for (const id of own) {
      if (!ids.has(id)) problems.push(`${label} has chat ${id}, which does not exist.`);
      else if (used.has(id)) problems.push(`${label} has chat ${id}, which is already in another topic.`);
      used.add(id);
    }
    return { name, share: Math.round((own.length / Math.max(1, ids.size)) * 100) };
  });
  if (ids.size && !topics.length) problems.push('topics are missing.');

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    doubts,
    words: {
      title, why, lines: { ...plainWords(stats).lines, ...lines },
      topics: topics.filter((t) => t.share > 0).toSorted((a, b) => b.share - a.share).slice(0, 5),
    },
  };
}

// Used when Claude's words are missing or refused.
export function plainWords(stats) {
  const { days, peak, prs, temper, tools, hours } = stats;
  const b = blanks(stats);
  const [title, why] = peak?.count >= 5 ? ['The Orchestrator', `You had ${b.peak} agents working at once.`]
    : days?.streak >= 14 ? ['The Daily Driver', `You came back ${b.streak} days in a row.`]
    : prs?.opened >= 100 ? ['The Shipper', `You opened ${b.prs} PRs.`]
    : ['The Builder', 'You made things with Claude Code.'];
  const lines = {
    chats: 'Here is every one.',
    days: 'You kept coming back.',
    topics: 'What your chats were about.',
    skills: 'The ones you kept using.',
    models: 'It did most of the writing.',
    helpers: 'You did not work alone.',
    peak: 'That is a full room.',
    longest: 'No coffee break.',
    prs: 'Somebody had to review those.',
    ...(tools && { tools: `${b.topDay} was your busiest day.` }),
    ...(hours && { hours: b.agentDays ? `That is ${b.agentDays} full days of work.` : 'All of it while you did something else.' }),
    ...(temper && { temper: temper.curses + temper.blames ? 'Claude forgives you.' : 'Not one bad word. Claude noticed.' }),
  };
  return { title, why, topics: [], lines };
}
