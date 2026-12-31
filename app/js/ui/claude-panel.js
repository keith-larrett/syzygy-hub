// Ask Claude panel (spec 5: a side panel on laptop and tablet, a sheet on phone; screens 24 and 27).
// Claude proposes, Keith approves: proposals are cards with Approve and Reject, nothing else writes.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { navigate } from '../lib/router.js';
import * as claude from '../data/claude.js';
import { toast } from './toast.js';

const SUGGESTIONS = [
  'How did my jobs this year do against the quote?',
  'Should I change my shop rate?',
  'Which jobs ran over their time estimate?',
  'Build a job template for built-ins from my past jobs',
  'Draft an estimate for a new mudroom built-in',
  'Which stock prices are stale or running low?',
  'What\'s on my calendar this week, and where is there room?',
  'What deliveries am I expecting?',
];

let panel = null;
let els = {};
let pending = null; // attached file waiting to send: result of claude.prepareFile

export function toggleClaude() { if (panel && !panel.hidden) closeClaude(); else openClaude(); }

export function openClaude() {
  if (!panel) build();
  panel.hidden = false;
  document.body.classList.add('claude-open');
  draw();
  setTimeout(() => els.input.focus(), 30);
}

/** Snap receipt (Purchasing): open the panel and the photo picker. */
export function snapReceipt() {
  openClaude();
  els.file.click();
}

export function closeClaude() {
  if (!panel) return;
  panel.hidden = true;
  document.body.classList.remove('claude-open');
}

function build() {
  els.cost = h('span.claude-cost.num');
  els.log = h('div.claude-log', { role: 'log', 'aria-live': 'polite' });
  els.input = h('textarea.input.claude-input', { rows: 1, placeholder: 'Ask, or add a delivery or task', 'aria-label': 'Ask Claude' });
  els.file = h('input', { type: 'file', accept: 'image/*,application/pdf', hidden: true });
  els.attachPreview = h('div.claude-attach', { hidden: true });
  els.send = h('button.btn.primary.claude-send', { type: 'button', 'aria-label': 'Send', onclick: send }, icon('chevronRight', { size: 20 }));

  els.input.addEventListener('input', grow);
  els.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  els.file.addEventListener('change', async () => {
    const f = els.file.files?.[0];
    els.file.value = '';
    if (!f) return;
    try { pending = await claude.prepareFile(f); drawAttachment(); els.input.focus(); } catch (e) { toast(e.message); }
  });

  panel = h('aside.claude-panel', { 'aria-label': 'Ask Claude', hidden: true },
    h('div.claude-head',
      icon('spark', { size: 20 }), h('strong', 'Claude'), h('span.muted', 'Duet'),
      els.cost,
      h('button.btn.ghost.claude-new', { type: 'button', onclick: () => { if (claude.getState().busy) return; pending = null; drawAttachment(); claude.newChat(); }, title: 'Start a new conversation' }, icon('plus', { size: 16 }), 'New chat'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close Ask Claude', onclick: closeClaude }, icon('close'))),
    els.log,
    h('div.claude-foot',
      els.attachPreview,
      h('div.claude-compose',
        h('button.icon-btn', { type: 'button', 'aria-label': 'Attach a receipt photo or PDF', title: 'Attach a receipt photo or PDF', onclick: () => els.file.click() }, icon('camera')),
        els.input, els.send, els.file)));
  document.body.append(panel);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden && panel.contains(document.activeElement)) closeClaude(); });
  claude.onChange(draw);
}

function grow() {
  if (!els.input.value) { els.input.style.height = ''; return; }
  els.input.style.height = 'auto';
  els.input.style.height = `${Math.min(160, els.input.scrollHeight)}px`;
}

