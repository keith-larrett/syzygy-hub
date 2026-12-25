// Which calendar entries to clear, grouped by name so a routine that repeats is one line.

/** Did this entry come in from Google Calendar? */
export const fromGoogle = (b) => b.source === 'google';

/**
 * Entries that start on a day from `from` to `to`, grouped by where they came from and by name:
 * { google: [group], hub: [group] }, most entries first. group = { key, title, blocks, first, last }.
 */
export function clearGroups(blocks, { from, to }) {
  const groups = new Map();
  for (const b of blocks) {
    if (b.deleted || !b.date || b.date < from || b.date > to) continue;
    const title = (b.title || '').trim() || 'No name';
    const key = `${fromGoogle(b) ? 'google' : 'hub'}:${title.toLowerCase()}`;
    const g = groups.get(key) || { key, title, blocks: [], first: b.date, last: b.date };
    g.blocks.push(b);
    if (b.date < g.first) g.first = b.date;
    if (b.date > g.last) g.last = b.date;
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.blocks.length - a.blocks.length || a.first.localeCompare(b.first) || a.title.localeCompare(b.title));
  return { google: list.filter((g) => g.key.startsWith('google:')), hub: list.filter((g) => g.key.startsWith('hub:')) };
}
