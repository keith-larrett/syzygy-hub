// New job (screens/20-NewJobLaptop.png), blank or as a copy of another job (?from=). Once it's created, the job page is where it's edited.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours } from '../lib/format.js';
import { quoteCheck, estimatedMinutes, STATUS_WORD } from '../lib/profit.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { phasesFromTemplate } from '../data/template.js';
import { BOOKED_STATUSES } from '../lib/job-lists.js';
import { navigate } from '../lib/router.js';
import { openSheet } from '../ui/sheet.js';
import { statusWordChip } from '../ui/bits.js';
import { toast } from '../ui/toast.js';
import { jobFields, templateButtons } from '../ui/job-fields.js';
import { planTree } from '../ui/plan-tree.js';
import { guardUnsaved } from '../ui/unsaved.js';
import { copyJob } from '../lib/copy-job.js';
import { toDraft, fromDraft, nextPhaseNumber, phaseMinutes, taskChanges } from '../lib/phases.js';

export function renderJobForm(root, { clientId, from } = {}) {
  const source = from ? store.job(from) : null;
  if (from && !source) {
    root.append(h('div.card.empty', h('h2', 'Job not found'), h('p', 'The job to duplicate may have been deleted.'), h('a.btn', { href: '#/jobs' }, 'Back to jobs')));
    return;
  }
  const s = store.settings();
  const text = {};
  const draft = source ? { ...copyJob(source, { tasks: store.tasksForJob(source.id), names: store.jobs().map((j) => j.name) }), ...(clientId ? { clientId } : {}) } : {
    clientId: clientId || '', name: '', jobType: null, status: 'quoted',
    quoteCents: null, materialsEstimateCents: null, notes: '',
    phases: toDraft(phasesFromTemplate(s.phaseTemplate)),
  };
  if (!source) draft.estMinutes = estimatedMinutes(draft);
  let planTouched = !!source;
  let touched = false;
  const checkHost = h('div');

  const fields = jobFields({ draft, text, newClient: true, copyOf: source?.id, onChange: () => { touched = true; updateCheck(); tree.refresh(); } });
  const setEstimate = (m) => { draft.estMinutes = m; fields.setEstimate(); updateCheck(); };
  const edited = () => { planTouched = true; touched = true; };
  const tree = planTree({
    phases: () => draft.phases,
    hoursEditable: true,
    onChange: edited,
    newNumber: () => nextPhaseNumber(draft.phases),
    clockedHours: () => '',
    actions: templateButtons({
      isNew: true,
      plan: { get: () => draft.phases, set: (p) => { draft.phases = p; edited(); } },
      // The list it started with has nothing worth keeping.
      canAdd: () => planTouched && draft.phases.some((p) => p.on !== false),
      used: () => [], keep: () => false,
      suggest: () => draft.name.trim(),
      onEstimate: (m) => {
        if (draft.estMinutes || !m) return null;
        setEstimate(m);
        return () => setEstimate(0);
      },
      tree: () => tree,
    }),
    summary: () => {
      const sum = phaseMinutes(draft.phases);
      const est = draft.estMinutes || 0;
      if (!sum || sum === est) return null;
      return [h('span.num', `The phases add up to ${hours(sum)} h. The job's time estimate is ${hours(est)} h.`),
        h('button.btn.small', { type: 'button', style: { minHeight: '44px' }, onclick: () => { setEstimate(sum); tree.refresh(); } }, `Make the estimate ${hours(sum)} h`)];
    },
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
    if (!fields.check()) return false;
    // A phase added and left blank is just dropped; one with tasks needs a name.
    draft.phases = draft.phases.filter((p) => p.name.trim() || p.items.some((i) => i.title.trim()));
    if (tree.badPhase()) { toast('Give this phase a name, or delete it.'); return false; }
    if (tree.badHours()) { toast('Use hours for the phase, like 8, 8.5 or 1h45m.'); return false; }
    const name = draft.name.trim();
    const { add } = taskChanges(draft.phases, [], { booked: BOOKED_STATUSES.has(draft.status) });
    const { jobType, ...data } = draft;
    // Without a type picked it's left out, so the job is sized from its quote.
    // The old job's own site address only holds for the same client.
    const address = source?.clientId === draft.clientId ? source.address || '' : '';
    const id = planner.createJob({ ...data, ...(jobType ? { jobType } : {}), name, address, phaseHours: true, phases: fromDraft(draft.phases) }, add, `Created ${name}`);
    touched = false;
    navigate(`/jobs/${id}`);
    return true;
  }
  guardUnsaved({ what: () => 'this new job', dirty: () => touched, save: async () => { await save(); return false; }, discard: () => { touched = false; } });

  const back = source ? `#/jobs/${source.id}` : '#/jobs';
  root.append(
    h('nav.crumbs', { 'aria-label': 'Breadcrumb' }, h('a', { href: '#/jobs' }, 'Jobs'), icon('chevronRight'),
      source ? [h('a', { href: back }, source.name), icon('chevronRight'), h('span', 'Duplicate')] : h('span', 'New job')),
    h('div.page-head',
      h('div.grow', h('h1', source ? 'Duplicate job' : 'New job'),
        source ? h('p.muted', { style: { margin: '4px 0 0' } }, `Copied from ${source.name}. Change what's different, then create it. Hours worked, materials used, dates and change orders aren't copied.`) : null),
      h('a.btn', { href: back }, 'Cancel'),
      h('button.btn.primary.lg', { type: 'button', onclick: save }, icon('check', { size: 18 }), 'Create job')),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: '20px', alignItems: 'start' }, class: 'job-form-grid' },
      h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' } },
        fields.el,
        h('div.card.pad', tree.el),
        h('div.card.pad', h('label.field', 'Notes', h('textarea.input', { oninput: (e) => { draft.notes = e.target.value; touched = true; } }, draft.notes)))),
      checkHost));
  updateCheck();
  if (source) fields.pickName();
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
