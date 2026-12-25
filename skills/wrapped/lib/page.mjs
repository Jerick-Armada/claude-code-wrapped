import { readFileSync } from 'node:fs';
import { clock, count, day, duration, month, plural } from './format.mjs';
import { dayOf } from './stats.mjs';

const asset = (name, encoding = 'utf8') => readFileSync(new URL(`../assets/${name}`, import.meta.url), encoding);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const COLORS = {
  opening: ['#2338d0', '#ffffff'], chats: ['#ffb521', '#2a1600'], days: ['#0c4a39', '#a9e5c6'], tools: ['#f2502f', '#210500'],
  topics: ['#8fe3c0', '#04301f'], skills: ['#9ad4ff', '#06263f'], models: ['#ffa3c7', '#4d0626'], helpers: ['#5b0f2e', '#ffc2d4'],
  peak: ['#14161c', '#ffffff'], hours: ['#d3ea4f', '#232b00'], longest: ['#007068', '#eafff6'], prs: ['#ff8f45', '#2b1000'],
  temper: ['#c9b6ff', '#1d0b4d'], share: ['#f4f5f7', '#14161c'],
};

const k = (text) => `<p class="k">${esc(text)}</p>`;
const p = (text, more = '') => `<p class="p ${more}">${esc(text)}</p>`;
const h = (text, more = '') => `<p class="h ${more}">${esc(text)}</p>`;
// A word of ten letters or more does not fit on one line in the larger size.
const nameSize = (text) => (text.length > 16 || /\S{10}/.test(text) ? 'long' : 'mid');
const num = (n) => `<div class="num" data-n="${Math.round(n)}"></div>`;
const end = (...parts) => `<div class="end">${parts.join('')}</div>`;
const list = (items, label) => {
  const top = Math.max(...items.map((i) => i.value));
  return `<ol class="list">${items.map((i) => `<li><span>${esc(i.name)}</span><span>${esc(label(i.value))}</span><i style="--v:${(i.value / top) * 100}%"></i></li>`).join('')}</ol>`;
};

function chatSquares(n) {
  const wide = Math.max(12, Math.ceil(Math.sqrt(n)));
  let path = '';
  for (let i = 0; i < n; i++) path += `M${i % wide} ${Math.floor(i / wide)}h.68v.68h-.68z`;
  return `<div class="field"><svg viewBox="0 0 ${wide - 0.32} ${Math.ceil(n / wide)}" preserveAspectRatio="xMinYMax" role="img" aria-label="One square per chat"><path d="${path}"/></svg></div>`;
}

function calendar({ active, total, streak, streakEnd }) {
  const on = new Set(active);
  const first = Date.parse(`${active[0]}T00:00:00Z`);
  const last = Date.parse(`${streakEnd}T00:00:00Z`);
  const offset = (new Date(first).getUTCDay() + 6) % 7; // weeks start on Monday
  let cells = '';
  for (let i = 0; i < total; i++) {
    const time = first + i * 86_400_000;
    const inStreak = streak > 2 && time <= last && time > last - streak * 86_400_000;
    const cls = inStreak ? 's' : on.has(new Date(time).toISOString().slice(0, 10)) ? 'a' : '';
    cells += `<rect class="${cls}" x="${Math.floor((i + offset) / 7) * 10}" y="${((i + offset) % 7) * 10}" width="8.6" height="8.6" rx="1"/>`;
  }
  const weeks = Math.max(12, Math.ceil((total + offset) / 7));
  return `<svg class="days" viewBox="0 0 ${weeks * 10 - 1.4} 68.6" role="img" aria-label="Calendar of active days">${cells}</svg>`;
}

function score({ rows }) {
  const cells = rows.map((row, y) => row.map((x) => `<rect${x === 23 ? ' class="now"' : ''} x="${x}" y="${y}" width=".84" height=".7"/>`).join('')).join('');
  const tall = Math.max(rows.length, 8);
  return `<svg class="score" viewBox="0 0 46.8 ${tall - 0.3}" preserveAspectRatio="none" style="max-height:46cqw" role="img" aria-label="One row per agent">${cells}</svg>`;
}

