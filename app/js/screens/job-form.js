// New job from template (screens/20-NewJobLaptop.png), also used to edit a job.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, parseMoney, moneyInput, todayIso } from '../lib/format.js';
import { quoteCheck, STATUS_WORD } from '../lib/profit.js';
import * as store from '../data/store.js';
import { phasesFromTemplate, templateFor, JOB_STATUSES } from '../data/template.js';
import { navigate } from '../lib/router.js';
import { openSheet } from '../ui/sheet.js';
import { statusWordChip } from '../ui/bits.js';
import { toast } from '../ui/toast.js';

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
  draft.phases ||= [];

  const errors = {};
  const checkHost = h('div');
  const phaseRows = h('tbody');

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

  function renderPhases() {
    clear(phaseRows);
    draft.phases.forEach((p, i) => {
      const off = p.on === false;
      const toggle = h('label.switch', h('input', { type: 'checkbox', checked: !off, 'aria-label': `${p.name} on`,
        onchange: (e) => { p.on = e.target.checked; renderPhases(); updateCheck(); } }), h('span'));
      const hrs = h('input.input.num', { style: { width: '96px', minHeight: '40px' }, inputmode: 'decimal', disabled: off,
        'aria-label': `${p.name} estimated hours`, value: p.estMinutes ? hours(p.estMinutes) : '', placeholder: off ? '—' : '0',
        oninput: (e) => { const v = parseFloat(e.target.value); p.estMinutes = Number.isFinite(v) && v >= 0 ? Math.round(v * 60) : 0; updateCheck(); } });
      phaseRows.append(h('tr', { style: { opacity: off ? 0.55 : 1 } },
        h('td.num.muted', p.n),
        h('td', toggle),
        h('td', h('span', { style: { textDecoration: off ? 'line-through' : 'none' } }, p.name),
          p.billable === false ? h('span.muted', { style: { fontSize: '12.5px' } }, ' · overhead, not billed') : null,
          p.optional && off ? h('span.muted', { style: { fontSize: '12.5px' } }, ' · optional, off') : null),
        h('td.muted', { style: { fontSize: '13px', whiteSpace: 'nowrap' } }, `${p.steps?.length || 0} steps · `,
          h('a', { href: '#', onclick: (e) => { e.preventDefault(); editSteps(p, renderPhases); } }, 'edit')),
        h('td.r', p.billable === false ? h('span.muted', { style: { fontSize: '13px' } }, 'not billed') : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, hrs, h('span.muted', 'h')))));
    });
  }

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
          ? h('p.muted', { style: { margin: 0 } }, 'Add a quote and phase hours to see the rate this job earns.')
          : h('div',
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '10px' } },
                h('span.num', { style: { font: 'var(--type-figure)', color: 'var(--heading)' } }, rate(c.rate)), statusWordChip(c.status)),
              h('p', { style: { margin: 0, fontSize: '14px' } }, adviceText(c))),
      ),
      h('div.card.pad', { style: { marginTop: '16px' } },
        h('p.eyebrow', { style: { marginBottom: '10px' } }, existing ? 'Saving' : 'After you create it'),
        h('p', { style: { margin: 0, fontSize: '14px' } },
          `${draft.phases.filter((p) => p.on !== false).length} phases and ${draft.phases.filter((p) => p.on !== false).reduce((n, p) => n + (p.steps?.length || 0), 0)} steps are kept with the job. `,
          'Phase bars on the Schedule and starter tasks arrive with those screens.')));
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
    if (Object.keys(errors).length) { rerender(); root.querySelector('[aria-invalid="true"]')?.focus(); return; }
    draft.quoteCents = q;
    draft.materialsEstimateCents = m;
    draft.name = draft.name.trim();
    const { id: _id, ...data } = draft;
    if (existing) {
      store.replace('jobs', existing.id, data, `Edited ${data.name}`);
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
      // A new job picks up its type's template (phases and hours, built with Ask Claude) if there is one.
      if (!existing) { draft.phases = phasesFromTemplate(templateFor(s, draft.type)); rerender(); }
    } },
      typeOptions.map((t) => h('option', { value: t, selected: t === draft.type }, t)));
    if (errors.client) clientSelect.setAttribute('aria-invalid', 'true'); else clientSelect.removeAttribute('aria-invalid');
    if (errors.name) nameInput.setAttribute('aria-invalid', 'true'); else nameInput.removeAttribute('aria-invalid');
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
        h('div.card.pad',
          h('div.grid.cols-4', { style: { marginBottom: '16px' } },
            field('Client', clientSelect, { id: 'f-client', err: errors.client }),
            field('Job name', nameInput, { id: 'f-name', err: errors.name }),
            field('Job type', typeSelect, { id: 'f-type' }),
            field('Quote', quoteInput, { id: 'f-quote', err: errors.quote })),
          h('div.grid.cols-4', { style: { marginBottom: '20px' } },
            field('Status', statusSelect, { id: 'f-status' }),
            field('Materials estimate', matInput, { id: 'f-mat', err: errors.mat, hint: 'Actual cost, no markup' }),
            field('Start date', h('input.input', { id: 'f-start', type: 'date', value: draft.startDate || '', onchange: (e) => { draft.startDate = e.target.value || null; } }), { id: 'f-start' }),
            field('Job site address', h('input.input', { id: 'f-addr', value: draft.address || '', placeholder: 'Same as client', oninput: (e) => { draft.address = e.target.value; } }), { id: 'f-addr' })),
          h('div', { style: { overflowX: 'auto' } },
            h('table', { style: { width: '100%', borderCollapse: 'collapse' }, class: 'phase-table' },
              h('thead', h('tr', ['#', 'On', 'Phase', 'Steps', 'Est. hours'].map((t, i) => h('th.eyebrow', { scope: 'col', style: { textAlign: i === 4 ? 'right' : 'left', padding: '8px 8px', fontWeight: 400 } }, t)))),
              phaseRows)),
          h('label.field', { style: { marginTop: '16px' } }, 'Notes', h('textarea.input', { oninput: (e) => { draft.notes = e.target.value; } }, draft.notes || ''))),
        checkHost));
    renderPhases();
    updateCheck();
  }
  build();
}

/** Edit a phase's steps, one per line. */
export function editSteps(phase, onDone) {
  const ta = h('textarea.input', { rows: 10, 'aria-label': 'Steps, one per line' }, (phase.steps || []).join('\n'));
  const { close } = openSheet({
    title: `${phase.n} · ${phase.name}`,
    body: h('div', h('label.field', 'Steps, one per line', ta),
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

export { toast };
