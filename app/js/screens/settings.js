// Settings (screens/29-SettingsLaptop.png). Light theme only, so there is no Theme row.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, moneyInput, parseMoney, parseHours, plural } from '../lib/format.js';
import * as store from '../data/store.js';
import { STARTER_PHASES } from '../data/template.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { editSteps } from './job-form.js';
import { countText } from '../ui/template-sheets.js';
import { APP_VERSION } from '../version.js';
import { isHistory } from '../lib/history.js';
import { openTsheetsImport } from './tsheets-import.js';
import { slug } from '../lib/tsheets.js';
import { calendarSection, googleSection, projectsSection, finishingSection } from './settings-plan.js';
import { isTodoistFile, openTodoistImport } from './todoist-import.js';
import { isGanttBackup, openGanttSheet } from './gantt-import.js';
import { isZip } from '../lib/zip.js';
import { readEquipmentBundle, openEquipmentImport, removeImportedEquipment } from './equipment-import.js';

export function renderSettings(root) {
  const s = store.settings();
  const u = store.user();

  const section = (title, intro, ...body) => h('section.card.pad', { style: { marginBottom: '20px' } },
    h('h2.section-title', { style: { marginBottom: '4px' } }, title),
    intro ? h('p.muted', { style: { margin: '0 0 16px' } }, intro) : null, ...body);

  // ---- Money ----
  const rateInput = h('input.input.num', { inputmode: 'decimal', value: moneyInput(s.shopRateCents), style: { maxWidth: '160px' } });
  const bandInput = h('input.input.num', { inputmode: 'decimal', value: String(Math.round(s.amberBand * 1000) / 10), style: { maxWidth: '120px' } });
  const moneyErr = h('span.err');
  const saveMoney = () => {
    const r = parseMoney(rateInput.value);
    const b = parseFloat(bandInput.value);
    if (!r || Number.isNaN(r) || r <= 0) { moneyErr.textContent = 'Shop rate must be a positive amount'; return; }
    if (!Number.isFinite(b) || b < 0 || b > 50) { moneyErr.textContent = 'Amber band is a percentage between 0 and 50'; return; }
    moneyErr.textContent = '';
    if (r !== s.shopRateCents || b / 100 !== s.amberBand) store.saveSettings({ shopRateCents: r, amberBand: b / 100 }, 'Shop rate changed');
  };
  rateInput.addEventListener('change', saveMoney);
  bandInput.addEventListener('change', saveMoney);

  // ---- Inventory ----
  const staleInput = h('input.input.num', { inputmode: 'numeric', value: String(s.stalePriceDays), style: { maxWidth: '120px' } });
  staleInput.addEventListener('change', () => {
    const d = parseInt(staleInput.value, 10);
    if (d > 0 && d !== s.stalePriceDays) store.saveSettings({ stalePriceDays: d }, 'Stale price days changed');
  });

  // ---- Today and Schedule ----
  const hoursSetting = (key, value, max, label) => {
    const err = h('span.err', { role: 'alert' });
    const input = h('input.input.num', { value: String(value), style: { maxWidth: '120px' }, onchange: () => {
      const v = parseHours(input.value) / 60;
      const ok = v > 0 && v <= max;
      err.textContent = ok ? '' : `Use hours, up to ${max}`;
      if (ok) input.removeAttribute('aria-invalid'); else input.setAttribute('aria-invalid', 'true');
      if (ok && v !== s[key]) store.saveSettings({ [key]: v }, `${label} changed`);
    } });
    return [input, err];
  };
  const weekIn = hoursSetting('weekTargetHours', s.weekTargetHours ?? 38, 168, 'Week target');
  const dayIn = hoursSetting('scheduleHoursPerDay', s.scheduleHoursPerDay ?? 6, 24, 'Schedule hours a day');

  // ---- Job types ----
  const workTypes = structuredClone(s.workTypes);
  const typeRows = h('div', workTypes.map((t, i) => {
    const input = (key, label, style) => h('input.input', { value: t[key], 'aria-label': `${label} for ${t.name}`, style, onchange: (e) => {
      const v = e.target.value.trim();
      if (!v) { e.target.value = t[key]; return; }
      workTypes[i][key] = v;
      store.saveSettings({ workTypes }, 'Job types changed');
    } });
    return h('div', { style: { display: 'flex', gap: '12px', padding: '6px 0' } }, input('symbol', 'Symbol', { width: '84px', textAlign: 'center' }), input('name', 'Name', { maxWidth: '320px' }));
  }));

  // ---- Template ----
  const template = structuredClone(s.phaseTemplate);
  const saveTemplate = (label) => store.saveSettings({ phaseTemplate: template }, label);
  const templateList = h('div', template.map((p, i) => h('div', { style: { display: 'grid', gridTemplateColumns: '32px 1fr auto auto', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)' } },
    h('span.num.muted', p.n),
    h('span', h('span', { style: { fontWeight: 500 } }, p.name), h('span.muted', { style: { fontSize: '13px' } }, ` · ${plural(p.steps?.length || 0, 'task')}${p.billable === false ? ' · not billed' : ''}${p.optional ? ' · optional' : ''}`)),
    h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' } }, 'Optional',
      h('label.switch', h('input', { type: 'checkbox', checked: !!p.optional, 'aria-label': `${p.name} optional`, onchange: (e) => { template[i].optional = e.target.checked; saveTemplate('Template changed'); } }), h('span'))),
    h('button.btn', { type: 'button', onclick: () => editSteps(template[i], () => saveTemplate('Template tasks edited')) }, 'Edit'))));

  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', `Version ${APP_VERSION}`), h('h1', 'Settings'))),
    section('Shop rate', 'Hours on a job are valued at this rate. The amber band marks jobs close to it.',
      h('div', { style: { display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'end' } },
        h('label.field', 'Shop rate per hour', rateInput),
        h('label.field', 'Amber band (%)', bandInput),
        h('p.muted', { style: { margin: '0 0 10px' } }, `Good at ${money(s.shopRateCents)}/h and above. Close from ${money(Math.round(s.shopRateCents * (1 - s.amberBand)))}/h.`)),
      moneyErr),
    overheadSection(section, s),
    googleSection(section, s),
    calendarSection(section, s),
    projectsSection(section, s),
    finishingSection(section, s),
    section('Today and Schedule', 'Today shows your week so far against the target. The Schedule sizes a job from its estimate at this many shop hours a working day.',
      h('div', { style: { display: 'flex', gap: '20px', flexWrap: 'wrap' } }, h('label.field', 'Week target (hours)', weekIn), h('label.field', 'Shop hours a day on jobs', dayIn))),
    section('Inventory', 'A price is stale when an item hasn\'t been bought for this many days, so you know to check it before quoting.',
      h('label.field', 'Stale price after (days)', staleInput)),
    section('Job types', 'The symbol and name of each type. Deep Work jobs show just their symbol.', typeRows),
    savedTemplatesSection(section, s),
    section('Job starter template', 'Phases and tasks copied onto every new job. Changing the template never changes existing jobs.',
      templateList,
      h('button.btn', { type: 'button', style: { marginTop: '12px' }, onclick: async () => {
        if (await confirmSheet({ title: 'Reset the template?', message: 'Put back the 13 phases from your Todoist history.', confirmLabel: 'Reset', danger: false })) {
          store.saveSettings({ phaseTemplate: STARTER_PHASES }, 'Template reset');
        }
      } }, 'Reset to the 13-phase starter')),
    typeTemplatesSection(section, s),
    importSection(section),
    section('Backup', 'Download everything in the hub as a JSON file. Firestore keeps its own copy too.',
      h('button.btn', { type: 'button', onclick: exportBackup }, icon('download', { size: 18 }), 'Download backup')),
    section('Account', null,
      store.backendKind() === 'demo'
        ? h('div', h('p', { style: { marginTop: 0 } }, 'Demo mode: data lives in this browser only.'),
            h('button.btn', { type: 'button', onclick: async () => { if (await confirmSheet({ title: 'Reset sample data?', message: 'Your demo changes in this browser will be replaced with the sample data.', confirmLabel: 'Reset', danger: false })) { store.resetDemo(); toast('Sample data reset'); } } }, 'Reset sample data'))
        : h('div', { style: { display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' } },
            h('span', `Signed in as ${u?.name || u?.email || 'you'}`),
            h('button.btn', { type: 'button', onclick: () => store.signOut() }, icon('signout', { size: 18 }), 'Sign out'))));
}

// Overhead categories (from TSheets jobcodes). "Not shop work" leaves a category out of the
// overhead share and billed-hours figures (e.g. app development for other ventures).
const CATS = ['admin', 'design', 'app', 'shop', 'turn', 'cnc', 'read', 'exer', 'pers'];
function overheadSection(section, s) {
  const cats = structuredClone(s.overheadCategories);
  const save = (label) => store.saveSettings({ overheadCategories: cats }, label);
  const [lo, hi] = s.overheadTarget || [0.3, 0.4];
  const loIn = h('input.input.num', { inputmode: 'numeric', value: String(Math.round(lo * 100)), style: { maxWidth: '90px' }, 'aria-label': 'Overhead target from (%)' });
  const hiIn = h('input.input.num', { inputmode: 'numeric', value: String(Math.round(hi * 100)), style: { maxWidth: '90px' }, 'aria-label': 'Overhead target to (%)' });
  const saveTarget = () => { const a = Number(loIn.value) / 100; const b = Number(hiIn.value) / 100; if (a >= 0 && b > a && b <= 1) store.saveSettings({ overheadTarget: [a, b] }, 'Overhead target changed'); };
  loIn.addEventListener('change', saveTarget); hiIn.addEventListener('change', saveTarget);
  const nameIn = h('input.input', { placeholder: 'New category', style: { maxWidth: '260px' } });
  return section('Overhead', 'Time that isn\'t billed to a job. It is built into the shop rate. These came from your TSheets jobcodes.',
    h('div', cats.map((c, i) => h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)', flexWrap: 'wrap' } },
      h(`span.cat-dot.cat-${c.cat || 'admin'}`),
      h('input.input', { value: c.name, 'aria-label': 'Category name', style: { maxWidth: '240px' }, onchange: (e) => { if (e.target.value.trim()) { cats[i].name = e.target.value.trim(); save('Category renamed'); } } }),
      h('select.input', { 'aria-label': 'Colour', style: { width: 'auto' }, onchange: (e) => { cats[i].cat = e.target.value; save('Category colour changed'); } },
        CATS.map((k) => h('option', { value: k, selected: k === (c.cat || 'admin') }, k))),
      h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' } }, 'Shop work',
        h('label.switch', h('input', { type: 'checkbox', checked: !c.notShop, 'aria-label': `${c.name} counts as shop work`, onchange: (e) => { cats[i].notShop = !e.target.checked; save(`${c.name}: ${e.target.checked ? 'shop work' : 'not shop work'}`); } }), h('span')))))),
    h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap' } },
      nameIn, h('button.btn', { type: 'button', onclick: () => {
        const name = nameIn.value.trim();
        if (!name || cats.some((c) => c.id === slug(name))) return;
        cats.push({ id: slug(name), name, cat: 'admin' });
        save(`Added ${name}`);
      } }, icon('plus', { size: 18 }), 'Add category')),
    h('div', { style: { display: 'flex', gap: '12px', alignItems: 'end', marginTop: '16px', flexWrap: 'wrap' } },
      h('label.field', 'Overhead target from (%)', loIn), h('label.field', 'to (%)', hiIn),
      h('p.muted', { style: { margin: '0 0 10px' } }, 'Shown on Time and the Shop rate report. Categories switched off as not shop work are left out.')));
}

