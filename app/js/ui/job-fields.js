// The two rows of fields at the top of a job, shared by the job page and the New job form, and the
// template buttons over its phases.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { shortDate, money, hours, parseMoney, moneyInput, parseHours, hoursInput } from '../lib/format.js';
import { estimatedMinutes, changeOrderTotals, originalQuote, quoteFromOriginal } from '../lib/profit.js';
import * as store from '../data/store.js';
import { JOB_STATUSES, SCHEDULE_STATUSES, isDone, oldWorkType, workTypeLabel, oldStatusLabel, fillFinished } from '../lib/job-lists.js';
import { scheduledDates, workdaysBetween } from '../lib/schedule.js';
import { applyTemplate, templatePhases, toDraft } from '../lib/phases.js';
import { phasesFromTemplate } from '../data/template.js';
import { navigate } from '../lib/router.js';
import { toast } from './toast.js';
import { saveTemplateSheet, chooseTemplateSheet } from './template-sheets.js';

/**
 * jobFields({ draft, text, onChange }) -> { el, check, setEstimate, refresh }
 *   draft: { clientId, name, jobType, status, endDate (saved jobs), estMinutes, materialsEstimateCents, quoteCents }, changed in place
 *   saved: the job as stored, for the dates the Schedule gives it (none on a new job)
 *   text: {} kept by the caller, holds what's typed in a number field while it can't be read as one
 *   refresh(): shows the numbers again after the draft's change orders or estimate changed
 *   copyOf: the id of the job a new one is a copy of;  pickName(): selects the name, so typing replaces it
 *   check(): marks what's missing or unreadable, focuses the first, returns true when all is well
 */
export function jobFields({ draft, text, onChange, newClient = false, copyOf = null, saved = null }) {
  const types = store.settings().workTypes;
  const inputs = {};
  const errs = {};
  const labels = {};
  const notes = {};
  const err = (key, msg) => {
    errs[key].textContent = msg || '';
    if (msg) inputs[key].setAttribute('aria-invalid', 'true'); else inputs[key].removeAttribute('aria-invalid');
  };
  const field = (key, label, control, hint) => {
    inputs[key] = control;
    errs[key] = h('span.err');
    labels[key] = h('span', label);
    notes[key] = h('span.hint', { hidden: !hint }, hint || '');
    return h('label.field', labels[key], control, notes[key], errs[key]);
  };
  // The quote on screen is the original one; the draft's includes the change orders.
  const shown = (key) => (key === 'quoteCents' ? originalQuote(draft) : draft[key]);
  const showing = {};
  const number = (key, parse, show) => (showing[key] = show, h('input.input.num', { inputmode: key === 'estMinutes' ? null : 'decimal', value: text[key] ?? show(shown(key)), placeholder: key === 'estMinutes' ? '0' : '0.00', oninput: (e) => {
    const v = parse(e.target.value);
    if (Number.isNaN(v)) text[key] = e.target.value; else { delete text[key]; draft[key] = key === 'quoteCents' ? quoteFromOriginal(draft, v) : v; err(key, ''); }
    notesNow();
    onChange(key);
  } }));
  function notesNow() {
    const t = changeOrderTotals(draft);
    const note = (key, words) => { notes[key].textContent = words || ''; notes[key].hidden = !words; };
    labels.quoteCents.textContent = t.count ? 'Original quote' : 'Quote';
    note('quoteCents', t.count && draft.quoteCents != null ? `With change orders: ${money(draft.quoteCents)}` : '');
    note('estMinutes', t.estMinutes ? `Includes ${hours(t.estMinutes)} h from change orders` : '');
    note('materialsEstimateCents', t.materialsCents ? `Includes ${money(t.materialsCents)} from change orders` : '');
  }
  const typeOption = (t) => h('option', { value: t.id, selected: t.id === draft.jobType }, workTypeLabel(t.id, types));

  const client = h('select.input', { onchange: (e) => {
    if (e.target.value === '__new') { e.target.value = draft.clientId || ''; navigate(`/clients/new?returnTo=job${copyOf ? `&from=${copyOf}` : ''}`); return; }
    draft.clientId = e.target.value; err('clientId', ''); onChange('clientId');
  } },
    h('option', { value: '', disabled: true, selected: !draft.clientId }, 'Choose a client'),
    store.clients().sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((c) => h('option', { value: c.id, selected: c.id === draft.clientId }, c.name || 'Unnamed client')),
    newClient ? h('option', { value: '__new' }, '+ New client…') : null);
  const name = h('input.input', { value: draft.name, oninput: (e) => { draft.name = e.target.value; if (draft.name.trim()) err('name', ''); onChange('name'); } });
  const type = h('select.input', { onchange: (e) => { draft.jobType = e.target.value || null; draft.jobTypeGuessed = false; onChange('jobType'); } },
    h('option', { value: '', selected: !draft.jobType }, 'Choose a type'),
    types.map(typeOption),
    // A job from before v0.12.0 shows its old type until another is picked.
    oldWorkType(draft.jobType) ? h('option', { value: draft.jobType, selected: true }, `${workTypeLabel(draft.jobType)} (old type)`) : null);
  const status = h('select.input', { onchange: (e) => { draft.status = e.target.value; fillFinished(draft); if (finished) finished.value = draft.endDate || ''; showDates(); onChange('status'); } },
    JOB_STATUSES.map((st) => h('option', { value: st.id, selected: st.id === draft.status }, st.label)));

  const finished = saved && h('input.input', { type: 'date', value: draft.endDate || '', onchange: (e) => { draft.endDate = e.target.value || null; draft.finishFilled = false; onChange('endDate'); } });

  // Read only: the Schedule is the one place to change these.
  const dates = saved ? [h('div.field'), h('div.field')] : [];
  function showDates() {
    if (!saved) return;
    const job = { ...saved, status: draft.status };
    const sp = scheduledDates(job);
    const cell = (label, value, hint) => [label, h('div.ro-value.num', value || '–'), h('span.hint', hint)];
    const link = (words) => h('a', { href: `#/schedule?job=${saved.id}` }, words);
    // Jobs finished before they were ever on the Schedule (Airtable, TSheets) have only a start.
    const past = !sp && isDone(job) && saved.startDate;
    const why = SCHEDULE_STATUSES.has(job.status) ? 'Not on the Schedule' : 'Once it has a Scheduled status';
    clear(dates[0]).append(...cell(past ? 'Started' : 'Scheduled start', sp ? shortDate(sp.start) : past ? shortDate(saved.startDate) : null,
      sp ? link('Change on the Schedule') : !SCHEDULE_STATUSES.has(job.status) || isDone(job) ? why : link('Place it on the Schedule')));
    clear(dates[1]).append(...cell('Scheduled finish', sp ? shortDate(sp.end) : null, sp ? `${workdays(sp)} working ${workdays(sp) === 1 ? 'day' : 'days'}` : SCHEDULE_STATUSES.has(job.status) && !isDone(job) ? 'Not yet scheduled' : ''));
  }
  const workdays = (sp) => workdaysBetween(sp.start, sp.end, store.settings().workDays);
  showDates();

  const el = h('div.card.pad',
    h('div.grid.cols-4.job-row', { style: { marginBottom: '16px' } },
      field('clientId', 'Client', client),
      field('name', 'Job name', name),
      field('jobType', 'Job type', type, draft.jobTypeGuessed ? 'Sized from the quote' : null),
      field('status', 'Status', status, draft.wasStatus && ['lead', 'on-hold'].includes(draft.wasStatus) ? `Was "${oldStatusLabel(draft.wasStatus)}"` : null)),
    h(`div.grid.job-row${saved ? '.cols-6' : '.cols-3'}`,
      ...dates,
      finished ? field('endDate', 'Finished on', finished) : null,
      field('estMinutes', 'Time estimate (hours)', number('estMinutes', parseHours, hoursInput)),
      field('materialsEstimateCents', 'Material estimate', number('materialsEstimateCents', parseMoney, moneyInput)),
      field('quoteCents', 'Quote', number('quoteCents', parseMoney, moneyInput))));

  notesNow();

  return {
    el,
    refresh() {
      for (const key of ['estMinutes', 'materialsEstimateCents', 'quoteCents']) if (text[key] == null) inputs[key].value = showing[key](shown(key));
      notesNow();
    },
    setEstimate() { inputs.estMinutes.value = hoursInput(draft.estMinutes); err('estMinutes', ''); delete text.estMinutes; },
    pickName() { name.focus({ preventScroll: true }); name.select(); },
    check() {
      err('clientId', draft.clientId ? '' : 'Choose a client');
      err('name', draft.name.trim() ? '' : 'Give the job a name');
      err('estMinutes', text.estMinutes == null ? '' : 'Use hours, like 32 or 32.5, or 1h45m');
      err('materialsEstimateCents', text.materialsEstimateCents == null ? '' : 'Use a number like 1900');
      err('quoteCents', text.quoteCents == null ? '' : 'Use a number like 8400 or 8,400.00');
      const bad = Object.keys(errs).find((k) => errs[k].textContent);
      inputs[bad]?.focus();
      return !bad;
    },
  };
}

