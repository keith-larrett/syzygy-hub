// ScratchPad: the maths and file formats of FixtureSpacingCalculator, CutListTracker and LumberTracker.
// Pure functions, tested in tests/scratch.test.js.
//
// A saved file is a scratchFiles doc: { app, name, clientId, jobId, data }. `data` has the shape of the
// .json files the three apps downloaded before they moved in here, so those import as they are, and a
// copy downloaded from the Hub still opens in the old apps.

export const APPS = [
  { id: 'spacing', label: 'FixtureSpacingCalculator', one: 'layout' },
  { id: 'cutlist', label: 'CutListTracker', one: 'cut list' },
  { id: 'lumber', label: 'LumberTracker', one: 'lumber list' },
];
export const appOf = (id) => APPS.find((a) => a.id === id) || null;

const text = (v) => (v == null ? '' : String(v));
const count = (v) => Math.max(0, parseInt(v, 10) || 0);
const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

// ---------- Lengths ----------
/** A length as typed: 5, 4.75, 3/4, "39 7/16", with or without an inch mark. Blank is 0, unreadable NaN. */
export function parseLength(v) {
  const s = text(v).replace(/["”″]|\b(in|inch|inches)\b\.?/gi, '').trim();
  if (!s) return 0;
  const m = s.match(/^(\d+(?:\.\d*)?|\.\d+)?(?:(?:^|\s+|\s*-\s*)(\d+)\s*\/\s*(\d+))?$/);
  if (!m || (m[1] == null && m[2] == null) || (m[3] != null && !Number(m[3]))) return NaN;
  return Number(m[1] || 0) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

/** 39.4375 -> "39 7/16". A length that isn't on a sixteenth is given to three decimals. */
export function toFraction(decimal) {
  const near = Math.round(decimal * 16);
  if (Math.abs(decimal - near / 16) >= 0.01) return decimal.toFixed(3);
  return sixteenths(near);
}
function sixteenths(n) {
  const whole = Math.floor(n / 16);
  let a = n - whole * 16; let b = 16;
  if (!a) return String(whole);
  while (a % 2 === 0) { a /= 2; b /= 2; }
  return `${whole ? `${whole} ` : ''}${a}/${b}`;
}

// ---------- LumberTracker ----------
export const THICKNESSES = [['4/4', '4/4 (1")', 1], ['5/4', '5/4 (1¼")', 1.25], ['6/4', '6/4 (1½")', 1.5], ['8/4', '8/4 (2")', 2]];
export function boardFeet(thickness, width, length) {
  const inches = THICKNESSES.find(([id]) => id === thickness)?.[2] ?? 1;
  const bf = (inches * Number(width) * Number(length)) / 144;
  return Number.isFinite(bf) ? bf : 0;
}
export function makeBoard({ id, thickness, width, length, quantity = 1 }) {
  const bf = boardFeet(thickness, width, length);
  return { id, thickness, width, length, quantity, boardFeet: bf, totalBoardFeet: bf * quantity };
}
export function makeReturn({ id, thickness, width, length }) {
  return { id, thickness, width, length, boardFeet: boardFeet(thickness, width, length) };
}
export function lumberTotals(data) {
  const used = data.boards.reduce((s, b) => s + b.totalBoardFeet, 0);
  const returned = data.stockReturns.reduce((s, r) => s + r.boardFeet, 0);
  const net = used - returned;
  return { used, returned, net, total: net * (1 + (Number(data.project.wastePercentage) || 0) / 100) };
}

// ---------- CutListTracker ----------
/** A part's size to cut it to first: the finished size plus the oversize. */
export function roughSize(item, info) {
  const n = (v) => parseLength(v) || 0;
  return { width: n(item.width) + n(info.oversizeWidth), length: n(item.length) + n(info.oversizeLength) };
}
/** Pieces cut, never below 0. No more can be finalized than are cut. More than needed are extras. */
export function setCut(item, n) {
  const cut = Math.max(0, n);
  return { ...item, cut, finalized: Math.min(item.finalized, cut) };
}
export const setFinalized = (item, n) => ({ ...item, finalized: Math.min(Math.max(0, n), item.cut) });
/** Needing fewer pieces than before caps what's counted as cut. Any other edit leaves the counts alone. */
export function editItem(item, { thickness, width, length, quantity, description }) {
  const next = { ...item, thickness, width, length, quantity, description };
  return quantity < item.quantity ? setCut(next, Math.min(item.cut, quantity)) : next;
}
export function cutProgress(data) {
  const t = { needed: 0, cut: 0, finalized: 0, extra: 0 };
  for (const i of data.cutList) {
    t.needed += i.quantity;
    t.cut += Math.min(i.cut, i.quantity);
    t.finalized += Math.min(i.finalized, i.quantity);
    t.extra += Math.max(0, i.cut - i.quantity);
  }
  return t;
}

// ---------- FixtureSpacingCalculator ----------
export const CONNECTORS = ['Biscuit #ten', 'Biscuit #twenty', 'Biscuit #zero', 'Clamex', 'Divario', 'Domino', 'Pilot hole', 'Pocket Screw', 'Tenso'];
export const DIRECTIONS = ['Back to front', 'Bottom to Top', 'Front to back', 'Left to right', 'Right to left', 'Top to bottom'];
export const PARTS = ['Back', 'Bottom', 'Deck', 'End panel', 'Fixed Shelf', 'Front', 'Partitions', 'Rails', 'Shelf', 'Sides', 'Stiles', 'Stretcher', 'Toekick', 'Top', 'Top front stretchers', 'TV back panel'];
export const CONNECTOR_SETTINGS = ['N/A', 'plus 0.5mm', 'plus shim', 'Standard'];
const SPACING_KEYS = ['projectName', 'partCombination', 'firstGap', 'lastGap', 'numFixtures', 'unit', 'referencePart', 'part', 'partLength',
  'connector', 'connectorSetting', 'connector2', 'connector2Setting', 'connector3', 'connector3Setting',
  'part2', 'part2Length', 'part2ConnectorSetting', 'part2Connector2Setting', 'part2Connector3Setting', 'direction', 'offsetSide', 'offsetAmount'];
/** The fields of connector 1, 2 and 3: [type, its setting on part 1, its setting on part 2]. */
export const CONNECTOR_KEYS = [['connector', 'connectorSetting', 'part2ConnectorSetting'], ['connector2', 'connector2Setting', 'part2Connector2Setting'], ['connector3', 'connector3Setting', 'part2Connector3Setting']];

/** 12.875 -> 12 7/8", to the nearest sixteenth; millimetres to two decimals. */
export function measurement(value, unit) {
  if (unit !== 'in') return `${value.toFixed(2)} ${unit}`;
  const n = Math.round(Math.abs(value) * 16);
  return `${value < 0 && n ? '-' : ''}${sixteenths(n)}"`;
}

/** Which connectors are in use: they take turns along the part. Connector 3 needs a connector 2. */
export function connectorsInUse(d) {
  if (!d.connector) return [];
  if (!d.connector2) return [1];
  return d.connector3 ? [1, 2, 3] : [1, 2];
}

const ENDS = { top: ['bottom', 'above', 'Above'], bottom: ['top', 'below', 'Below'], left: ['right', 'on the left', 'Left'], right: ['left', 'on the right', 'Right'], back: ['front', 'at the back', 'Back'], front: ['back', 'at the front', 'Front'] };
const FIRST = new Set(['top', 'left', 'back']);
/** The ends of a part, named for the direction it's measured in: "Bottom to Top" starts at the bottom. */
export function partEnds(direction) {
  const start = Object.keys(ENDS).find((e) => text(direction).toLowerCase().startsWith(e)) || 'top';
  const end = (id) => ({ id, where: ENDS[id][1], label: ENDS[id][2] });
  const pair = [end(start), end(ENDS[start][0])];
  const [first, second] = FIRST.has(start) ? pair : [pair[1], pair[0]];
  return { start: pair[0], finish: pair[1], first, second };
}

/**
 * Where the longer part runs past the shorter one, or null while a length is missing or they're equal.
 *   offsetSide: 'first' (above, left or back), 'second' (below, right or front) or 'both'. It names the
 *   real end, so turning the direction round doesn't move the parts. Blank, as in files from before
 *   this was asked: past the end that's measured to.
 *   offsetAmount: for 'both', how much is at the first end. The rest is at the second.
 * Gives { longer: 1|2, extra, side, first, second, start } (start: the part of it before the shorter part
 * begins), or with `problem` 'missing' or 'over' and no amounts while that can't be worked out.
 */
export function partOffset(d) {
  const one = parseFloat(d.partLength) || 0; const two = parseFloat(d.part2Length) || 0;
  const extra = Math.abs(one - two);
  if (one <= 0 || two <= 0 || extra < 1e-9) return null;
  const ends = partEnds(d.direction);
  const startsFirst = ends.start === ends.first;
  const side = d.offsetSide || (startsFirst ? 'second' : 'first');
  const out = { longer: one > two ? 1 : 2, extra, side };
  let first = side === 'first' ? extra : 0;
  if (side === 'both') {
    first = parseFloat(d.offsetAmount);
    if (!(first >= 0)) return { ...out, problem: 'missing' };
    if (first > extra + 1e-9) return { ...out, problem: 'over' };
  }
  return { ...out, first, second: Math.max(0, extra - first), start: startsFirst ? first : Math.max(0, extra - first) };
}

/**
 * From each end of part 1 or 2 to its nearest fixture, as [first, last], from what `spacing` returns.
 * Null when the other part's position isn't known or no fixture lands on it.
 */
export function partGaps(r, n) {
  const own = n === r.from;
  const on = r.fixtures.filter((f) => own || (f.other != null && !f.misses)).map((f) => (own ? f.at : f.other));
  return on.length ? [on[0], (own ? r.length : r.otherLength) - on.at(-1)] : null;
}

/** Evenly spaced positions, or null until there are two fixtures and both gaps. */
export function spacing(d) {
  const n = parseInt(d.numFixtures, 10) || 0;
  const first = parseFloat(d.firstGap) || 0;
  const last = parseFloat(d.lastGap) || 0;
  if (n < 2 || !first || !last) return null;
  const from2 = d.referencePart === '2' && !!d.part2Length;
  // With no length yet it's worked out on 100, as a stand-in.
  const length = from2 ? parseFloat(d.part2Length) : parseFloat(d.partLength) || 100;
  const available = length - first - last;
  const gap = available / (n - 1);
  const used = connectorsInUse(d);
  const offset = partOffset(d);
  const from = from2 ? 2 : 1;
  const otherLength = parseFloat(from2 ? d.partLength : d.part2Length) || 0;
  // From the start of one part to the same spot measured from the start of the other.
  const shift = !offset || offset.problem ? 0 : offset.longer === from ? -offset.start : offset.start;
  const fixtures = Array.from({ length: n }, (_, i) => {
    const type = used.length ? used[i % used.length] : 0;
    const [name, one, two] = CONNECTOR_KEYS[type - 1] || [];
    const at = first + gap * i;
    // On the other part: null when it isn't known, `misses` when the other part doesn't reach that far.
    const other = otherLength > 0 && !offset?.problem ? at + shift : null;
    const misses = other != null && (other < -1e-9 || other > otherLength + 1e-9);
    return { n: i + 1, at, other, misses, type, connector: type ? d[name] : '', setting1: type ? d[one] : '', setting2: type ? d[two] : '' };
  });
  return { gap, available, length, from, offset, shift, otherLength, standIn: !from2 && !parseFloat(d.partLength), first, last, fixtures };
}

// ---------- Files ----------
export function blankData(app) {
  if (app === 'lumber') return { project: { client: '', projectName: '', woodSpecies: '', wastePercentage: 10 }, boards: [], stockReturns: [] };
  if (app === 'cutlist') return { projectInfo: { projectName: '', client: '', woodSpecies: '', notes: '', oversizeWidth: '0.125', oversizeLength: '1' }, cutList: [] };
  return { ...Object.fromEntries(SPACING_KEYS.map((k) => [k, ''])), unit: 'in', referencePart: '1' };
}

/** A file's contents with every field there and of the right kind, whatever version of the app made it. */
export function readData(app, raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  if (app === 'lumber') {
    const p = r.project || {};
    const row = (b, i) => ({ id: b.id ?? i + 1, thickness: text(b.thickness) || '4/4', width: Number(b.width) || 0, length: Number(b.length) || 0 });
    return {
      project: { client: text(p.client), projectName: text(p.projectName), woodSpecies: text(p.woodSpecies), wastePercentage: Number(p.wastePercentage ?? 10) || 0 },
      boards: rows(r.boards).map((b, i) => makeBoard({ ...row(b, i), quantity: count(b.quantity) || 1 })),
      stockReturns: rows(r.stockReturns).map((b, i) => makeReturn(row(b, i))),
    };
  }
  if (app === 'cutlist') {
    const p = r.projectInfo || {};
    return {
      projectInfo: Object.fromEntries(Object.keys(blankData('cutlist').projectInfo).map((k) => [k, text(p[k])])),
      cutList: rows(r.cutList).map((i, at) => {
        const cut = count(i.cut);
        return { id: i.id ?? at + 1, thickness: text(i.thickness), width: text(i.width), length: text(i.length), quantity: count(i.quantity) || 1, cut, finalized: Math.min(count(i.finalized), cut), description: text(i.description) };
      }),
    };
  }
  return { ...Object.fromEntries(SPACING_KEYS.map((k) => [k, text(r[k])])), unit: r.unit === 'mm' ? 'mm' : 'in', referencePart: text(r.referencePart) === '2' ? '2' : '1', offsetSide: ['first', 'second', 'both'].includes(r.offsetSide) ? r.offsetSide : '' };
}

/** Which app a .json file came from, or null. */
export function detectApp(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Array.isArray(raw.cutList)) return 'cutlist';
  if (Array.isArray(raw.boards)) return 'lumber';
  return 'numFixtures' in raw && 'firstGap' in raw ? 'spacing' : null;
}

/** "lumber tracker_Maple": what a file is called until it's given another name. */
export function defaultName(app, data) {
  if (app === 'spacing') return data.partCombination.trim() || 'fixture-spacing';
  const [base, species] = app === 'lumber' ? ['lumber tracker', data.project.woodSpecies] : ['cutlist tracker', data.projectInfo.woodSpecies];
  return species.trim() ? `${base}_${species.trim()}` : base;
}

/** The first of "name", "name 2", "name 3" that isn't taken. */
export function freeName(name, taken) {
  const used = new Set(taken.map((n) => text(n).trim().toLowerCase()));
  let out = name;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${name} ${i}`;
  return out;
}

/** A name Windows accepts for a downloaded file. */
export const fileName = (name) => `${(name.trim() || 'scratchpad').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}.json`;

/** What the file says it's for, when it isn't on a job: "Client, project". */
export function writtenFor(app, data) {
  if (app === 'spacing') return data.projectName;
  const p = app === 'lumber' ? data.project : data.projectInfo;
  return [p.client, p.projectName].filter(Boolean).join(', ');
}

/** The data to download: with the names of the Hub's client and job, where it's on one. */
export function exportData(app, data, { client = '', job = '', at = new Date().toISOString() } = {}) {
  if (app === 'spacing') return { ...data, projectName: [client, job].filter(Boolean).join(' - ') || data.projectName };
  const key = app === 'lumber' ? 'project' : 'projectInfo';
  return { ...data, [key]: { ...data[key], client: client || data[key].client, projectName: job || data[key].projectName }, savedDate: at };
}

const num = (v) => v.toFixed(2);
/** One line about what's in a file, for lists. */
export function summary(app, data) {
  if (app === 'lumber') {
    const t = lumberTotals(data);
    const n = data.boards.reduce((s, b) => s + b.quantity, 0);
    return n ? `${n} ${n === 1 ? 'board' : 'boards'} · ${num(t.net)} BF net, ${num(t.total)} BF with ${data.project.wastePercentage}% waste` : 'No boards yet';
  }
  if (app === 'cutlist') {
    const t = cutProgress(data);
    return t.needed ? `${t.cut} of ${t.needed} pieces cut, ${t.finalized} finalized${t.extra ? `, ${t.extra} extra` : ''}` : 'No parts yet';
  }
  const s = spacing(data);
  return s ? `${s.fixtures.length} fixtures, ${measurement(s.gap, data.unit)} apart` : 'Not filled in yet';
}
