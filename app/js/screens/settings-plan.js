// Settings for Phase 4: working day, projects, finishing schedules and Google Calendar.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as gcal from '../data/gcal.js';
import { hhmm, toHHMM, span, DEFAULT_FINISHING } from '../lib/plan.js';
import { slug } from '../lib/tsheets.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

const WEEK = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

export function calendarSection(section, s) {
  const start = h('input.input.num', { type: 'time', step: 900, value: s.workingDay?.start || '07:00', style: { textAlign: 'left', maxWidth: '150px' } });
  const end = h('input.input.num', { type: 'time', step: 900, value: s.workingDay?.end || '17:00', style: { textAlign: 'left', maxWidth: '150px' } });
  const save = () => { const a = hhmm(start.value); const b = hhmm(end.value); if (a != null && b != null && b > a) store.saveSettings({ workingDay: { start: toHHMM(a), end: toHHMM(b) } }, 'Working day changed'); };
  start.addEventListener('change', save); end.addEventListener('change', save);
  const snap = h('select.input', { style: { maxWidth: '150px' }, onchange: (e) => store.saveSettings({ snapMinutes: Number(e.target.value) }, 'Snap changed') },
    [5, 10, 15, 30].map((m) => h('option', { value: m, selected: (s.snapMinutes || 15) === m }, `${m} minutes`)));
  const days = new Set(s.workDays || [1, 2, 3, 4, 5]);
  return section('Calendar and tasks', '"Copy to tomorrow morning" puts the copy at the start of the next working day. Push later warns when a day runs past its end.',
    h('div', { style: { display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'end' } },
      h('label.field', 'Working day starts', start), h('label.field', 'and ends', end), h('label.field', 'Snap to', snap)),
    h('div', { style: { marginTop: '16px' } }, h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '6px' } }, 'Working days'),
      h('div.chips', WEEK.map(([n, l]) => h('button.filter', { type: 'button', 'aria-pressed': String(days.has(n)), onclick: () => {
        if (days.has(n)) days.delete(n); else days.add(n);
        if (!days.size) return;
        store.saveSettings({ workDays: [...days].sort() }, 'Working days changed');
      } }, l)))));
}