/**
 * "Use a template" and "Save as template".
 *   plan: { get(), set(phases) } the draft phases;  canAdd(): is there anything worth keeping?
 *   used(): phase numbers something on the job points at;  keep(phase): must stay when replacing
 *   isNew: nothing is recorded on the job yet, so replacing takes the template exactly as it is
 *   onEstimate(minutes): a template that carries hours was picked (the caller decides);  tree(): the planTree
 */
export function templateButtons({ plan, isNew = false, canAdd, used, keep, suggest, onEstimate, tree }) {
  let templateName = '';
  function use() {
    chooseTemplateSheet({
      canAdd: canAdd(),
      onPick: (t, mode) => {
        const before = plan.get();
        plan.set(isNew && mode === 'replace' ? toDraft(phasesFromTemplate(t.phases)) : applyTemplate(before, t.phases, { mode, used: used(), keep }));
        if (t.own) templateName = t.name;
        const undoEstimate = onEstimate?.(estimatedMinutes({ phases: t.phases }));
        tree().draw();
        toast(mode === 'add' ? `Added ${t.name}` : `Now using ${t.name}`, { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => {
          plan.set(before); undoEstimate?.(); tree().draw(); toast('Put back');
        } }, 'Undo') });
      },
    });
  }
  function save() {
    const phases = plan.get().filter((p) => !p.loose);
    if (!phases.some((p) => p.on !== false && (p.name.trim() || p.items.length))) { toast('Add a phase first.'); return; }
    if (tree().badPhase()) { toast('Give this phase a name, or delete it.'); return; }
    saveTemplateSheet({ phases: templatePhases(phases), suggest: templateName || suggest(), onSaved: (n) => { templateName = n; } });
  }
  return [
    h('button.btn.small', { type: 'button', onclick: use }, icon('download', { size: 16 }), 'Use a template'),
    h('button.btn.small', { type: 'button', onclick: save }, icon('duplicate', { size: 16 }), 'Save as template')];
}
