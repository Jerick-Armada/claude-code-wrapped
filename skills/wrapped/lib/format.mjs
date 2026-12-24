const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const count = (n) => n.toLocaleString('en-US');
export const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const month = (i) => MONTHS[i];

// '2026-12-23' -> 'December 23'
export const day = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}`;

export const clock = (epochSec) => {
  const d = new Date(epochSec * 1000);
  const minutes = d.getMinutes();
  return `${d.getHours() % 12 || 12}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''} ${d.getHours() < 12 ? 'am' : 'pm'}`;
};

export const duration = (minutes) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && plural(h, 'hour'), m && plural(m, 'minute')].filter(Boolean).join(' ');
};