function months({ months: values }) {
  const top = Math.max(...values);
  const best = values.indexOf(top);
  const say = (v, i) => `${plural(v, 'PR')} in ${month(i)}`;
  return `${p(`${say(top, best)}, your biggest month`)}<div class="months">${values
    .map((v, i) => `<b class="${i === best ? 'top' : ''}" style="--v:${(v / top) * 100}%" data-say="${say(v, i)}"></b>`)
    .join('')}</div><div class="axis"><span>Jan</span><span>Dec</span></div>`;
}

function pace(perDay) {
  const seconds = 86_400 / perDay;
  return seconds <= 60 ? ` That is one every ${seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds)} seconds, all day and all night.` : '';
}

function shareRows({ peak, helpers, hours, prs, tools, models, chats, days }) {
  return [
    peak && ['Agents at once', count(peak.count)],
    helpers && ['Helpers sent', count(helpers.count)],
    hours && hours.agent >= 1 && [peak ? 'Agent hours' : 'Hours of work', count(Math.round(hours.agent))],
    prs && ['PRs opened', count(prs.opened)],
    tools && ['Tool runs', count(tools.count)],
    models && ['Favorite model', models.items[0].name],
    chats && ['Chats', count(chats.count)],
    days && ['Active days', count(days.active.length)],
    days && ['Longest streak', plural(days.streak, 'day')],
  ].filter(Boolean).slice(0, 6);
}

function bodies(s, w) {
  const line = w.lines;
  const { chats, days, tools, skills, models, helpers, peak, hours, longest, prs, temper } = s;
  const span = s.from === s.to ? day(s.to) : `${day(s.from)} to ${day(s.to)}`;
  return {
    opening: `${k(s.name ? `${s.name}, this was your` : 'This was your')}<div class="num" data-plain="1" data-n="${s.year}"></div>${h('with Claude Code')}${end(p(span), p('Tap to start', 'gap hot start'))}`,
    chats: chats && `${k('You and Claude had')}${num(chats.count)}${k(chats.count === 1 ? 'chat' : 'chats')}${p(line.chats)}${chatSquares(chats.count)}`,
    days: days && `${k('You showed up')}${num(days.active.length)}${k(`${days.active.length === 1 ? 'day' : 'days'} out of ${count(days.total)}`)}${end(calendar(days), days.streak > 2 ? p(`The yellow part is ${days.streak} days in a row.`, 'gap hot') : '', p(line.days))}`,
    tools: tools && `${k('Claude ran a tool')}${num(tools.count)}${k(tools.count === 1 ? 'time for you' : 'times for you')}${end(h(line.tools), p(`${plural(tools.topDayCount, 'run')} on ${day(tools.topDay)}.${pace(tools.topDayCount)}`, 'gap'))}`,
    topics: w.topics.length && `${k('Your favorite topic is')}${h(w.topics[0].name, nameSize(w.topics[0].name))}${p(line.topics, 'gap')}${end(list(w.topics.map((t) => ({ name: t.name, value: t.share })), (v) => `${v}%`))}`,
    skills: skills && `${h(skills.length > 1 ? `Your top ${skills.length} skills` : 'Your top skill')}${p(line.skills, 'gap')}${end(list(skills.map((x, i) => ({ name: `${i + 1}. ${x.name}`, value: x.count })), count))}`,
    models: models && `${k('Your favorite model is')}${h(models.items[0].name, 'big')}${p(line.models, 'gap')}${end(
      list(models.items.map((m) => ({ name: m.name, value: m.share })), (v) => `${v}%`),
      p(`Share of everything they wrote${models.from ? `. Claude since ${day(models.from)}` : ''}${models.othersFrom ? `, the others since ${day(models.othersFrom)}` : ''}.`, 'small gap'))}`,
    helpers: helpers && `${k('To get it all done, you had')}${num(helpers.count)}${k(helpers.count === 1 ? 'helper sent out to do a job' : 'helpers sent out to do a job')}${end(h(line.helpers), p(`Counted since ${day(helpers.from)}. Some were sent by you, and some by your other agents.`, 'gap'))}`,
    peak: peak && `${k('At your peak you had')}${num(peak.count)}${k('agents working in the same minute')}${p(line.peak, 'gap')}${end(score(peak), `<p class="p gap">One row per agent. <span class="hot">The yellow line is ${day(dayOf(peak.minute * 60))}, ${clock(peak.minute * 60)}.</span></p>`)}`,
    hours: hours && hours.agent >= 1 && `${k(peak ? 'Your agents worked' : 'Claude worked for you')}${num(hours.agent)}${k(Math.round(hours.agent) === 1 ? 'hour in total' : 'hours in total')}${end(h(line.hours), p(`It took ${plural(Math.round(hours.clock), 'hour')} on the clock, since ${day(hours.from)}.${hours.average >= 1.5 ? ` On average, ${Math.round(hours.average)} agents were working at once.` : ''}`, 'gap'))}`,
    longest: longest?.minutes >= 10 && `${k('The longest run was')}${h(duration(longest.minutes).replace(/ minutes?$/, ' min'), 'big')}${end(h(line.longest), p(`One chat, ${day(dayOf(longest.start))}, from ${clock(longest.start)} to ${clock(longest.end)}. It never stopped for more than 5 minutes.`, 'gap'))}`,
    prs: prs && `${k('You opened')}${num(prs.opened)}${k(`${prs.opened === 1 ? 'PR' : 'PRs'} this year, and ${count(prs.merged)} got merged`)}${p(line.prs, 'gap')}${end(months(prs))}`,
    temper: temper && `${k('You cursed')}${num(temper.curses)}${k(temper.curses === 1 ? 'time' : 'times')}${temper.favorite ? p(`Favorite: “${temper.favorite}”`, 'gap') : ''}${end(k(`You blamed Claude ${plural(temper.blames, 'time')}`), h(line.temper, 'gap'), p(`Counted in ${plural(temper.messages, 'message')} you typed since ${day(temper.from)}.`, 'small gap'))}`,
  };
}

