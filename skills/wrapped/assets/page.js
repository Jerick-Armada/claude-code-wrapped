const cards = [...document.querySelectorAll('.card')];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let at = 0;

// Big numbers are drawn from squares, 5 wide and 7 high.
const DIGITS = {
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00110 01000 10000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '01110 10000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00001 01110',
  ',': '0 0 0 0 0 1 1',
};
function squares(text) {
  let x = 0;
  let path = '';
  for (const ch of text) {
    const rows = DIGITS[ch].split(' ');
    rows.forEach((row, y) => [...row].forEach((bit, i) => { if (bit === '1') path += `M${x + i} ${y}h.88v.88h-.88z`; }));
    x += rows[0].length + 1;
  }
  return { path, width: x - 1 };
}
function drawNumber(el, value) {
  const text = (n) => (el.dataset.plain ? String(n) : n.toLocaleString('en-US'));
  const width = Math.max(squares(text(Number(el.dataset.n))).width, 23);
  el.innerHTML = `<svg viewBox="0 0 ${width} 7" role="img" aria-label="${text(Number(el.dataset.n))}"><path d="${squares(text(value)).path}"/></svg>`;
}
function countUp(el) {
  const goal = Number(el.dataset.n);
  if (calm || el.dataset.plain) return drawNumber(el, goal);
  const start = performance.now();
  const run = (el.run = {});
  const step = (now) => {
    if (el.run !== run) return;
    const t = Math.min(1, Math.max(0, now - start) / 900);
    drawNumber(el, Math.round(goal * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function show(i) {
  at = Math.max(0, Math.min(cards.length - 1, i));
  cards.forEach((c, n) => {
    c.classList.toggle('on', n === at);
    c.classList.toggle('past', n < at);
    c.inert = n !== at;
  });
  document.body.style.setProperty('--bg', cards[at].style.getPropertyValue('--bg'));
  cards[at].querySelectorAll('.num').forEach(countUp);
}

document.querySelectorAll('.num').forEach((el) => drawNumber(el, Number(el.dataset.n)));
document.querySelector('.next').onclick = () => show(at + 1);
document.querySelector('.back').onclick = () => show(at - 1);
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') show(at + 1);
  if (e.key === 'ArrowLeft') show(at - 1);
});

let touch = null;
addEventListener('touchstart', (e) => { touch = e.touches[0].clientX; }, { passive: true });
addEventListener('touchend', (e) => {
  const moved = e.changedTouches[0].clientX - touch;
  if (Math.abs(moved) < 50) return;
  e.preventDefault(); // a swipe is not also a tap
  show(at + (moved < 0 ? 1 : -1));
}, { passive: false });

document.querySelectorAll('.months').forEach((el) => {
  const label = el.previousElementSibling;
  const before = label.textContent;
  el.onmouseover = (e) => { if (e.target.dataset.say) label.textContent = e.target.dataset.say; };
  el.onmouseleave = () => { label.textContent = before; };
});

async function savePicture() {
  const d = JSON.parse(document.getElementById('share-data').textContent);
  const W = 1080;
  const H = 1728;
  const side = 80;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = c.getContext('2d');
  const font = (weight, size) => { g.font = `${weight} ${size}px Archivo, sans-serif`; };
  await Promise.all([500, 600, 800].map((w) => document.fonts.load(`${w} 40px Archivo`)));

  const lines = (text) => {
    const out = [''];
    for (const word of text.split(' ')) {
      const longer = `${out.at(-1)} ${word}`.trim();
      if (out.at(-1) && g.measureText(longer).width > W - 2 * side) out.push(word);
      else out[out.length - 1] = longer;
    }
    return out;
  };

  g.fillStyle = '#f4f5f7';
  g.fillRect(0, 0, W, H);
  d.colors.forEach((color, i) => {
    g.fillStyle = color;
    g.fillRect(Math.floor((i * W) / d.colors.length), 0, Math.ceil(W / d.colors.length) + 1, 130);
  });
  g.fillStyle = '#14161c';
  g.textBaseline = 'top';
  let y = 215;
  font(600, 58);
  g.fillText(d.intro, side, y);
  y += 90;

  let size = 150;
  const fits = () => lines(d.title).length <= 2 && lines(d.title).every((l) => g.measureText(l).width <= W - 2 * side);
  g.fontStretch = 'expanded';
  for (font(800, size); !fits() && size > 60; font(800, size)) size -= 4;
  for (const line of lines(d.title)) { g.fillText(line, side, y); y += size * 1.04; }
  g.fontStretch = 'normal';
  y += 30;
  font(500, 50);
  for (const line of lines(d.why)) { g.fillText(line, side, y); y += 66; }

  const rowHeight = 100;
  y = H - 170 - d.rows.length * rowHeight;
  for (const [name, value] of d.rows) {
    g.fillRect(side, y - 26, W - 2 * side, 2);
    font(500, 52);
    g.fillText(name, side, y);
    font(800, 52);
    g.fillText(value, W - side - g.measureText(value).width, y);
    y += rowHeight;
  }
  size = 40;
  for (font(500, size); g.measureText(d.footer).width > W - 2 * side; font(500, size)) size -= 1;
  g.fillText(d.footer, side, H - 110);

  const link = document.createElement('a');
  link.download = d.file;
  link.href = c.toDataURL('image/png');
  link.click();
}
document.querySelector('.save').onclick = savePicture;

show(Math.max(0, Number(location.hash.slice(1)) - 1 || 0));