function drawAttachment() {
  clear(els.attachPreview);
  els.attachPreview.hidden = !pending;
  if (!pending) return;
  els.attachPreview.append(
    pending.preview ? h('img', { src: pending.preview, alt: 'Attached photo' }) : h('span.claude-pdf', icon('attach', { size: 18 }), pending.name),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Remove attachment', onclick: () => { pending = null; drawAttachment(); } }, icon('close', { size: 18 })));
}

function send() {
  const st = claude.getState();
  if (st.busy) return;
  const text = els.input.value;
  if (!text.trim() && !pending) return;
  const file = pending;
  pending = null;
  els.input.value = '';
  grow();
  drawAttachment();
  claude.ask(text, file);
}

function draw() {
  if (!panel || panel.hidden) return;
  const st = claude.getState();
  els.cost.textContent = st.monthMicros != null ? `${claude.costText(st.monthMicros)} this month` : '';
  els.cost.title = st.costMicros ? `This conversation: about ${claude.costText(st.costMicros)}` : '';
  els.send.disabled = st.busy;
  clear(els.log);
  if (!st.view.length) {
    els.log.append(h('div.claude-empty',
      h('p', 'Ask about your jobs, hours, stock, deliveries, tasks and calendar. Claude can also add deliveries (paste tracking links and say which day), tasks and time blocks. Attach a receipt photo or PDF and Claude will propose how to record it.'),
      h('p.muted', 'Claude only reads. Anything it suggests changing comes as a card for you to approve or reject.'),
      h('div.claude-suggest', SUGGESTIONS.map((q) => h('button.btn', { type: 'button', onclick: () => { els.input.value = q; send(); } }, q)))));
  }
  for (const v of st.view) els.log.append(item(v));
  if (st.busy) els.log.append(h('div.claude-busy', h('span.dots', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), `${st.activity || 'Thinking'}...`));
  els.log.scrollTop = els.log.scrollHeight;
}

function item(v) {
  if (v.kind === 'user') {
    return h('div.claude-msg.me',
      v.preview ? h('img.claude-photo', { src: v.preview, alt: 'Receipt photo' }) : null,
      v.fileName ? h('span.claude-pdf', icon('attach', { size: 16 }), v.fileName) : null,
      v.text ? h('div', v.text) : null);
  }
  if (v.kind === 'claude') return h('div.claude-msg.them', markdown(v.text));
  if (v.kind === 'error') return h('div.claude-msg.err', icon('warn', { size: 18 }), h('span', v.text));
  if (v.kind === 'note') return h('div.claude-msg.note', v.text);
  if (v.kind === 'proposal') return proposalCard(v);
  return null;
}

const APPROVE_WORDS = { purchase: 'Approve and open', estimate: 'Approve and open', jobCost: 'Approve', template: 'Approve', shopRate: 'Approve' };

function proposalCard(v) {
  const p = v.p;
  const foot = v.status === 'pending'
    ? h('div.claude-actions',
        h('button.btn.primary', { type: 'button', onclick: () => {
          try {
            const go = claude.approve(v);
            if (go) { navigate(go); if (window.innerWidth < 820) closeClaude(); }
          } catch (e) { console.error(e); toast(`Could not apply that: ${e.message}`); }
        } }, icon('check', { size: 18 }), APPROVE_WORDS[p.kind] || 'Approve'),
        h('button.btn', { type: 'button', onclick: () => claude.reject(v) }, 'Reject'))
    : h('span', { class: `chip ${v.status === 'approved' ? 'st-good' : 'st-neutral'}` }, icon(v.status === 'approved' ? 'check' : 'close'), v.status === 'approved' ? 'Approved' : 'Rejected');
  return h('div', { class: `claude-proposal ${v.status}` },
    h('p.eyebrow', 'Proposed change'),
    h('p.claude-ptitle', p.title),
    p.lines.length ? h('ul', p.lines.map((l) => h('li', l))) : null,
    p.note ? h('p.claude-pnote', p.note) : null,
    foot);
}

// ---------- a little Markdown: paragraphs, bullet and numbered lists, **bold**, `code` ----------
function inline(text) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    out.push(t.startsWith('**') ? h('strong', t.slice(2, -2)) : h('code', t.slice(1, -1)));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function markdown(src) {
  const root = h('div.md');
  let list = null;
  for (const raw of String(src).split('\n')) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const tag = bullet ? 'ul' : 'ol';
      if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag); root.append(list); }
      list.append(h('li', inline(bullet ? bullet[1] : numbered[2])));
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const head = line.match(/^#{1,6}\s+(.*)$/);
    root.append(head ? h('p', h('strong', inline(head[1]))) : h('p', inline(line)));
  }
  return root;
}
