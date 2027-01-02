// FixtureSpacingCalculator: even spacing for connectors along a part, which takes which, and a drawing.
import { h } from '../lib/h.js';
import { CONNECTORS, DIRECTIONS, PARTS, CONNECTOR_SETTINGS, CONNECTOR_KEYS, connectorsInUse, spacing, measurement, partOffset, partEnds, partGaps } from '../lib/scratch.js';
import { region } from './scratch-parts.js';

export function spacingApp(ctx) {
  const { changed } = ctx;
  const d = () => ctx.data;
  const set = (key, v) => { ctx.data = { ...ctx.data, [key]: v }; if (['partLength', 'part2Length', 'part', 'part2', 'direction', 'unit'].includes(key)) offset.redraw(); result.redraw(); changed(); };
  const partName = (n) => (n === 1 ? d().part || 'Part 1' : d().part2 || 'Part 2');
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

  // Only asked when the two lengths differ.
  const offset = region('div', () => {
    const o = partOffset(d());
    if (!o) return null;
    const { first, second } = partEnds(d().direction);
    const hint = h('span.hint');
    const say = () => {
      const now = partOffset(d());
      hint.textContent = now.problem === 'over' ? `More than the ${size(now.extra)} there is.` : now.problem ? `Of the ${size(now.extra)} extra.` : `That leaves ${size(now.second)} ${second.where}.`;
      hint.classList.toggle('err', now.problem === 'over');
      amount.setAttribute('aria-invalid', String(now.problem === 'over'));
    };
    const amount = h('input.input', { type: 'number', step: 'any', min: '0', inputmode: 'decimal', 'data-k': 'offset-amount', value: d().offsetAmount, autocomplete: 'off', oninput: (e) => { set('offsetAmount', e.target.value); say(); } });
    if (o.side === 'both') say();
    return h('section.card.pad', h('h2.section-title', 'Offset'),
      h('p.muted', { style: { margin: '6px 0 0' } }, `${partName(o.longer)}: ${size(o.extra)} longer than ${partName(o.longer === 1 ? 2 : 1)}.`),
      h('div.spacing-fields.top',
        h('label.field', 'Extra length is', h('select.input', { 'data-k': 'offset-side', onchange: (e) => { set('offsetSide', e.target.value); offset.redraw(); } },
          [['first', first.label], ['second', second.label], ['both', 'Both']].map(([v, l]) => h('option', { value: v, selected: v === o.side }, l)))),
        o.side === 'both' ? h('label.field', `Amount ${first.where}`, amount, hint) : null));
  });

  const form = h('div.scratch-groups',
    section('Spacing',
      number('numFixtures', 'Number of fixtures', { inputmode: 'numeric', step: '1' }), choose('unit', 'Unit', [['in', 'Inches'], ['mm', 'Millimeters']]),
      number('firstGap', 'First gap (from edge)'), number('lastGap', 'Last gap (to edge)'),
      pick('direction', 'Direction', DIRECTIONS, 'Select direction'), choose('referencePart', 'Calculate spacing from', [['1', 'Part 1'], ['2', 'Part 2']])),
    section('Part 1', pick('part', 'Part 1', PARTS, 'Select part'), number('partLength', 'Part 1 length'),
      CONNECTOR_KEYS.map(([type, one], i) => [pick(type, `Connector type ${i + 1}`, CONNECTORS, 'None'), setting(one, `Connector ${i + 1} setting`)])),
    section('Part 2 (optional)', pick('part2', 'Part 2', PARTS, 'Select part'), number('part2Length', 'Part 2 length'),
      CONNECTOR_KEYS.map(([, , two], i) => setting(two, `Connector ${i + 1} setting`))), offset.el);

  const result = region('div.scratch-groups', () => {
    const r = spacing(d());
    if (!r) return h('section.card.pad', h('h2.section-title', 'Result'), h('p.muted', { style: { margin: '6px 0 0' } }, 'Enter the number of fixtures (2 or more) and both gaps.'));
    const m = (v) => measurement(v, d().unit);
    return [
      h('section.card.pad.spacing-key', h('p.eyebrow', 'Spacing between fixtures'), h('div.val.num', m(r.gap)),
        h('p.muted', `Available length ${m(r.available)}, calculated from part ${r.from} (${m(r.length)}).`),
        r.standIn ? h('p.muted', 'Part 1 has no length yet, so this uses 100.') : null),
      h('section.card.pad', h('h2.section-title', 'Layout'), drawing(r, m), legend(r), problem(r)),
      h('section.card.pad', h('h2.section-title', 'Fixture positions'), positionsNote(r), r.fixtures.map((f) => h('div.fix-row',
        h('span.num.muted', f.n),
        h('span', f.connector ? h('span', dot(f.type), f.connector) : 'Fixture',
          f.setting1 || f.setting2 ? h('span.sub.muted', [f.setting1 && `Part 1: ${f.setting1}`, f.setting2 && `Part 2: ${f.setting2}`].filter(Boolean).join(' · ')) : null),
        r.shift || f.misses ? h('span.fix-both', [1, 2].map((n) => h('span', h('span.muted', partName(n)), n !== r.from && f.misses ? h('span.fix-miss', 'Past the end') : h('strong.num', m(n === r.from ? f.at : f.other)))))
          : h('strong.num', m(f.at))))),
      details(m)];
  });

  /** What the numbers are measured from, once the two parts don't start together. */
  function positionsNote(r) {
    return r.shift ? h('p.muted', { style: { margin: '6px 0 10px', fontSize: '13.5px' } }, `Measured from the ${partEnds(d().direction).start.id} of each part.`) : null;
  }
  function problem(r) {
    return r.offset?.problem ? h('p.muted', { style: { margin: '12px 0 0' } }, `Enter the amount ${partEnds(d().direction).first.where} under Offset to see ${partName(r.from === 1 ? 2 : 1)}.`) : null;
  }

  function drawing(r, m) {
    const one = parseFloat(d().partLength) || r.length;
    const two = parseFloat(d().part2Length) || 0;
    const max = Math.max(one, two);
    const o = r.offset;
    const { start, finish } = partEnds(d().direction);
    const pct = (v, of) => `${(v / of) * 100}%`;
    const bar = (n, length) => {
      const gaps = partGaps(r, n);
      const place = { width: pct(length, max), marginLeft: o && !o.problem && o.longer !== n ? pct(o.start, max) : 0 };
      return h('div.fix-part',
        h('div.fix-name', h('strong', partName(n)), h('span.num', m(length))),
        h('div.fix-bar', { style: place },
          gaps && [h('i.fix-gap', { style: { left: 0, width: pct(gaps[0], length) } }), h('i.fix-gap', { style: { right: 0, width: pct(gaps[1], length) } })],
          r.fixtures.filter((f) => r.from === n || (f.other != null && !f.misses)).map((f) => h(`i.fix-mark.c${f.type}`, { style: { left: pct(r.from === n ? f.at : f.other, length) } }, h('span.num', f.n)))),
        gaps && h('div.fix-gaps.num', { style: place }, gaps.map((g) => h('span', m(g)))));
    };
    const shows = (n) => n === r.from || !o?.problem;
    const said = [1, two && 2].filter((n) => n && shows(n) && partGaps(r, n)).map((n) => `${partName(n)}: first gap ${partGaps(r, n).map(m).join(', last gap ')}`);
    return h('div.fix-drawing', { role: 'img', 'aria-label': [`${r.fixtures.length} fixtures, ${m(r.gap)} apart`, ...said].join('. ') },
      h('div.fix-ends', h('span', start.id), h('span', finish.id)),
      shows(1) ? bar(1, one) : null, two && shows(2) ? bar(2, two) : null);
  }

  function legend(r) {
    const used = connectorsInUse(d());
    return h('div.fix-legend', used.map((t) => h('span', dot(t), `${d()[CONNECTOR_KEYS[t - 1][0]]}: ${r.fixtures.filter((f) => f.type === t).map((f) => f.n).join(', ')}`)), h('span', h('i.fix-dot.gap', { 'aria-hidden': 'true' }), 'First and last gap'));
  }

  function offsetText(m) {
    const o = partOffset(d());
    if (!o) return 'None';
    if (o.problem) return 'Not entered yet';
    const { first, second } = partEnds(d().direction);
    const at = [o.first && `${m(o.first)} ${first.where}`, o.second && `${m(o.second)} ${second.where}`].filter(Boolean).join(', ');
    return `${partName(o.longer)}: ${at}`;
  }

  function details(m) {
    const x = d();
    if (!x.connector && !x.direction && !x.part) return null;
    const one = parseFloat(x.partLength); const two = parseFloat(x.part2Length);
    const rows = [
      x.part && ['Part 1', `${x.part}${x.partLength ? ` (${size(x.partLength)})` : ''}`],
      ...CONNECTOR_KEYS.map(([type, s], i) => x[type] && [`Connector ${i + 1}`, [x[type], x[s]].filter(Boolean).join(', ')]),
      x.part2 && ['Part 2', `${x.part2}${x.part2Length ? ` (${size(x.part2Length)})` : ''}`],
      one && two && ['Offset', offsetText(m)],
      x.direction && ['Direction', x.direction]].filter(Boolean);
    return h('section.card.pad', h('h2.section-title', 'Details'), rows.map(([k, v]) => h('div.kv', h('span.muted', k), h('span', v))));
  }

  const info = h('div.scratch-fields', textIn('partCombination', 'Part combination', { placeholder: 'e.g. Stile to Side' }));
  return { info, el: h(`div.scratch-spacing${spacing(d()) ? '.worked-out' : ''}`, form, result.el) };
}