const CATS = ['job', 'admin', 'design', 'app', 'exer', 'read', 'pers', 'turn', 'cnc', 'shop'];
export function projectsSection(section, s) {
  const list = structuredClone(s.projects);
  const save = (label) => store.saveSettings({ projects: list }, label);
  const name = h('input.input', { placeholder: 'New project', style: { maxWidth: '260px' } });
  const used = new Map();
  for (const t of store.tasks()) if (t.projectId) used.set(t.projectId, (used.get(t.projectId) || 0) + 1);
  return section('Projects', 'Buckets for tasks and blocks that aren\'t a client job: personal, workshop jigs, CNC, the business. The colour is the calendar category new blocks get.',
    h('div', list.map((p, i) => h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)', flexWrap: 'wrap' } },
      h(`span.cat-dot.cat-${p.cat || 'admin'}`),
      h('input.input', { value: p.name, 'aria-label': 'Project name', style: { maxWidth: '260px' }, onchange: (e) => { if (e.target.value.trim()) { list[i].name = e.target.value.trim(); save('Project renamed'); } } }),
      h('select.input', { 'aria-label': 'Calendar category', style: { width: 'auto' }, onchange: (e) => { list[i].cat = e.target.value; save('Project category changed'); } },
        CATS.map((k) => h('option', { value: k, selected: k === (p.cat || 'admin') }, s.categories.find((c) => c.id === k)?.label || k))),
      h('span.muted', { style: { fontSize: '13px' } }, used.get(p.id) ? `${used.get(p.id)} task${used.get(p.id) === 1 ? '' : 's'}` : ''),
      used.get(p.id) ? null : h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${p.name}`, onclick: () => { list.splice(i, 1); save(`Removed ${p.name}`); } }, icon('trash', { size: 18 }))))),
    h('div', { style: { display: 'flex', gap: '12px', marginTop: '12px', flexWrap: 'wrap' } }, name,
      h('button.btn', { type: 'button', onclick: () => {
        const n = name.value.trim();
        if (!n || list.some((p) => p.id === slug(n))) return;
        list.push({ id: slug(n), name: n, cat: 'admin' });
        save(`Added ${n}`);
      } }, icon('plus', { size: 18 }), 'Add project')));
}

export function finishingSection(section, s) {
  const tpls = structuredClone(s.finishingTemplates || []);
  const save = (label) => store.saveSettings({ finishingTemplates: tpls }, label);
  return section('Finishing schedules', 'Replaces the Spray Schedule calendar. From a job\'s Tasks tab, "Add finishing schedule" lays the steps on the calendar with the cure gaps left free.',
    h('div', tpls.map((t, i) => h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--line)', flexWrap: 'wrap' } },
      h('span', { style: { flex: 1, minWidth: '200px' } }, h('strong', t.name), h('span.muted', { style: { display: 'block', fontSize: '13px' } },
        `${t.steps.length} steps · ${span(t.steps.reduce((a, x) => a + (x.minutes || 0), 0))} work · ${span(t.steps.reduce((a, x) => a + (x.waitMinutes || 0), 0))} cure${t.finishes?.length ? ` · ${t.finishes.length} finishes` : ''}`)),
      h('button.btn', { type: 'button', onclick: () => editFinishing(t, (nt) => { tpls[i] = nt; save('Finishing template changed'); }) }, 'Edit'),
      h('button.icon-btn', { type: 'button', 'aria-label': `Delete ${t.name}`, onclick: async () => { if (await confirmSheet({ title: `Delete ${t.name}?`, message: 'Schedules already on the calendar stay.' })) { tpls.splice(i, 1); save('Finishing template deleted'); } } }, icon('trash', { size: 18 }))))),
    h('div', { style: { display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap' } },
      h('button.btn', { type: 'button', onclick: () => editFinishing({ id: `fin-${Date.now().toString(36)}`, name: 'New finishing schedule', steps: [{ name: 'Set up', minutes: 30, waitMinutes: 0 }], finishes: [] }, (nt) => { tpls.push(nt); save('Finishing template added'); }) }, icon('plus', { size: 18 }), 'New template'),
      tpls.length ? null : h('button.btn', { type: 'button', onclick: () => store.saveSettings({ finishingTemplates: DEFAULT_FINISHING }, 'Finishing template added') }, 'Add the example template')));
}

function editFinishing(tpl, onSave) {
  const t = structuredClone(tpl);
  t.finishes ||= [];
  const name = h('input.input', { value: t.name });
  const body = h('div', { style: { display: 'grid', gap: '14px' } });
  const items = store.items().filter((x) => !x.archived && /finish|paint|primer|lacquer|stain|coat|sealer|conversion|varnish/i.test(`${x.type || ''} ${x.category || ''} ${x.name}`)).sort((a, b) => a.name.localeCompare(b.name));
  const draw = () => {
    clear(body);
    body.append(h('label.field', 'Name', name),
      h('div', { style: { fontSize: '13px', fontWeight: 500 } }, 'Steps (minutes of work, then minutes of cure before the next step)'),
      t.steps.map((st, i) => h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 80px 80px 44px', gap: '8px', alignItems: 'center' } },
        h('input.input', { value: st.name, 'aria-label': 'Step', onchange: (e) => { st.name = e.target.value; } }),
        h('input.input.num', { value: st.minutes || 0, inputmode: 'numeric', 'aria-label': 'Minutes', title: 'Minutes of work', onchange: (e) => { st.minutes = Math.max(5, Number(e.target.value) || 0); } }),
        h('input.input.num', { value: st.waitMinutes || 0, inputmode: 'numeric', 'aria-label': 'Cure minutes', title: 'Cure minutes after', onchange: (e) => { st.waitMinutes = Math.max(0, Number(e.target.value) || 0); } }),
        h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${st.name}`, onclick: () => { t.steps.splice(i, 1); draw(); } }, icon('close', { size: 18 })))),
      h('button.btn', { type: 'button', onclick: () => { t.steps.push({ name: '', minutes: 60, waitMinutes: 0 }); draw(); } }, icon('plus', { size: 18 }), 'Add step'),
      h('div', { style: { fontSize: '13px', fontWeight: 500 } }, 'Finishes it uses (offered as a pull to the job when the schedule is done)'),
      t.finishes.map((f, i) => h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 90px 44px', gap: '8px', alignItems: 'center' } },
        h('select.input', { 'aria-label': 'Finish', onchange: (e) => { f.itemId = e.target.value; } }, h('option', { value: '' }, 'Pick a finish'), (items.length ? items : store.items().filter((x) => !x.archived)).map((x) => h('option', { value: x.id, selected: x.id === f.itemId }, x.name))),
        h('input.input.num', { value: f.qty ?? 1, inputmode: 'decimal', 'aria-label': 'Quantity', onchange: (e) => { f.qty = Number(e.target.value) || 0; } }),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Remove finish', onclick: () => { t.finishes.splice(i, 1); draw(); } }, icon('close', { size: 18 })))),
      h('button.btn', { type: 'button', onclick: () => { t.finishes.push({ itemId: '', qty: 1 }); draw(); } }, icon('plus', { size: 18 }), 'Add finish'));
  };
  draw();
  const { close } = openSheet({
    title: 'Finishing template', body,
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: () => {
      t.name = name.value.trim() || t.name;
      t.steps = t.steps.filter((x) => x.name.trim());
      t.finishes = t.finishes.filter((x) => x.itemId);
      onSave(t); close();
    } }, 'Save')],
  });
}