function importSection(section) {
  const status = h('div');
  const file = h('input', { type: 'file', accept: '.json,.csv,.zip,application/json,text/csv,application/zip', class: 'sr-only', id: 'import-file' });
  const imported = { clients: store.clients().filter((c) => c.source === 'airtable').length, jobs: store.jobs().filter((j) => j.legacy?.source === 'airtable').length, items: store.items().filter((i) => i.source === 'airtable').length, history: store.stockMoves().filter(isHistory).length };

  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    let data;
    if (await isZip(f)) {
      file.value = '';
      try {
        const bundle = await readEquipmentBundle(f);
        if (bundle) openEquipmentImport(f, bundle);
        else clear(status).append(h('p.err', 'That zip file isn\'t a hub equipment import.'));
      } catch (err) { clear(status).append(h('p.err', `That zip file couldn't be read: ${err.message}`)); }
      return;
    }
    const text = await f.text();
    if (!/^[[{]/.test(text.trimStart())) {
      file.value = '';
      if (!openTsheetsImport(text)) clear(status).append(h('p.err', 'That CSV isn\'t a TSheets timesheet export. In TSheets, export Timesheet details as CSV.'));
      return;
    }
    try { data = JSON.parse(text); } catch { clear(status).append(h('p.err', 'That file is not valid JSON.')); return; }
    if (isGanttBackup(data)) { file.value = ''; openGanttSheet(data); return; }
    if (isTodoistFile(data)) { file.value = ''; openTodoistImport(data); return; }
    if (data?.format !== 'syzygy-hub-import' || ![data.clients, data.jobs, data.items, data.stockMoves].some(Array.isArray)) {
      clear(status).append(h('p.err', 'That is not a hub import file.')); return;
    }
    data.clients ||= []; data.jobs ||= []; data.items ||= []; data.stockMoves ||= [];
    // Only Airtable history comes in through a file; live stock moves are made in the hub.
    data.stockMoves = data.stockMoves.filter(isHistory);
    const skipped = data.stockMoves.filter((m) => !store.item(m.itemId)).length;
    data.stockMoves = data.stockMoves.filter((m) => store.item(m.itemId));
    const newClients = data.clients.filter((c) => !store.client(c.id)).length;
    const newJobs = data.jobs.filter((j) => !store.job(j.id)).length;
    const newItems = data.items.filter((i) => !store.item(i.id)).length;
    const what = [data.clients.length ? plural(data.clients.length, 'client') : null, data.jobs.length ? plural(data.jobs.length, 'job') : null, data.items.length ? plural(data.items.length, 'stock item') : null, data.stockMoves.length ? `${plural(data.stockMoves.length, 'past purchase or job use', 'past purchases and job uses')}` : null].filter(Boolean).join(', ');
    const { close } = openSheet({
      title: 'Import from file',
      body: h('div',
        h('p', { style: { marginTop: 0 } }, `${data.description || 'Import'}: ${what}.`),
        h('p', `${newClients + newJobs + newItems} new. ${data.clients.length - newClients + data.jobs.length - newJobs} clients and jobs already in the hub will be refreshed from the file.`),
        data.items.length && newItems < data.items.length ? h('p', `${data.items.length - newItems} stock items are already here and are left alone, so counts and average costs you have changed since are kept.`) : null,
        data.stockMoves.length ? h('p', 'Past purchases and job uses only add history to each item. They never change counts, average costs or job profit.') : null,
        skipped ? h('p', `${plural(skipped, 'history record')} skipped because the stock item isn't in the hub. Import the inventory file first, then this one again.`) : null,
        h('p.muted', { style: { marginBottom: 0 } }, 'Records you added in the hub are never touched.')),
      actions: [
        h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
        h('button.btn.primary', { type: 'button', onclick: async () => {
          close();
          const now = new Date().toISOString();
          const ops = [
            ...data.clients.map(({ id, ...c }) => ({ coll: 'clients', id, data: { ...c, createdAt: c.createdAt || now, updatedAt: now } })),
            ...data.jobs.map(({ id, ...j }) => ({ coll: 'jobs', id, data: { ...j, createdAt: j.createdAt || now, updatedAt: now } })),
            ...data.items.filter((i) => !store.item(i.id)).map(({ id, ...i }) => ({ coll: 'items', id, data: { ...i, createdAt: i.createdAt || now, updatedAt: now } })),
            ...data.stockMoves.map(({ id, ...m }) => ({ coll: 'stockMoves', id, data: { ...m, createdAt: now } })),
          ];
          toast(`Importing ${ops.length} records…`);
          await store.importDocs(ops);
          toast(`Imported ${what}`);
        } }, 'Import'),
      ],
    });
    file.value = '';
  });

  const removeBtn = imported.clients + imported.jobs + imported.items + imported.history > 0 ? h('button.btn.ghost.danger', { type: 'button', onclick: async () => {
    if (!(await confirmSheet({ title: 'Remove imported records?', message: `Remove ${plural(imported.jobs, 'job')}, ${plural(imported.clients, 'client')}, the stock items and the past purchase and job history that came from Airtable. Anything you created in the hub stays, and so does stock that has moves recorded against it.`, confirmLabel: 'Remove' }))) return;
    const moved = new Set(store.stockMoves().filter((m) => !isHistory(m)).map((m) => m.itemId));
    const ops = [
      ...store.stockMoves().filter((m) => isHistory(m) && m.source === 'airtable').map((m) => ({ type: 'delete', coll: 'stockMoves', id: m.id })),
      ...store.items().filter((i) => i.source === 'airtable' && !moved.has(i.id)).map((i) => ({ type: 'delete', coll: 'items', id: i.id })),
      ...store.jobs().filter((j) => j.legacy?.source === 'airtable').map((j) => ({ type: 'delete', coll: 'jobs', id: j.id })),
      ...store.clients().filter((c) => c.source === 'airtable' && !store.jobsForClient(c.id).some((j) => j.legacy?.source !== 'airtable')).map((c) => ({ type: 'delete', coll: 'clients', id: c.id })),
    ];
    await store.importDocs(ops);
    toast('Imported records removed');
  } }, icon('trash', { size: 18 }), 'Remove imported records') : null;

  const ts = store.timeEntries().filter((t) => t.source === 'tsheets');
  const tsJobs = store.jobs().filter((j) => j.source === 'tsheets');
  const removeTs = ts.length ? h('button.btn.ghost.danger', { type: 'button', onclick: async () => {
    if (!(await confirmSheet({ title: 'Remove TSheets time?', message: `Remove ${plural(ts.length, 'imported time entry', 'imported time entries')} and the ${plural(tsJobs.length, 'job')} the import made (unless they have hub time, stock or costs). Time you clocked in the hub stays.`, confirmLabel: 'Remove' }))) return;
    const keep = new Set([...store.timeEntries().filter((t) => t.source !== 'tsheets').map((t) => t.jobId), ...store.stockMoves().map((m) => m.jobId), ...store.jobCosts().map((c) => c.jobId)]);
    await store.importDocs([
      ...ts.map((t) => ({ type: 'delete', coll: 'timeEntries', id: t.id })),
      ...tsJobs.filter((j) => !keep.has(j.id)).map((j) => ({ type: 'delete', coll: 'jobs', id: j.id })),
    ]);
    toast('TSheets time removed');
  } }, icon('trash', { size: 18 }), 'Remove TSheets time') : null;

  const eqImported = store.equipment().filter((e) => e.source === 'airtable').length;
  return section('Import', 'Load clients, jobs, stock, stock history, equipment, TSheets time, Todoist tasks or old Gantt projects from an import file: your Airtable and Todoist files (.json), the equipment file (.zip), an old Gantt Backup (.json) or a TSheets timesheet export (.csv). Importing the same file twice never duplicates.',
    h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' } },
      file,
      h('label.btn.primary', { for: 'import-file', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, icon('upload', { size: 18 }), 'Choose import file'),
      h('span.muted', imported.jobs + imported.items + imported.history ? `From Airtable in the hub now: ${plural(imported.jobs, 'job')}, ${plural(imported.clients, 'client')}, ${plural(imported.items, 'stock item')}, ${plural(imported.history, 'past purchase or job use', 'past purchases and job uses')}.` : 'Nothing imported yet.'),
      removeBtn),
    eqImported ? h('p.muted', { style: { margin: '10px 0 0' } }, `From Airtable Workshop Contents: ${plural(eqImported, 'machine')}.`, ' ', h('button.linkish', { type: 'button', onclick: () => removeImportedEquipment() }, 'Remove imported equipment')) : null,
    ts.length ? h('p.muted', { style: { margin: '10px 0 0' } }, `From TSheets: ${plural(ts.length, 'time entry', 'time entries')}, ${plural(tsJobs.length, 'job')} made by the import.`, ' ', removeTs) : null,
    status);
}

