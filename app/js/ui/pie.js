// A pie chart with its figures listed beside it. Every number is in the list, so the picture is never
// the only way to read it; pointing at (or tabbing to) a slice lights up its row, and the other way round.
import { h } from '../lib/h.js';
import { hours } from '../lib/format.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
export const share = (n, total) => { const p = total ? (n / total) * 100 : 0; return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`; };

/** rows: [{ name, minutes, color, parts: [{ name, minutes }] }]; label says what the pie shows. */
export function pie(rows, { label }) {
  const total = rows.reduce((n, r) => n + r.minutes, 0);
  const wrap = h('div.pie-wrap');
  const pic = svg('svg', { viewBox: '-100 -100 200 200', role: 'group', 'aria-label': label });
  const keys = []; const slices = [];
  const light = (i) => {
    slices.forEach((s, j) => s.classList.toggle('hot', j === i));
    keys.forEach((k, j) => k.classList.toggle('hot', j === i));
    pic.classList.toggle('dim', i != null);
  };
  const on = (el, i) => {
    el.addEventListener('pointerenter', () => light(i)); el.addEventListener('pointerleave', () => light(null));
    el.addEventListener('focus', () => light(i)); el.addEventListener('blur', () => light(null));
  };
  let at = 0;
  const point = (f, r = 96) => `${(Math.sin(f * 2 * Math.PI) * r).toFixed(2)} ${(-Math.cos(f * 2 * Math.PI) * r).toFixed(2)}`;
  rows.forEach((r, i) => {
    const f = r.minutes / total;
    const d = f > 0.9999 ? 'M0 -96A96 96 0 1 1 -0.01 -96Z' : `M0 0L${point(at)}A96 96 0 ${f > 0.5 ? 1 : 0} 1 ${point(at + f)}Z`;
    const text = `${r.name}: ${hours(r.minutes)} h, ${share(r.minutes, total)}`;
    const s = svg('path', { d, fill: r.color, tabindex: 0, role: 'img', 'aria-label': text });
    const tip = svg('title', {}); tip.textContent = text; s.append(tip);
    on(s, i); slices.push(s); pic.append(s);
    at += f;
    const k = h('div.pie-row', h('i', { style: { background: r.color } }), h('span', r.name), h('span.num.muted', `${hours(r.minutes)} h`), h('span.num', share(r.minutes, total)));
    on(k, i); keys.push(k);
  });
  wrap.append(pic, h('div.pie-key', rows.map((r, i) => [keys[i], (r.parts || []).map((p) => h('div.pie-part', h('span', p.name), h('span.num', `${hours(p.minutes)} h`)))])));
  return wrap;
}