// ---------- Google Calendar ----------
let calendarsCache = null;
export function googleSection(section, s) {
  const g = s.google || {};
  const st = gcal.getStatus();
  const box = h('div', { style: { display: 'grid', gap: '14px' } });
  const demo = store.backendKind() !== 'firestore';
  const statusLine = () => {
    if (demo) return h('p.notice', icon('warn'), 'Google Calendar works in the real hub, not in demo mode.');
    if (st.kind === 'needs-setup') return h('p.notice', icon('warn'), 'The hub\'s Google helper isn\'t deployed yet. Follow the one-time steps below.');
    if (st.connected === null) return h('p.muted', { style: { margin: 0 } }, 'Checking…');
    if (!st.connected) return h('p', { style: { margin: 0 } }, 'Not connected.');
    return h('p', { style: { margin: 0, display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('span.chip.st-good', icon('check'), 'Connected'), st.email ? h('span.muted', st.email) : null,
      st.lastSync ? h('span.muted', `· last sync ${st.lastSync.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`) : null,
      st.kind === 'error' ? h('span.neg', `· ${st.message}`) : null);
  };
  if (!demo && st.connected === null && st.kind !== 'needs-setup') gcal.checkServer();

  const connectBtn = h('button.btn.primary', { type: 'button', disabled: demo, onclick: async () => {
    connectBtn.disabled = true;
    try { await gcal.connect(); calendarsCache = null; toast('Google Calendar connected'); } catch (e) { toast(e.message || 'Could not connect'); } finally { connectBtn.disabled = false; }
  } }, icon('calendar', { size: 18 }), st.connected ? 'Connect again' : 'Connect Google Calendar');

  const pickers = h('div', { style: { display: 'grid', gap: '14px' } });
  if (st.connected) {
    const load = calendarsCache ? Promise.resolve(calendarsCache) : gcal.listCalendars().then((c) => (calendarsCache = c));
    pickers.append(h('p.muted', { style: { margin: 0 } }, 'Loading your calendars…'));
    load.then((cals) => {
      clear(pickers);
      const own = cals.filter((c) => ['owner', 'writer'].includes(c.role));
      const cur = g.calendarId || '';
      pickers.append(
        h('label.field', 'Your calendar (blocks are written here; Gwen sees it if she does today)',
          h('select.input', { onchange: async (e) => {
            const id = e.target.value;
            if (cur && id !== cur && !(await confirmSheet({ title: 'Switch calendar?', message: 'New and changed blocks go to the new calendar. Blocks already in the old one stay there.', confirmLabel: 'Switch', danger: false }))) { e.target.value = cur; return; }
            store.saveSettings({ google: { ...g, calendarId: id } }, id ? 'Google calendar chosen' : 'Google sync turned off');
            setTimeout(() => gcal.syncNow(), 300);
          } },
          h('option', { value: '', selected: !cur }, 'Off: don\'t sync'),
          own.map((c) => h('option', { value: c.id, selected: c.id === cur }, `${c.name}${c.primary ? ' (main)' : ''}`)))),
        h('div', h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '6px' } }, 'Also show (read-only, drawn dashed)'),
          h('div.chips', cals.filter((c) => c.id !== cur).map((c) => {
            const on = (g.showCalendars || []).includes(c.id);
            return h('button.filter', { type: 'button', 'aria-pressed': String(on), onclick: () => {
              const set = new Set(g.showCalendars || []);
              if (on) set.delete(c.id); else set.add(c.id);
              store.saveSettings({ google: { ...g, showCalendars: [...set] } }, on ? `Stopped showing ${c.name}` : `Showing ${c.name}`);
              setTimeout(() => gcal.syncNow(), 300);
            } }, on ? icon('check', { size: 16 }) : null, c.name);
          }))),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '44px' } },
          h('span.switch', h('input', { type: 'checkbox', checked: g.importAsBlocks !== false, onchange: (e) => { store.saveSettings({ google: { ...g, importAsBlocks: e.target.checked } }, 'Google setting changed'); setTimeout(() => gcal.syncNow(), 300); } }), h('span')),
          h('span', 'Events made in Google become blocks you can drag here', h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, 'Off: they show read-only, like Gwen\'s.'))),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
          h('button.btn', { type: 'button', disabled: !cur, onclick: () => gcal.syncNow().then(() => toast('Synced with Google Calendar')) }, icon('sync', { size: 18 }), 'Sync now'),
          h('button.btn.ghost.danger', { type: 'button', onclick: async () => {
            if (!(await confirmSheet({ title: 'Disconnect Google Calendar?', message: 'The hub stops syncing. Blocks stay in the hub and events stay in Google.', confirmLabel: 'Disconnect' }))) return;
            try { await gcal.disconnect(); toast('Disconnected'); } catch (e) { toast(e.message); }
          } }, 'Disconnect')));
    }).catch((e) => { clear(pickers).append(h('p.neg', `Couldn't list your calendars: ${e.message}`)); });
  }

  box.append(statusLine(), h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, connectBtn), pickers, setupSteps(st));
  return section('Google Calendar', 'Two-way sync with one Google calendar, replacing the Todoist calendars. Blocks you make here appear in Google; events made in Google appear here. Syncs every 5 minutes while the hub is open, and soon after each change.', box);
}