function exportBackup() {
  const data = {
    format: 'syzygy-hub-backup', version: 1, exportedAt: new Date().toISOString(),
    settings: store.settings(), clients: store.clients(), jobs: store.jobs(),
    items: store.items(), stockMoves: store.stockMoves(), purchaseOrders: store.purchaseOrders(), jobCosts: store.jobCosts(), timeEntries: store.timeEntries(),
    tasks: store.tasks(), blocks: store.blocks(), equipment: store.equipment(),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `syzygy-hub-backup-${data.exportedAt.slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Keith's own templates, saved from a job's form.
function savedTemplatesSection(section, s) {
  const list = [...(s.templates || [])].sort((a, b) => a.name.localeCompare(b.name));
  return section('Job templates', 'Phases and tasks you saved from a job. Bring one into any job with "Use a template" on its Edit screen.',
    list.length ? h('div', list.map((t) => h('div', { style: { display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)' } },
      h('span', h('span', { style: { fontWeight: 500 } }, t.name), h('span.muted', { style: { fontSize: '13px' } }, ` · ${countText(t.phases)}`)),
      h('a.btn', { href: `#/templates/${t.id}` }, 'Edit'),
      h('button.btn', { type: 'button', 'aria-label': `Delete template ${t.name}`, onclick: () => store.saveSettings({ templates: (store.settings().templates || []).filter((x) => x.id !== t.id) }, `Template "${t.name}" deleted`) }, 'Delete'))))
      : h('p.muted', { style: { margin: 0 } }, 'None yet. Open a job, go to Phases and tasks, then "Save as template".'));
}

