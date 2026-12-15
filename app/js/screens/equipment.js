// Equipment (screen 26): each machine with its purchase details and photo, a maintenance schedule
// (by the calendar or by hours of use), and a vehicle-style service and repair log with yearly totals.
// Every change goes through the store with an undo label.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as eqx from '../data/equip.js';
import { navigate } from '../lib/router.js';
import { localDate } from '../lib/time.js';
import { money, parseMoney, moneyInput, plural } from '../lib/format.js';
import { UNITS, LOG_TYPES, nextDue, machineStatus, everyText, logTotals, sortedLog, webUrl } from '../lib/equipment.js';
import { fileUrl } from '../data/files.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { openMenu, menuFrom } from '../ui/menu.js';
import { toast } from '../ui/toast.js';

const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const num = (n) => Number(n).toLocaleString('en-US');
const phone = () => window.matchMedia('(max-width: 819px)').matches;

/** Status chip: an icon and a word, never colour alone. */
export function dueChip(due) {
  if (due.status === 'overdue') return h('span.chip.st-bad', icon('warn'), due.days != null ? `Overdue ${-due.days} d` : `Overdue ${num(-due.left)} h`);
  if (due.status === 'due') return h('span.chip.st-warn', icon('warn'), 'Due today');
  if (due.status === 'soon') return h('span.chip.st-warn', icon('time'), due.days != null ? `Due in ${due.days} d` : `${num(due.left)} h left`);
  return null;
}

let query = '';

export function renderEquipment(root, { id } = {}) {
  const redraw = () => { clear(root); renderEquipment(root, { id }); };
  const list = eqx.list();
  const today = localDate();
  if (!list.length) {
    root.append(h('div.page-head', h('div.grow', h('h1', 'Equipment'))),
      h('div.card.empty',
        h('div', { style: { color: 'var(--brass)', marginBottom: '12px' } }, icon('equipment', { size: 40 })),
        h('h2', 'No machines yet'),
        h('p', 'Add each machine with what it cost, when to service it, and a log of what you did. Start from a list of typical shop machines and edit it, or add your own.'),
        h('div', { style: { display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' } },
          h('button.btn.primary', { type: 'button', onclick: () => eqx.addStarterList() }, icon('plus', { size: 18 }), 'Add the starter list'),
          h('button.btn', { type: 'button', onclick: () => openMachineSheet() }, 'Add one machine'))));
    return;
  }
  const sel = (id && store.equipmentItem(id)) || (phone() ? null : list.find((e) => ['overdue', 'due'].includes(machineStatus(e, today))) || list[0]);
  root.classList.add('wide');

  const q = query.trim().toLowerCase();
  const shown = q ? list.filter((e) => [e.name, e.kind, e.maker, e.model, e.serial].join(' ').toLowerCase().includes(q)) : list;
  const byKind = new Map();
  for (const e of shown) { const k = e.kind || 'Other'; if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push(e); }
  const grouped = list.length > 12 && byKind.size > 1;
  const row = (e) => {
    const st = machineStatus(e, today);
    const sub = [e.maker || e.model ? (e.maker && e.model?.toLowerCase().startsWith(e.maker.toLowerCase()) ? e.model : [e.maker, e.model].filter(Boolean).join(' ')) : e.kind, e.boughtAt ? `since ${e.boughtAt.slice(0, 4)}` : ''].filter(Boolean).join(' · ');
    return h(`a.eq-item${sel?.id === e.id ? '.on' : ''}`, { href: `#/equipment/${e.id}`, 'aria-current': sel?.id === e.id ? 'page' : null },
      e.photo ? h('img.eq-thumb', { src: e.photo, alt: '', loading: 'lazy' }) : h('span.eq-thumb', icon('equipment', { size: 20 })),
      h('span.grow', h('strong', e.name), sub ? h('span.muted', sub) : null),
      st === 'overdue' ? h('span.chip.st-bad', icon('warn'), 'Overdue') : st === 'due' ? h('span.chip.st-warn', icon('warn'), 'Due') : st === 'soon' ? h('span.chip.st-warn', icon('time'), 'Soon') : null);
  };
  const search = list.length > 8 ? h('input.input.eq-search', { type: 'search', placeholder: 'Find a machine, maker, serial…', 'aria-label': 'Find equipment', value: query,
    oninput: (ev) => { query = ev.target.value; const pos = ev.target.selectionStart; redraw(); const again = document.querySelector('.eq-search'); again?.focus(); again?.setSelectionRange(pos, pos); } }) : null;
  const listPane = h('div.eq-list',
    h('div.eq-list-head', h('h1.disp', 'Equipment'),
      h('div', { style: { display: 'flex', gap: '8px' } },
        h('a.btn', { href: '#/equipment/insurance', title: 'Insurance list: values, serials, photos and receipts' }, icon('download', { size: 18 }), 'Insurance'),
        h('button.btn.primary', { type: 'button', onclick: () => openMachineSheet() }, icon('plus', { size: 18 }), 'Add'))),
    search,
    !shown.length ? h('p.muted', 'Nothing matches.') : null,
    grouped ? [...byKind.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, items]) => [h('p.eyebrow.eq-group', `${k} · ${items.length}`), items.map(row)]) : shown.map(row));

  if (phone() && sel) { root.append(h('a.linkish', { href: '#/equipment', style: { display: 'inline-flex', alignItems: 'center', minHeight: '44px' } }, icon('chevronLeft', { size: 18 }), 'All equipment'), detail(sel, today)); return; }
  if (phone()) { root.append(listPane); return; }
  root.append(h('div.eq-split', listPane, sel ? detail(sel, today) : null));
}

