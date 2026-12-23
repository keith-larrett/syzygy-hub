// New job from template (screens/20-NewJobLaptop.png), also used to edit a job.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, parseMoney, moneyInput, todayIso } from '../lib/format.js';
import { quoteCheck, estimatedMinutes, STATUS_WORD } from '../lib/profit.js';
import * as store from '../data/store.js';
import { phasesFromTemplate, templateFor, JOB_STATUSES } from '../data/template.js';
import { navigate } from '../lib/router.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { statusWordChip } from '../ui/bits.js';
import { toast } from '../ui/toast.js';
import { planTree } from '../ui/plan-tree.js';
import { saveTemplateSheet, chooseTemplateSheet } from '../ui/template-sheets.js';
import { toDraft, fromDraft, nextPhaseNumber, taskChanges, templatePhases, applyTemplate } from '../lib/phases.js';
import { phaseHours } from './job-detail.js';
import * as planner from '../data/planner.js';

export function renderJobForm(root, { jobId, clientId } = {}) {
  const existing = jobId ? store.job(jobId) : null;
  if (jobId && !existing) { root.append(h('div.card.empty', h('h2', 'Job not found'), h('a', { href: '#/jobs' }, 'Back to jobs'))); return; }
  const s = store.settings();

  // Working copy; nothing is saved until Create/Save.
  const draft = existing ? structuredClone(existing) : {
    clientId: clientId || '',
    name: '',
    type: s.jobTypes[0],
    status: 'quoted',
    quoteCents: null,
    materialsEstimateCents: null,
    startDate: todayIso(),
    address: '',
    phases: phasesFromTemplate(templateFor(s, s.jobTypes[0])),
    notes: '',
  };
  // One time estimate for the whole job. Older jobs start from what their phases added up to.
  draft.estMinutes = estimatedMinutes(draft);
  draft.phases = toDraft(draft.phases);
  let planTouched = false;
  let estTouched = false;

  const errors = {};
  const checkHost = h('div');

  const clientOptions = store.clients().sort((a, b) => a.name.localeCompare(b.name));
  const typeOptions = [...new Set([...s.jobTypes, draft.type].filter(Boolean))];

  const clientSelect = h('select.input', { id: 'f-client', required: true, onchange: (e) => {
    if (e.target.value === '__new') { navigate(`/clients/new?returnTo=job`); return; }
    draft.clientId = e.target.value;
  } },
    h('option', { value: '', disabled: true, selected: !draft.clientId }, 'Choose a client'),
    clientOptions.map((c) => h('option', { value: c.id, selected: c.id === draft.clientId }, c.name)),
    h('option', { value: '__new' }, '+ New client…'));

  const nameInput = h('input.input', { id: 'f-name', value: draft.name, required: true, oninput: (e) => { draft.name = e.target.value; } });
  const quoteInput = h('input.input.num', { id: 'f-quote', inputmode: 'decimal', value: moneyInput(draft.quoteCents), placeholder: '0.00',
    oninput: (e) => { const v = parseMoney(e.target.value); if (!Number.isNaN(v)) { draft.quoteCents = v; updateCheck(); } } });
  const matInput = h('input.input.num', { id: 'f-mat', inputmode: 'decimal', value: moneyInput(draft.materialsEstimateCents), placeholder: '0.00',
    oninput: (e) => { const v = parseMoney(e.target.value); if (!Number.isNaN(v)) { draft.materialsEstimateCents = v; updateCheck(); } } });

  function field(label, control, { id, hint, err } = {}) {
    return h('label.field', { for: id }, label, control, hint ? h('span.hint', hint) : null, err ? h('span.err', err) : null);
  }

  /** Minutes from what's typed: "32", "32.5" or "32 h". Blank is 0, anything else NaN. */
  function parseHours(text) {
    const t = text.trim().replace(/,/g, '').replace(/\s*(h|hr|hrs|hours?)$/i, '');
    if (!t) return 0;
    return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Math.round(parseFloat(t) * 60) : NaN;
  }

  const hoursText = () => (draft.estMinutes ? String(Math.round((draft.estMinutes / 60) * 100) / 100) : '');
  const estInput = h('input.input.num', { id: 'f-est', inputmode: 'decimal', value: hoursText(), placeholder: '0',
    oninput: (e) => { estTouched = true; const v = parseHours(e.target.value); if (!Number.isNaN(v)) { draft.estMinutes = v; updateCheck(); } } });

  /** Phase numbers that something recorded on the job points at. */
  const usedNumbers = () => (existing ? [...(existing.phases || []).map((p) => p.n), ...[...store.entriesForJob(existing.id), ...store.tasksForJob(existing.id), ...store.movesForJob(existing.id), ...store.costsForJob(existing.id), ...store.allBlocks().filter((b) => b.jobId === existing.id)].map((x) => x.phase)] : []);
  const clocked = (n) => (existing && phaseHours(existing).find((r) => r.n === n)?.minutes) || 0;
  let templateName = '';

  function useTemplate() {
    chooseTemplateSheet({
      // A new job still showing the list it started with has nothing worth keeping.
      canAdd: draft.phases.some((p) => p.on !== false) && (!!existing || planTouched),
      onPick: (t, mode) => {
        const before = { phases: draft.phases, touched: planTouched, est: draft.estMinutes, name: templateName };
        draft.phases = existing || mode === 'add'
          ? applyTemplate(draft.phases, t.phases, { mode, used: usedNumbers(), keep: (p) => clocked(p.n) > 0 })
          : toDraft(phasesFromTemplate(t.phases));
        planTouched = true;
        if (t.own) templateName = t.name;
        // Templates by job type carry an estimate; use it only where none has been given.
        const est = estimatedMinutes({ phases: t.phases });
        if (!draft.estMinutes && est && !estTouched) { draft.estMinutes = est; estInput.value = hoursText(); updateCheck(); }
        tree.draw();
        toast(mode === 'add' ? `Added ${t.name}` : `Now using ${t.name}`, { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => {
          draft.phases = before.phases; planTouched = before.touched; templateName = before.name;
          draft.estMinutes = before.est; estInput.value = hoursText(); updateCheck(); tree.draw();
          toast('Put back');
        } }, 'Undo') });
      },
    });
  }

  function saveAsTemplate() {
    if (!draft.phases.some((p) => p.on !== false && (p.name.trim() || p.items.length))) { toast('Add a phase first.'); return; }
    if (tree.badPhase()) { toast('Give this phase a name, or delete it.'); return; }
    saveTemplateSheet({ phases: templatePhases(draft.phases), suggest: templateName || draft.name.trim(), onSaved: (name) => { templateName = name; } });
  }

  const tree = planTree({
    actions: [
      h('button.btn.small', { type: 'button', onclick: useTemplate }, icon('download', { size: 16 }), 'Use a template'),
      h('button.btn.small', { type: 'button', onclick: saveAsTemplate }, icon('duplicate', { size: 16 }), 'Save as template')],
    phases: () => draft.phases,
    onChange: () => { planTouched = true; },
    newNumber: () => nextPhaseNumber(draft.phases, usedNumbers()),
    clockedHours: (n) => (clocked(n) ? `${hours(clocked(n))} h` : ''),
  });

  function updateCheck() {
    const c = quoteCheck(draft, s);
    clear(checkHost).append(
      h('div.card.pad',
        h('p.eyebrow', { style: { marginBottom: '12px' } }, 'Check before you send the quote'),
        row('Estimated hours', `${hours(c.estMinutes)} h`),
        row(`Labor at ${rate(s.shopRateCents).replace('/h', '')}`, money(c.laborCents)),
        row('Materials estimate', money(draft.materialsEstimateCents || 0)),
        row('Margin at estimate', money(c.marginCents)),
        h('div', { style: { borderTop: '1px solid var(--line)', margin: '14px 0', } }),
        c.rate == null
          ? h('p.muted', { style: { margin: 0 } }, 'Add a quote and a time estimate to see the rate this job earns.')
          : h('div',
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '10px' } },
                h('span.num', { style: { font: 'var(--type-figure)', color: 'var(--heading)' } }, rate(c.rate)), statusWordChip(c.status)),
              h('p', { style: { margin: 0, fontSize: '14px' } }, adviceText(c))),
      ));
  }

  function adviceText(c) {
    const needed = (draft.materialsEstimateCents || 0) + Math.round((c.estMinutes / 60) * s.shopRateCents);
    if (c.status === 'good') return `${STATUS_WORD.good}: the quote covers ${rate(s.shopRateCents)} with ${money(c.marginCents)} to spare at the estimate. Past overruns will be factored in once the time clock has history.`;
    return `To earn ${rate(s.shopRateCents)} at this estimate, quote at least ${money(needed)}.`;
  }

  function row(label, value) {
    return h('div', { style: { display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: '14px' } }, h('span', label), h('span.num', value));
  }

  async function save() {
    for (const k of Object.keys(errors)) delete errors[k];
    if (!draft.clientId) errors.client = 'Choose a client';
    if (!draft.name.trim()) errors.name = 'Give the job a name';
    const q = parseMoney(quoteInput.value);
    if (Number.isNaN(q)) errors.quote = 'Use a number like 8400 or 8,400.00';
    const m = parseMoney(matInput.value);
    if (Number.isNaN(m)) errors.mat = 'Use a number like 1900';
    const est = parseHours(estInput.value);
    if (Number.isNaN(est)) errors.est = 'Use hours, like 32 or 32.5';
    if (Object.keys(errors).length) { rerender(); root.querySelector('[aria-invalid="true"]')?.focus(); return; }
    draft.quoteCents = q;
    draft.materialsEstimateCents = m;
    draft.estMinutes = est;
    draft.name = draft.name.trim();
    // A phase added and left blank is just dropped; one with tasks needs a name.
    draft.phases = draft.phases.filter((p) => p.name.trim() || p.items.some((i) => i.title.trim()));
    if (tree.badPhase()) { toast('Give this phase a name, or delete it.'); return; }
    const { id: _id, ...data } = { ...draft, phases: fromDraft(draft.phases) };
    if (existing) {
      const changes = taskChanges(existing.phases, draft.phases, store.tasksForJob(existing.id));
      const planned = changes.remove.filter((t) => t.blockId || t.due);
      if (planned.length && !(await confirmSheet({
        title: planned.length === 1 ? 'Delete a planned task?' : `Delete ${planned.length} planned tasks?`,
        message: `You took these off the job, but they have a date or a place on your calendar: ${planned.map((t) => t.title).join(', ')}. Saving deletes them there too.`,
        confirmLabel: 'Save and delete',
      }))) return;
      planner.saveJob(existing.id, data, changes, `Edited ${data.name}`);
      navigate(`/jobs/${existing.id}`);
    } else {
      const id = store.create('jobs', data, `Created ${data.name}`);
      navigate(`/jobs/${id}`);
    }
  }

  function rerender() { clear(root); build(); }

  function build() {
    const statusSelect = h('select.input', { id: 'f-status', onchange: (e) => { draft.status = e.target.value; } },
      JOB_STATUSES.map((st) => h('option', { value: st.id, selected: st.id === draft.status }, st.label)));
    const typeSelect = h('select.input', { id: 'f-type', onchange: (e) => {
      draft.type = e.target.value;
      // A new job picks up its type's template (built with Ask Claude) if there is one, unless
      // you've already changed the list or typed an estimate.
      if (!existing) {
        const phases = phasesFromTemplate(templateFor(s, draft.type));
        if (!estTouched) { draft.estMinutes = estimatedMinutes({ phases }); estInput.value = hoursText(); }
        if (!planTouched) { draft.phases = toDraft(phases); tree.draw(); }
        rerender();
      }
    } },
      typeOptions.map((t) => h('option', { value: t, selected: t === draft.type }, t)));
    if (errors.client) clientSelect.setAttribute('aria-invalid', 'true'); else clientSelect.removeAttribute('aria-invalid');
    if (errors.name) nameInput.setAttribute('aria-invalid', 'true'); else nameInput.removeAttribute('aria-invalid');
    if (errors.est) estInput.setAttribute('aria-invalid', 'true'); else estInput.removeAttribute('aria-invalid');
    if (errors.mat) matInput.setAttribute('aria-invalid', 'true'); else matInput.removeAttribute('aria-invalid');
    if (errors.quote) quoteInput.setAttribute('aria-invalid', 'true'); else quoteInput.removeAttribute('aria-invalid');

    root.append(
      h('nav.crumbs', { 'aria-label': 'Breadcrumb' }, h('a', { href: '#/jobs' }, 'Jobs'), icon('chevronRight'),
        existing ? h('a', { href: `#/jobs/${existing.id}` }, existing.name) : null, existing ? icon('chevronRight') : null,
        h('span', existing ? 'Edit' : 'New job')),
      h('div.page-head',
        h('div.grow', h('p.eyebrow', existing ? 'Edit job' : (s.typeTemplates || []).some((t) => t.type === draft.type) ? `From the ${draft.type} template` : `From the ${s.phaseTemplate.length}-phase starter template`), h('h1', existing ? existing.name : 'New job')),
        h('a.btn', { href: existing ? `#/jobs/${existing.id}` : '#/jobs' }, 'Cancel'),
        h('button.btn.primary.lg', { type: 'button', onclick: save }, icon('check', { size: 18 }), existing ? 'Save job' : 'Create job')),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: '20px', alignItems: 'start' }, class: 'job-form-grid' },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' } },
          h('div.card.pad',
            h('div.grid.cols-4', { style: { marginBottom: '16px' } },
              field('Client', clientSelect, { id: 'f-client', err: errors.client }),
              field('Job name', nameInput, { id: 'f-name', err: errors.name }),
              field('Job type', typeSelect, { id: 'f-type' }),
              field('Status', statusSelect, { id: 'f-status' })),
            h('div.grid.cols-4',
              field('Start date', h('input.input', { id: 'f-start', type: 'date', value: draft.startDate || '', onchange: (e) => { draft.startDate = e.target.value || null; } }), { id: 'f-start' }),
              field('Time estimate (hours)', estInput, { id: 'f-est', err: errors.est }),
              field('Material estimate', matInput, { id: 'f-mat', err: errors.mat }),
              field('Quote', quoteInput, { id: 'f-quote', err: errors.quote }))),
          h('div.card.pad', tree.el),
          h('div.card.pad',
            h('label.field', 'Notes', h('textarea.input', { oninput: (e) => { draft.notes = e.target.value; } }, draft.notes || '')))),
        checkHost));
    updateCheck();
  }
  build();
}

/** Edit a template phase's tasks, one per line (Settings > Job starter template). */
export function editSteps(phase, onDone) {
  const ta = h('textarea.input', { rows: 10, 'aria-label': 'Tasks, one per line' }, (phase.steps || []).join('\n'));
  const { close } = openSheet({
    title: `${phase.n} · ${phase.name}`,
    body: h('div', h('label.field', 'Tasks, one per line', ta),
      h('label.field', { style: { marginTop: '12px' } }, 'Phase name', h('input.input', { id: 'f-phase-name', value: phase.name }))),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        phase.steps = ta.value.split('\n').map((x) => x.trim()).filter(Boolean);
        const nm = document.getElementById('f-phase-name').value.trim();
        if (nm) phase.name = nm;
        close(); onDone?.();
      } }, 'Done'),
    ],
  });
}