function setupSteps(st) {
  const pid = store.projectId() || 'syzygy-hub';
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  return h('details.hist-more', { open: st.kind === 'needs-setup' ? true : null },
    h('summary', 'One-time setup (about 15 minutes)'),
    h('ol', { style: { margin: '8px 0 0', paddingLeft: '22px', display: 'grid', gap: '8px', lineHeight: 1.5 } },
      h('li', 'Turn on the Calendar API: ', link(`https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=${pid}`, 'Google Calendar API'), ' > Enable.'),
      h('li', 'Open ', link(`https://console.cloud.google.com/auth/clients?project=${pid}`, 'Google Auth Platform > Clients'), ', click "Web client (auto created by Google Service)". Under Authorized JavaScript origins add ', h('code', 'https://syzygywoodworks.com'), ', Save. Copy the Client ID and the Client secret.'),
      h('li', 'On ', link(`https://console.cloud.google.com/auth/audience?project=${pid}`, 'Audience'), ', if it says Testing, click Publish app (otherwise Google disconnects you every 7 days).'),
      h('li', 'In a terminal in the repo folder: ', h('code', 'npm install -g firebase-tools'), ', ', h('code', 'firebase login'), ', ', h('code', 'cd functions && npm install && cd ..'), ', ', h('code', 'firebase functions:secrets:set GOOGLE_CLIENT_SECRET'), ' (paste the secret), then ', h('code', 'firebase deploy --only functions'), '. It asks once for your Google address and the Client ID.'),
      h('li', 'Back here: Connect Google Calendar, then pick your calendar and Gwen\'s to show. Google warns the app is unverified: click Continue (it\'s yours).')));
}