function detail(e, today) {
  const photos = e.photos || [];
  const facts = [
    ['Maker', e.maker || '—'], ['Model', e.model || '—'],
    ['Serial', e.serial ? h('span', e.serial, e.serialFromPhoto ? h('span.chip.st-warn.eq-check', { title: 'Read from a nameplate photo. Check it, then save in Edit details.' }, icon('camera', { size: 14 }), 'from photo') : null) : '—'],
    ['Bought', e.boughtAt ? fmtDate(e.boughtAt) : '—'], ['Price', e.priceCents != null ? money(e.priceCents, { whole: e.priceCents % 100 === 0 }) : '—'],
    e.replacementCents != null ? ['Replacement', money(e.replacementCents, { whole: e.replacementCents % 100 === 0 })] : null,
    e.meterLabel ? [e.meterLabel, e.meter != null ? `${num(e.meter)} h` : '—'] : null,
  ].filter(Boolean);
  const picker = (label, multiple = true) => h('input.sr-only', { type: 'file', accept: 'image/*', multiple, 'aria-label': label, onchange: async (ev) => {
    const files = [...ev.target.files];
    if (!files.length) return;
    if (!store.files()) { // No file storage: keep one small photo in the record, as before.
      try { eqx.save(e.id, { photo: await shrink(files[0]) }, `Photo changed on ${e.name}`); } catch { toast('That photo couldn\'t be read.'); }
      return;
    }
    toast(`Uploading ${plural(files.length, 'photo')}…`);
    try { await eqx.addPhotos(e.id, files); } catch (err) { console.error(err); toast(`The photo didn't upload: ${err.message || err}`); }
  } });
  const cover = photos[0];
  const photo = cover
    ? h('button.eq-photo', { type: 'button', title: `Open photos of ${e.name}`, onclick: () => openGallery(e, 0) },
      fullImg(cover, e.name), photos.length > 1 ? h('span.eq-count', icon('camera', { size: 14 }), photos.length) : null)
    : h('label.eq-photo', { title: e.photo ? 'Change photo' : 'Add a photo', tabindex: '0' },
      e.photo ? h('img', { src: e.photo, alt: `${e.name}` }) : h('span', icon('camera', { size: 28 }), 'Add photo'),
      picker('Add photos'));
  const more = h('button.icon-btn', { type: 'button', 'aria-label': `More for ${e.name}`, onclick: (ev) => menuFrom(ev.currentTarget, [
    { label: 'Edit details', icon: 'edit', onClick: () => openMachineSheet(e) },
    e.meterLabel ? { label: `Update ${e.meterLabel.toLowerCase()}`, icon: 'time', onClick: () => openMeterSheet(e) } : null,
    !photos.length && e.photo ? { label: 'Remove photo', icon: 'close', onClick: () => eqx.save(e.id, { photo: null }, `Photo removed from ${e.name}`) } : null,
    { label: 'Archive', icon: 'download', onClick: () => { eqx.save(e.id, { archived: true }, `Archived ${e.name}`); navigate('/equipment'); } },
    { label: 'Delete', icon: 'trash', danger: true, onClick: async () => { if (await confirmSheet({ title: `Delete ${e.name}?`, message: 'Its maintenance schedule and log go too. You can undo from the toast.' })) { eqx.remove(e.id); navigate('/equipment'); } } },
  ]) }, icon('more'));

  const head = h('div.eq-head', photo,
    h('div.grow',
      e.kind ? h('p.eyebrow', e.kind) : null,
      h('h2.disp.eq-name', e.name),
      h('dl.eq-facts', facts.map(([k, v]) => h('div', h('dt.eyebrow', k), h('dd.num', k === e.meterLabel ? h('button.linkish.num', { type: 'button', onclick: () => openMeterSheet(e), title: 'Update the reading' }, v) : v)))),
      e.makerUrl || e.makerPhone ? h('p.eq-contact.muted',
        e.makerUrl ? h('a', { href: webUrl(e.makerUrl), target: '_blank', rel: 'noopener' }, e.makerUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')) : null,
        e.makerUrl && e.makerPhone ? ' · ' : null,
        e.makerPhone ? h('a', { href: `tel:${e.makerPhone.replace(/[^\d+]/g, '')}` }, e.makerPhone) : null) : null),
    h('div.eq-actions',
      h('button.btn.primary', { type: 'button', onclick: () => openLogSheet(e) }, icon('plus', { size: 18 }), 'Log service'),
      h('button.btn', { type: 'button', onclick: () => openTaskSheet(e) }, icon('switch', { size: 18 }), 'Add recurring task'),
      more));

  // Maintenance schedule.
  const sched = (e.schedule || []).map((t) => ({ t, due: nextDue(t, e, today) }))
    .sort((a, b) => ({ overdue: 0, due: 1, soon: 2, ok: 3, unknown: 4 }[a.due.status] - { overdue: 0, due: 1, soon: 2, ok: 3, unknown: 4 }[b.due.status]));
  const schedCard = h('section.card.pad.eq-sched',
    h('h3.disp', 'Maintenance schedule'),
    sched.length ? h('div', sched.map(({ t, due }) => h('div.eq-task',
      h('div.grow', h('span', t.name), h('span.muted.small', `${everyText(t)} · ${t.lastDone ? `last done ${fmtShort(t.lastDone)}${t.lastMeter != null && t.unit === 'hours' ? ` at ${num(t.lastMeter)} h` : ''}` : 'not done in the hub yet'}`)),
      dueChip(due) || h('span.num', { title: 'Next due' }, due.date ? fmtShort(due.date) : due.meter != null ? `at ${num(due.meter)} h` : '—'),
      h('button.btn.small', { type: 'button', title: `Mark "${t.name}" done today`, onclick: () => openDoneSheet(e, t) }, icon('check', { size: 16 }), 'Done'),
      h('button.icon-btn', { type: 'button', 'aria-label': `More for ${t.name}`, onclick: (ev) => menuFrom(ev.currentTarget, [
        { label: 'Edit', icon: 'edit', onClick: () => openTaskSheet(e, t) },
        { label: 'Make a task for it', icon: 'tasks', onClick: () => eqx.taskFor(e.id, t.id) },
        { label: 'Remove', icon: 'trash', danger: true, onClick: () => eqx.deleteTask(e.id, t.id) },
      ]) }, icon('more'))))) : h('p.muted', 'Nothing scheduled. Add the jobs this machine needs, by the calendar or by hours of use.'),
    h('button.linkish', { type: 'button', onclick: () => openTaskSheet(e) }, '+ Add recurring task'));

  // Service and repair log.
  const log = sortedLog(e.log || []);
  const yr = today.slice(0, 4);
  const tot = logTotals(log, yr); const all = logTotals(log);
  const logCard = h('section.eq-log',
    h('h3.disp', 'Service and repair log'),
    log.length ? h('div.card.table-wrap', h('table.table',
      h('thead', h('tr', h('th', 'Date'), h('th', 'Type'), h('th', 'Notes'), h('th.num', 'Cost'))),
      h('tbody', log.map((x) => {
        const tr = h('tr.clickable', { tabindex: '0', onclick: () => openLogSheet(e, x), onkeydown: (ev) => { if (ev.key === 'Enter') openLogSheet(e, x); },
          oncontextmenu: (ev) => { ev.preventDefault(); openMenu(ev.clientX, ev.clientY, [
            { label: 'Edit', icon: 'edit', onClick: () => openLogSheet(e, x) },
            { label: 'Duplicate', icon: 'duplicate', onClick: () => eqx.saveLog(e.id, { ...x, id: undefined, date: today }) },
            { label: 'Delete', icon: 'trash', danger: true, onClick: () => eqx.deleteLog(e.id, x.id) },
          ]); } },
        h('td.num', fmtDate(x.date)), h('td', x.type), h('td', x.notes || '', x.meter != null && x.meter !== '' ? h('span.muted', ` · ${num(x.meter)} h`) : null), h('td.num', money(x.costCents || 0)));
        return tr;
      })),
      h('tfoot', h('tr', h('td.num', yr), h('td'), h('td', `${plural(tot.count, 'entry', 'entries')} this year${all.count > tot.count ? ` · ${money(all.costCents)} all time` : ''}`), h('td.num', h('strong', money(tot.costCents))))))) : h('div.card.pad', h('p.muted', { style: { margin: 0 } }, 'No entries yet. "Log service" records what you did, what it cost and the hours.')));

  // Photos and receipts.
  const strip = photos.length > 1 || store.files() ? h('section.eq-files',
    h('div.eq-strip', photos.map((p, i) => h('button.eq-tile', { type: 'button', title: p.name || `Photo ${i + 1}`, onclick: () => openGallery(e, i) },
      p.thumb ? h('img', { src: p.thumb, alt: `${e.name}, photo ${i + 1}`, loading: 'lazy' }) : lazyImg(p, `${e.name}, photo ${i + 1}`))),
    store.files() ? h('label.eq-tile.eq-add', { tabindex: '0', title: 'Add photos' }, icon('plus', { size: 20 }), h('span', 'Photo'), picker('Add photos')) : null),
    receiptsBlock(e)) : null;

  return h('div.eq-detail', head, strip, h('div.eq-cols', schedCard, logCard), e.notes ? h('p.muted', { style: { whiteSpace: 'pre-line' } }, e.notes) : null);
}

/** Show a stored photo: the thumbnail at once, then the full picture when it arrives. */
function fullImg(p, alt) {
  const img = h('img', { src: p.thumb || '', alt, decoding: 'async' });
  if (p.path) fileUrl(p.path).then((u) => { const pre = new Image(); pre.onload = () => { img.src = u; }; pre.src = u; }).catch(() => {});
  return img;
}
function lazyImg(p, alt) {
  const img = h('img', { alt, loading: 'lazy' });
  if (p.path) fileUrl(p.path).then((u) => { img.src = u; }).catch(() => {});
  return img;
}

function receiptsBlock(e) {
  const list = e.receipts || [];
  if (!list.length && !store.files()) return null;
  const add = h('input.sr-only', { type: 'file', accept: 'application/pdf,image/*', multiple: true, 'aria-label': 'Add receipts', onchange: async (ev) => {
    const files = [...ev.target.files];
    if (!files.length) return;
    toast(`Uploading ${plural(files.length, 'receipt')}…`);
    try { await eqx.addReceipts(e.id, files); } catch (err) { console.error(err); toast(`The receipt didn't upload: ${err.message || err}`); }
  } });
  return h('div.eq-receipts',
    h('span.eyebrow', 'Receipts'),
    list.length ? list.map((r) => h('span.eq-receipt',
      h('button.linkish', { type: 'button', title: `Open ${r.name}`, onclick: () => openFile(r) }, icon('attach', { size: 16 }), r.name),
      h('button.icon-btn.small', { type: 'button', 'aria-label': `Remove ${r.name}`, onclick: () => eqx.removeReceipt(e.id, r.id) }, icon('close', { size: 14 })))) : h('span.muted', 'None yet'),
    store.files() ? h('label.linkish', { tabindex: '0' }, '+ Add receipt', add) : null);
}

/** Open a stored file in a new tab. The tab opens first so pop-up blockers allow it. */
async function openFile(f) {
  const w = window.open('', '_blank');
  try { const u = await fileUrl(f.path); if (w) w.location = u; else location.href = u; } catch (err) { w?.close(); toast(`That file couldn't be opened: ${err.message || err}`); }
}

function openGallery(e, start) {
  let i = start;
  const stage = h('div.eq-stage');
  const cap = h('p.muted', { style: { margin: 0 } });
  const show = () => {
    const now = store.equipmentItem(e.id) || e;
    const photos = now.photos || [];
    if (!photos.length) { close(); return; }
    i = (i + photos.length) % photos.length;
    const p = photos[i];
    clear(stage).append(fullImg(p, `${e.name}, photo ${i + 1} of ${photos.length}`));
    cap.textContent = `${i + 1} of ${photos.length}${p.name ? ` · ${p.name}` : ''}`;
  };
  const keys = (ev) => { if (ev.key === 'ArrowRight') { i++; show(); } else if (ev.key === 'ArrowLeft') { i--; show(); } };
  const { close, el } = openSheet({
    title: e.name,
    body: h('div', { style: { display: 'grid', gap: '10px' } }, stage, cap),
    actions: [
      h('button.btn.ghost.danger', { type: 'button', onclick: () => { const p = (store.equipmentItem(e.id)?.photos || [])[i]; if (p) { eqx.removePhoto(e.id, p.id); setTimeout(show, 0); } } }, icon('trash', { size: 16 }), 'Remove'),
      h('button.btn', { type: 'button', onclick: () => { const p = (store.equipmentItem(e.id)?.photos || [])[i]; if (p) { eqx.makeCover(e.id, p.id); i = 0; setTimeout(show, 0); } } }, 'Make main photo'),
      h('button.btn', { type: 'button', onclick: () => { const p = (store.equipmentItem(e.id)?.photos || [])[i]; if (p) openFile(p); } }, 'Full size'),
      h('button.btn', { type: 'button', 'aria-label': 'Previous photo', onclick: () => { i--; show(); } }, icon('chevronLeft', { size: 18 })),
      h('button.btn.primary', { type: 'button', 'aria-label': 'Next photo', onclick: () => { i++; show(); } }, icon('chevronRight', { size: 18 })),
    ],
    onClose: () => document.removeEventListener('keydown', keys),
  });
  el.classList.add('sheet-wide');
  document.addEventListener('keydown', keys);
  show();
}

/** Shrink a photo to 640 px JPEG so it fits in the machine's record. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 640 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.78);
  } finally { URL.revokeObjectURL(url); }
}

// ---------- Sheets ----------
function input(label, attrs) { const el = h('input.input', attrs); return [h('label.field', label, el), el]; }

export function openMachineSheet(e = null) {
  const [fName, name] = input('Name', { value: e?.name || '', required: true, placeholder: 'Table saw, 3 HP' });
  const [fKind, kind] = input('Kind', { value: e?.kind || '', placeholder: 'CNC, Saw, Sander…' });
  const [fMaker, maker] = input('Maker', { value: e?.maker || '' });
  const [fModel, model] = input('Model', { value: e?.model || '' });
  const [fSerial, serial] = input('Serial number', { value: e?.serial || '' });
  const [fBought, bought] = input('Bought', { type: 'date', value: e?.boughtAt || '' });
  const [fPrice, price] = input('Purchase price', { value: e?.priceCents != null ? moneyInput(e.priceCents) : '', inputmode: 'decimal', class: 'num', placeholder: '$0.00' });
  const [fRepl, repl] = input('Replacement value (for insurance)', { value: e?.replacementCents != null ? moneyInput(e.replacementCents) : '', inputmode: 'decimal', class: 'num', placeholder: 'Same as price' });
  const [fUrl, url] = input('Maker website', { value: e?.makerUrl || '', placeholder: 'www.festoolusa.com' });
  const [fPhone, tel] = input('Maker phone', { value: e?.makerPhone || '', type: 'tel' });
  const [fMeterL, meterL] = input('Hour meter (optional)', { value: e?.meterLabel || '', placeholder: 'Spindle hours' });
  const notes = h('textarea.input', { rows: 2 }, e?.notes || '');
  const { close } = openSheet({
    title: e ? `Edit ${e.name}` : 'Add a machine',
    body: h('div.form-grid', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' } },
      fName, fKind, fMaker, fModel, fSerial, fBought, fPrice, fRepl, fUrl, fPhone, fMeterL, h('label.field', { style: { gridColumn: '1 / -1' } }, 'Notes', notes)),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        if (!name.value.trim()) { name.focus(); return; }
        if (Number.isNaN(parseMoney(price.value))) { price.focus(); return; }
        if (repl.value.trim() && Number.isNaN(parseMoney(repl.value))) { repl.focus(); return; }
        const data = { name: name.value.trim(), kind: kind.value.trim(), maker: maker.value.trim(), model: model.value.trim(), serial: serial.value.trim(), boughtAt: bought.value || null, priceCents: price.value.trim() ? parseMoney(price.value) : null, replacementCents: repl.value.trim() ? parseMoney(repl.value) : null, makerUrl: url.value.trim(), makerPhone: tel.value.trim(), meterLabel: meterL.value.trim(), notes: notes.value };
        // Saving here means Keith has looked at the serial, so it's no longer just "read from a photo".
        if (e?.serialFromPhoto) data.serialFromPhoto = false;
        if (e) eqx.save(e.id, data, `Saved ${data.name}`);
        else { const id = eqx.create(data); navigate(`/equipment/${id}`); }
        close();
      } }, e ? 'Save' : 'Add'),
    ],
  });
}

function openMeterSheet(e) {
  const [f, el] = input(e.meterLabel || 'Hours', { type: 'number', min: '0', step: '0.1', value: e.meter ?? '', class: 'num' });
  const { close } = openSheet({
    title: `Update ${e.meterLabel?.toLowerCase() || 'hours'}`,
    body: h('div', f, h('p.muted', 'Maintenance by hours of use counts from this reading.')),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { if (el.value === '') return; eqx.save(e.id, { meter: Number(el.value) }, `${e.name}: ${num(Number(el.value))} h`); close(); } }, 'Save')],
  });
}

function openTaskSheet(e, t = null) {
  const [fName, name] = input('What to do', { value: t?.name || '', placeholder: 'Lube linear rails and racks' });
  const every = h('input.input.num', { type: 'number', min: '1', step: '1', value: t?.every ?? 1, 'aria-label': 'Every' });
  const unit = h('select.input', { 'aria-label': 'Unit' }, UNITS.map((u) => h('option', { value: u.id, selected: (t?.unit || 'months') === u.id }, u.many)));
  const [fLast, last] = input('Last done (optional)', { type: 'date', value: t?.lastDone || '' });
  const [fLastM, lastM] = input('Hour reading when last done', { type: 'number', min: '0', value: t?.lastMeter ?? '', class: 'num' });
  const sync = () => { fLast.hidden = unit.value === 'hours'; fLastM.hidden = unit.value !== 'hours'; };
  unit.addEventListener('change', sync); sync();
  const { close } = openSheet({
    title: t ? 'Edit recurring task' : `Recurring task for ${e.name}`,
    body: h('div', { style: { display: 'grid', gap: '12px' } }, fName,
      h('div', { style: { display: 'grid', gridTemplateColumns: '120px 1fr', gap: '12px' } }, h('label.field', 'Every', every), h('label.field', 'Unit', unit)),
      fLast, fLastM,
      !e.meterLabel ? h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'For "hours of use", give the machine an hour meter in Edit details first.') : null),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        if (!name.value.trim()) { name.focus(); return; }
        eqx.saveTask(e.id, { ...(t ? { id: t.id } : {}), name: name.value.trim(), every: Math.max(1, Number(every.value) || 1), unit: unit.value, lastDone: last.value || null, lastMeter: lastM.value === '' ? null : Number(lastM.value) });
        close();
      } }, t ? 'Save' : 'Add')],
  });
}

function openDoneSheet(e, t) {
  const [fDate, date] = input('Date', { type: 'date', value: localDate() });
  const [fCost, cost] = input('Cost (parts, optional)', { inputmode: 'decimal', class: 'num', placeholder: '$0.00' });
  const [fNotes, notes] = input('Notes', { value: t.name });
  const [fMeter, meter] = input(e.meterLabel || 'Hours', { type: 'number', min: '0', class: 'num', value: e.meter ?? '' });
  const { close } = openSheet({
    title: `${t.name}: done`,
    body: h('div', { style: { display: 'grid', gap: '12px' } }, fDate, fNotes, fCost, e.meterLabel ? fMeter : null, h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'Goes in the log as a Service entry, and the next due date moves on.')),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { eqx.markDone(e.id, t.id, { date: date.value || localDate(), costCents: cost.value.trim() ? parseMoney(cost.value) || 0 : 0, notes: notes.value.trim(), meter: e.meterLabel && meter.value !== '' ? Number(meter.value) : null }); close(); } }, 'Mark done')],
  });
}

function openLogSheet(e, x = null) {
  const [fDate, date] = input('Date', { type: 'date', value: x?.date || localDate() });
  const type = h('select.input', LOG_TYPES.map((t) => h('option', { value: t, selected: (x?.type || 'Service') === t }, t)));
  const [fNotes, notes] = input('Notes', { value: x?.notes || '', placeholder: 'Replaced Z-axis prox switch' });
  const [fCost, cost] = input('Cost', { inputmode: 'decimal', class: 'num', value: x?.costCents != null ? moneyInput(x.costCents) : '', placeholder: '$0.00' });
  const [fMeter, meter] = input(e.meterLabel || 'Hours', { type: 'number', min: '0', class: 'num', value: x?.meter ?? e.meter ?? '' });
  const { close } = openSheet({
    title: x ? 'Log entry' : `Log service on ${e.name}`,
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } }, fDate, h('label.field', 'Type', type)), fNotes,
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } }, fCost, e.meterLabel ? fMeter : h('span'))),
    actions: [
      x ? h('button.btn.ghost.danger', { type: 'button', onclick: () => { eqx.deleteLog(e.id, x.id); close(); } }, 'Delete') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        eqx.saveLog(e.id, { ...(x ? { id: x.id } : {}), date: date.value || localDate(), type: type.value, notes: notes.value.trim(), costCents: cost.value.trim() ? parseMoney(cost.value) || 0 : 0, meter: e.meterLabel && meter.value !== '' ? Number(meter.value) : null });
        close();
      } }, 'Save'),
    ].filter(Boolean),
  });
}

export { clear };
