// Ask Claude: the conversation, the tool loop, and applying the proposals Keith approves.
//
// Flow for one question:
//   1. Keith's words (plus any photo or PDF) go on the end of the conversation.
//   2. The hub's Cloud Function claudeAsk sends the conversation to Claude with the API key (which
//      never reaches the browser) and returns Claude's reply.
//   3. When Claude asks for a tool, this file runs it here, against the data already on the device
//      (lib/claude-tools.js), and sends the result back. Repeat until Claude has an answer.
//   4. propose_* tools never write: they become cards. Approve writes through the store with an undo
//      label, like any other edit in the hub. Reject does nothing. Claude hears which on the next turn.
//
// The conversation lives in memory for this session. Assistant turns are sent back exactly as Claude
// returned them (the API needs its thinking blocks unchanged).
import * as store from './store.js';
import * as planner from './planner.js';
import * as deliveries from './deliveries.js';
import { SYSTEM_PROMPT, TOOLS, isProposal, runReadTool, buildProposal } from '../lib/claude-tools.js';
import { newId } from '../lib/ids.js';
import { nextPoNumber } from '../lib/inventory.js';
import { todayIso } from '../lib/format.js';
import { putFile } from './files.js';

const MAX_ROUNDS = 16;          // tool round trips for one question
const MAX_RESULT_CHARS = 60000; // one tool result

const TOOL_WORDS = {
  hub_overview: 'Reading the hub settings', find_jobs: 'Looking through jobs', job_detail: 'Opening a job',
  shop_rate_report: 'Running the shop rate report', time_summary: 'Adding up hours', find_items: 'Searching inventory',
  item_history: 'Reading an item\'s history', find_clients: 'Looking up clients', purchase_orders: 'Checking open orders',
  find_deliveries: 'Checking deliveries', find_tasks: 'Looking through tasks', calendar: 'Reading the calendar',
};

/** What the tools read: the store, and the planner's view of tasks and time blocks. */
const {
  sittings, nextLength, openTasks, jobsWithTasks, jobName, phaseName, ownerLabel, blockKind, blockDone, lists, dayStartMin, dayEndMin,
} = planner;
const planDb = { ...store, sittings, nextLength, openTasks, jobsWithTasks, jobName, phaseName, ownerLabel, blockKind, blockDone, lists, dayStartMin, dayEndMin };

const state = {
  messages: [],   // the API conversation
  view: [],       // what the panel shows: { kind: 'user'|'claude'|'proposal'|'error'|'note', ... }
  busy: false,
  activity: '',
  notes: [],      // approvals and rejections to tell Claude with the next message
  costMicros: 0,  // this conversation
  monthMicros: null,
  lastFile: null, // the newest photo or PDF Keith attached: { blob, type, name }
};
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() { listeners.forEach((f) => f()); }
export const getState = () => state;

export function newChat() {
  if (state.busy) return;
  Object.assign(state, { messages: [], view: [], notes: [], costMicros: 0, lastFile: null, activity: '' });
  changed();
}

// ---------- the Cloud Function ----------
class AskError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
async function callAsk(payload) {
  const pid = store.projectId();
  if (!pid) throw new AskError('Ask Claude needs the hub signed in to Firebase. It doesn\'t run in demo mode.', 'demo');
  const idt = await store.idToken();
  let res;
  try {
    res = await fetch(`https://us-central1-${pid}.cloudfunctions.net/claudeAsk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idt}` },
      body: JSON.stringify({ data: payload }),
    });
  } catch {
    throw new AskError(navigator.onLine ? 'Could not reach Claude\'s helper. Has it been deployed? (docs/ASK-CLAUDE-SETUP.md)' : 'You\'re offline. Ask Claude needs a connection.', navigator.onLine ? 'not-deployed' : 'offline');
  }
  if (res.status === 404) throw new AskError('Claude\'s helper isn\'t deployed yet. Follow docs/ASK-CLAUDE-SETUP.md, then try again.', 'not-deployed');
  const body = await res.json().catch(() => ({}));
  if (body.error) throw new AskError(body.error.message || 'Claude\'s helper had a problem', String(body.error.status || '').toLowerCase());
  return body.result;
}