export function renderPage(stats, words) {
  const inside = Object.entries(bodies(stats, words)).filter(([, body]) => body);
  const colors = inside.map(([name]) => COLORS[name][0]);
  const rows = shareRows(stats);
  const intro = stats.name ? `${stats.name}, you are` : 'You are';
  const footer = `Claude Code Wrapped ${stats.year}`;
  inside.push(['share', `<div class="strip">${colors.map((c) => `<i style="background:${c}"></i>`).join('')}</div>${k(intro)}${h(words.title, nameSize(words.title))}${p(words.why, 'gap')}${end(
    `<dl>${rows.map(([name, value]) => `<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`,
    '<button class="save">Save as picture</button>')}`]);

  const cards = inside.map(([name, body], i) => {
    const [bg, ink] = COLORS[name];
    const bar = inside.map((_, n) => `<i${n <= i ? ' class="on"' : ''}></i>`).join('');
    return `<section class="card" data-card="${name}" aria-label="Card ${i + 1} of ${inside.length}" style="--bg:${bg};--ink:${ink};--hot:#ffcf3f;--off:#1d6350"><div class="in"><div class="bar">${bar}</div>${body}</div></section>`;
  });
  const share = { intro, title: words.title, why: words.why, rows, colors, footer: `${footer}, ${day(stats.from)} to ${day(stats.to)}`, file: `claude-code-wrapped-${stats.year}.png` };

  const parts = {
    TITLE: esc(footer), FONT: asset('archivo.woff2', 'base64'), CSS: asset('page.css'), JS: asset('page.js'),
    CARDS: cards.join('\n'), SHARE: JSON.stringify(share).replaceAll('<', '\\u003c'),
  };
  return asset('page.html').replace(/%%(\w+)%%/g, (_, key) => parts[key]);
}
