// FixtureSpacingCalculator: even spacing for connectors along a part, which takes which, and a drawing.
import { h } from '../lib/h.js';
import { CONNECTORS, DIRECTIONS, PARTS, CONNECTOR_SETTINGS, CONNECTOR_KEYS, connectorsInUse, spacing, measurement } from '../lib/scratch.js';
import { region } from './scratch-parts.js';

export function spacingApp(ctx) {
  const { changed } = ctx;
  const d = () => ctx.data;
  const set = (key, v) => { ctx.data = { ...ctx.data, [key]: v }; result.redraw(); changed(); };
  const size = (v) => measurement(parseFloat(v) || 0, d().unit);

  const textIn = (key, label, attrs) => h('label.field', label, h('input.input', { value: d()[key], autocomplete: 'off', ...attrs, oninput: (e) => set(key, e.target.value) }));
  const number = (key, label, attrs = {}) => textIn(key, label, { type: 'number', step: 'any', min: '0', inputmode: 'decimal', ...attrs });
  /** One from a list. A value from an older file that isn't in the list is kept. */
  const pick = (key, label, list, none) => {
    const cur = d()[key];
    const all = cur && !list.includes(cur) ? [cur, ...list] : list;
    return h('label.field', label, h('select.input', { onchange: (e) => set(key, e.target.value) }, none ? h('option', { value: '', selected: !cur }, none) : null, all.map((v) => h('option', { value: v, selected: v === cur }, v))));
  };
  const choose = (key, label, options) => h('label.field', label, h('select.input', { onchange: (e) => set(key, e.target.value) }, options.map(([v, l]) => h('option', { value: v, selected: v === d()[key] }, l))));
  const setting = (key, label) => pick(key, label, CONNECTOR_SETTINGS, 'Not set');
  const section = (title, ...fields) => h('section.card.pad', h('h2.section-title', title), h('div.spacing-fields', fields));

  const dot = (type) => h(`i.fix-dot.c${type}`, { 'aria-hidden': 'true' });

  const form = h('div.scratch-groups',
    section('Spacing',
      number('numFixtures', 'Number of fixtures', { inputmode: 'numeric', step: '1' }), choose('unit', 'Unit', [['in', 'Inches'], ['mm', 'Millimeters']]),
      number('firstGap', 'First gap (from edge)'), number('lastGap', 'Last gap (to edge)'),
      pick('direction', 'Direction', DIRECTIONS, 'Select direction'), choose('referencePart', 'Calculate spacing from', [['1', 'Part 1'], ['2', 'Part 2']])),
    section('Part 1', pick('part', 'Part 1', PARTS, 'Select part'), number('partLength', 'Part 1 length'),
      CONNECTOR_KEYS.map(([type, one], i) => [pick(type, `Connector type ${i + 1}`, CONNECTORS, 'None'), setting(one, `Connector ${i + 1} setting`)])),
    section('Part 2 (optional)', pick('part2', 'Part 2', PARTS, 'Select part'), number('part2Length', 'Part 2 length'),
      CONNECTOR_KEYS.map(([, , two], i) => setting(two, `Connector ${i + 1} setting`))));

  const result = region('div.scratch-groups', () => {
    const r = spacing(d());
    if (!r) return h('section.card.pad', h('h2.section-title', 'Result'), h('p.muted', { style: { margin: '6px 0 0' } }, 'Enter the number of fixtures (2 or more) and both gaps.'));
    const m = (v) => measurement(v, d().unit);
    return [
      h('section.card.pad.spacing-key', h('p.eyebrow', 'Spacing between fixtures'), h('div.val.num', m(r.gap)),
        h('p.muted', `Available length ${m(r.available)}, calculated from part ${r.from} (${m(r.length)}).`),
        r.standIn ? h('p.muted', 'Part 1 has no length yet, so this uses 100.') : null),
      h('section.card.pad', h('h2.section-title', 'Layout'), drawing(r, m), legend(r)),
      h('section.card.pad', h('h2.section-title', 'Fixture positions'), r.fixtures.map((f) => h('div.fix-row',
        h('span.num.muted', f.n),
        h('span', f.connector ? h('span', dot(f.type), f.connector) : 'Fixture',
          f.setting1 || f.setting2 ? h('span.sub.muted', [f.setting1 && `Part 1: ${f.setting1}`, f.setting2 && `Part 2: ${f.setting2}`].filter(Boolean).join(' · ')) : null),
        h('strong.num', m(f.at))))),
      details(m)];
  });

  function drawing(r, m) {
    const one = parseFloat(d().partLength) || r.length;
    const two = d().part2 ? parseFloat(d().part2Length) || 0 : 0;
    const max = Math.max(one, two);
    const pct = (v, of) => `${(v / of) * 100}%`;
    const bar = (n, name, length) => h('div.fix-part',
      h('div.fix-name', h('strong', name), h('span.num', m(length))),
      h('div.fix-bar', { style: { width: pct(length, max) } },
        r.from === n ? [h('i.fix-gap', { style: { left: 0, width: pct(r.first, length) } }), h('i.fix-gap', { style: { right: 0, width: pct(r.last, length) } })] : null,
        r.fixtures.filter((f) => f.at <= length || r.from === n).map((f) => h(`i.fix-mark.c${f.type}`, { style: { left: pct(f.at, length) } }, h('span.num', f.n)))));
    return h('div.fix-drawing', { role: 'img', 'aria-label': `${r.fixtures.length} fixtures, ${m(r.gap)} apart` }, bar(1, d().part || 'Part 1', one), two ? bar(2, d().part2, two) : null);
  }

  function legend(r) {
    const used = connectorsInUse(d());
    return h('div.fix-legend', used.map((t) => h('span', dot(t), `${d()[CONNECTOR_KEYS[t - 1][0]]}: ${r.fixtures.filter((f) => f.type === t).map((f) => f.n).join(', ')}`)), h('span', h('i.fix-dot.gap', { 'aria-hidden': 'true' }), 'First and last gap'));
  }

  function details(m) {
    const x = d();
    if (!x.connector && !x.direction && !x.part) return null;
    const one = parseFloat(x.partLength); const two = parseFloat(x.part2Length);
    const rows = [
      x.part && ['Part 1', `${x.part}${x.partLength ? ` (${size(x.partLength)})` : ''}`],
      ...CONNECTOR_KEYS.map(([type, s], i) => x[type] && [`Connector ${i + 1}`, [x[type], x[s]].filter(Boolean).join(', ')]),
      x.part2 && ['Part 2', `${x.part2}${x.part2Length ? ` (${size(x.part2Length)})` : ''}`],
      x.part2 && one && two && ['Offset', one === two ? 'None' : `${m(Math.abs(one - two))} (part ${one > two ? 1 : 2} extends below)`],
      x.direction && ['Direction', x.direction]].filter(Boolean);
    return h('section.card.pad', h('h2.section-title', 'Details'), rows.map(([k, v]) => h('div.kv', h('span.muted', k), h('span', v))));
  }

  const info = h('div.scratch-fields', textIn('partCombination', 'Part combination', { placeholder: 'e.g. Stile to Side' }));
  return { info, el: h(`div.scratch-spacing${spacing(d()) ? '.worked-out' : ''}`, form, result.el) };
}