// Job type templates: phases with hours for one job type, built with Ask Claude from past jobs.
function typeTemplatesSection(section, s) {
  const tt = [...(s.typeTemplates || [])].sort((a, b) => a.type.localeCompare(b.type));
  const total = (phases) => phases.filter((p) => p.on !== false && p.billable !== false).reduce((a, p) => a + (p.estMinutes || 0), 0);
  return section('Templates by kind of job', 'Phases with hours, built from your past jobs. They are in the list when you press "Use a template" on a job. Ask Claude to build one.',
    tt.length ? h('div', tt.map(({ type: t, phases, basis }) => h('div', { style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)' } },
      h('span', h('span', { style: { fontWeight: 500 } }, t), h('span.muted', { style: { fontSize: '13px' } }, ` · ${plural(phases.length, 'phase')} · ${Math.round(total(phases) / 6) / 10} h${basis ? ` · ${basis}` : ''}`)),
      h('button.btn', { type: 'button', onclick: async () => {
        if (await confirmSheet({ title: `Remove the ${t} template?`, message: 'Existing jobs don\'t change.', confirmLabel: 'Remove' })) {
          store.saveSettings({ typeTemplates: (store.settings().typeTemplates || []).filter((x) => x.type !== t) }, `${t} template removed`);
        }
      } }, 'Remove'))))
      : h('p.muted', { style: { margin: 0 } }, 'None yet.'));
}