// ---------- files ----------
const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** Shrink a photo to what Claude reads best (1568 px on the long side) as a JPEG. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That photo could not be opened.')); i.src = url; });
    const k = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}

/** Turn a picked file into { block, blob, type, name, preview } for the message. */
export async function prepareFile(file) {
  if (file.type === 'application/pdf') {
    if (file.size > 20 * 1024 * 1024) throw new Error('That PDF is over 20 MB. Try a smaller one.');
    return { blob: file, type: file.type, name: file.name, preview: null, block: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await toBase64(file) } } };
  }
  if (!file.type.startsWith('image/')) throw new Error('Attach a photo or a PDF.');
  const blob = await shrink(file);
  return { blob, type: 'image/jpeg', name: file.name, preview: URL.createObjectURL(blob), block: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await toBase64(blob) } } };
}

// ---------- the conversation ----------
/** Claude has no clock of its own. */
function nowText(d = new Date()) {
  return `Now: ${d.toLocaleDateString('en-US', { weekday: 'long' })} ${todayIso()}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`;
}
function screenContext() {
  const hash = location.hash;
  let m = hash.match(/^#\/jobs\/([^/?]+)/);
  if (m && store.job(m[1])) return `Keith has the job "${store.job(m[1]).name}" open (jobId ${m[1]}).`;
  m = hash.match(/^#\/inventory\/([^/?]+)/);
  if (m && store.item(m[1])) return `Keith has the inventory item "${store.item(m[1]).name}" open (itemId ${m[1]}).`;
  m = hash.match(/^#\/purchasing\/([^/?]+)/);
  if (m && store.purchaseOrder(m[1])) return `Keith has purchase order ${store.purchaseOrder(m[1]).number || ''} open (poId ${m[1]}).`;
  m = hash.match(/^#\/clients\/([^/?]+)/);
  if (m && store.client(m[1])) return `Keith has the client "${store.client(m[1]).name}" open (clientId ${m[1]}).`;
  const section = hash.replace(/^#\//, '').split(/[/?]/)[0];
  return section ? `Keith is on the ${section} screen.` : '';
}

/** Ask Claude something. file: the result of prepareFile, or null. */
export async function ask(text, file = null) {
  text = (text || '').trim();
  if (state.busy || (!text && !file)) return;
  const intro = [...state.notes];
  state.notes = [];
  const ctx = screenContext();
  const content = [];
  if (file) content.push(file.block);
  const words = text || (file ? 'Here is a receipt. Please read it and propose how to record it.' : '');
  content.push({ type: 'text', text: [...intro, `(${[nowText(), ctx].filter(Boolean).join(' ')})`, words].filter(Boolean).join('\n\n') });
  state.messages.push({ role: 'user', content });
  state.view.push({ kind: 'user', text: words, preview: file?.preview || null, fileName: file && !file.preview ? file.name : null });
  if (file) state.lastFile = { blob: file.blob, type: file.type, name: file.name };
  state.busy = true;
  state.activity = 'Thinking';
  changed();

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await callAsk({ system: SYSTEM_PROMPT, tools: TOOLS, messages: state.messages });
      state.costMicros += res.costMicros || 0;
      if (res.monthMicros != null) state.monthMicros = res.monthMicros;
      state.messages.push({ role: 'assistant', content: res.content });
      const said = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim();
      if (said) state.view.push({ kind: 'claude', text: said });

      if (res.stop_reason === 'refusal') {
        state.view.push({ kind: 'error', text: 'Claude declined to answer that one. Try asking another way.' });
        break;
      }
      if (res.stop_reason === 'max_tokens') {
        state.view.push({ kind: 'note', text: 'Claude ran out of room for that answer. Ask it to carry on, or to be briefer.' });
        break;
      }
      const calls = res.content.filter((b) => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || !calls.length) break;

      const results = [];
      for (const call of calls) {
        if (isProposal(call.name)) {
          try {
            const p = buildProposal(call.name, call.input, planDb);
            const id = state.view.filter((v) => v.kind === 'proposal').length + 1;
            state.view.push({ kind: 'proposal', id, p, call, status: 'pending', file: call.name === 'propose_purchase' ? state.lastFile : null });
            results.push({ type: 'tool_result', tool_use_id: call.id, content: `Shown to Keith as proposal card ${id} with Approve and Reject. Nothing is saved unless he approves; you'll hear which he chose.${p.tell ? ` The card also says: ${p.tell}` : ''}` });
          } catch (e) {
            results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: `Not shown to Keith: ${e.message}` });
          }
        } else {
          state.activity = TOOL_WORDS[call.name] || 'Looking things up';
          changed();
          let out = JSON.stringify(runReadTool(call.name, call.input, planDb));
          if (out.length > MAX_RESULT_CHARS) out = out.slice(0, MAX_RESULT_CHARS) + ' ... [cut: ask for fewer rows with a narrower filter or a limit]';
          results.push({ type: 'tool_result', tool_use_id: call.id, content: out });
        }
      }
      state.messages.push({ role: 'user', content: results });
      state.activity = 'Thinking';
      changed();
      if (round === MAX_ROUNDS - 1) state.view.push({ kind: 'note', text: 'Claude stopped after a lot of lookups. Ask it to carry on if it isn\'t finished.' });
    }
  } catch (e) {
    console.error(e);
    state.view.push({ kind: 'error', text: e.message || String(e) });
    // If the turn never reached Claude, take it back off so a retry doesn't send it twice.
    const last = state.messages[state.messages.length - 1];
    if (last?.role === 'user' && last.content === content) { state.messages.pop(); state.notes = intro; }
  } finally {
    state.busy = false;
    state.activity = '';
    changed();
  }
}

// ---------- proposals ----------
export function reject(v) {
  if (v.status !== 'pending') return;
  v.status = 'rejected';
  state.notes.push(`(Keith rejected proposal ${v.id}: ${v.p.title}.)`);
  changed();
}

/** Approve: write it through the store (one undo step). Returns a hash route to open, if any. */
export function approve(v) {
  if (v.status !== 'pending') return null;
  // The calendar and the lists change while a card waits: check that it still holds.
  if (RECHECK.has(v.p.kind)) buildProposal(v.call.name, v.call.input, planDb);
  const go = APPLY[v.p.kind](v.p.data, v.p.title, v);
  v.status = 'approved';
  state.notes.push(`(Keith approved proposal ${v.id}: ${v.p.title}.)`);
  changed();
  return go;
}

const RECHECK = new Set(['deliveries', 'tasks', 'block']);
const label = (title) => `Claude: ${title}`;

const APPLY = {
  // These stay on the screen he's on: there are often several cards to go through.
  deliveries(d, title) {
    const activityId = deliveries.activityChoices().start;
    deliveries.addMany(d.map(({ fields, time }) => ({ fields, time: time && { ...time, activityId } })), label(title));
    return null;
  },
  tasks(d, title) {
    planner.createTasks(d, label(title));
    return null;
  },
  block(d, title) {
    const { picks, repeat, fixed, notes, jobId, phase, activityId, partId, date, a, b } = d;
    if (!jobId && !activityId) { // for one task
      const [p] = picks;
      planner.addSitting((p.id && store.task(p.id)) || p, date, a, b - a, { extra: { fixed, notes }, label: label(title) });
      return null;
    }
    const act = store.activity(activityId);
    planner.saveBlock(null, {
      title: act ? planner.activityTitle(activityId, partId) : planner.blockTitle(jobId), cat: act ? act.cat : 'job',
      jobId, projectId: null, phase, activityId, partId, address: fixed && jobId ? planner.jobAddress(jobId) : '', notes, fixed, startClock: false, date, a, b,
    }, picks.length ? picks : null, [], { repeat, label: label(title) });
    return null;
  },
  purchase(d, title, v) {
    const ops = [];
    const lines = d.lines.map((l) => {
      if (!l.newItem) return l;
      const id = newId();
      ops.push({ type: 'create', coll: 'items', id, data: { ...l.newItem, supplier: d.supplier, code: '', lowAt: null, notes: '', archived: false, onHand: 0, avgCostCents: null, lastPriceCents: l.unitCents } });
      return { ...l, itemId: id };
    });
    const draftReceipt = { invoiceNo: d.invoiceNo || '', date: d.date || todayIso(), taxCents: d.taxCents, freightCents: d.freightCents, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitCents: l.unitCents })) };
    const file = v.file;
    const attachment = file ? { path: `receipts/${newId(12)}.${file.type === 'application/pdf' ? 'pdf' : 'jpg'}`, type: file.type, name: file.name || 'receipt', by: 'claude' } : null;
    let poId = d.poId;
    if (poId) {
      const po = store.purchaseOrder(poId);
      const poLines = structuredClone(po.lines || []);
      for (const l of lines) {
        const open = poLines.some((x) => x.itemId === l.itemId && (x.received || 0) < x.qty);
        if (!open) poLines.push({ itemId: l.itemId, qty: l.qty, poPriceCents: l.unitCents, received: 0 });
      }
      ops.push({ type: 'merge', coll: 'purchaseOrders', id: poId, data: { lines: poLines, draftReceipt, ...(po.status === 'list' ? { status: 'ordered', number: po.number || nextPoNumber(store.purchaseOrders().map((p) => p.number)), orderedAt: todayIso() } : {}), ...(attachment ? { attachments: [...(po.attachments || []), attachment] } : {}) } });
    } else {
      poId = newId();
      ops.push({ type: 'create', coll: 'purchaseOrders', id: poId, data: {
        status: 'ordered', number: nextPoNumber(store.purchaseOrders().map((p) => p.number)), supplier: d.supplier || '', orderedAt: d.date || todayIso(),
        lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, poPriceCents: l.unitCents, received: 0 })), draftReceipt, attachments: attachment ? [attachment] : [],
      } });
    }
    store.batch(ops, label(title));
    if (attachment && store.files()) putFile(attachment.path, file.blob, file.type).catch((e) => console.warn('receipt upload', e));
    return `/purchasing/${poId}`;
  },
  jobCost(d, title) {
    store.create('jobCosts', { source: 'claude', jobId: d.jobId, vendor: d.vendor, description: d.description, amountCents: d.amountCents, date: d.date || todayIso(), phase: null }, label(title));
    return `/jobs/${d.jobId}`;
  },
  template(d, title) {
    const s = store.settings();
    if (d.jobType) {
      const jobTypes = s.jobTypes.includes(d.jobType) ? s.jobTypes : [...s.jobTypes, d.jobType];
      store.saveSettings({ typeTemplates: [...(s.typeTemplates || []).filter((t) => t.type !== d.jobType), { type: d.jobType, phases: d.phases, basis: d.basis || '' }], jobTypes }, label(title));
    } else {
      store.saveSettings({ phaseTemplate: d.phases }, label(title));
    }
    return null;
  },
  estimate(d, title) {
    const note = d.basis ? `Estimate drafted with Claude: ${d.basis}` : '';
    if (d.jobId) {
      const j = store.job(d.jobId);
      store.update('jobs', d.jobId, { quoteCents: d.quoteCents, materialsEstimateCents: d.materialsEstimateCents, estMinutes: d.estMinutes, phaseHours: true, phases: d.phases, type: d.type || j.type || null, notes: [j.notes, note].filter(Boolean).join('\n\n') }, label(title));
      return `/jobs/${d.jobId}`;
    }
    const ops = [];
    let clientId = d.clientId;
    if (!clientId) { clientId = newId(); ops.push({ type: 'create', coll: 'clients', id: clientId, data: { name: d.newClientName, contactName: '', email: '', phone: '', address: '', notes: '' } }); }
    const jobId = newId();
    ops.push({ type: 'create', coll: 'jobs', id: jobId, data: { clientId, name: d.name, type: d.type || null, status: 'quoted', quoteCents: d.quoteCents, materialsEstimateCents: d.materialsEstimateCents, estMinutes: d.estMinutes, phaseHours: true, address: '', phases: d.phases, notes: note } });
    store.batch(ops, label(title));
    return `/jobs/${jobId}`;
  },
  shopRate(d, title) {
    store.saveSettings({ shopRateCents: d.shopRateCents }, label(title));
    return '/reports/shop-rate';
  },
};

/** Money spent, for the panel header. */
export function costText(micros) {
  if (micros == null) return '';
  const cents = micros / 10000;
  if (cents < 1) return 'under 1¢';
  if (cents < 100) return `${Math.round(cents)}¢`;
  return `$${(cents / 100).toFixed(2)}`;
}
