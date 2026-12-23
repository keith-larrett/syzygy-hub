// The 13-phase job starter template (design/HANDOFF-ADDENDUM.md, section A.3),
// built from Keith's Todoist history. Phases are data: they live in settings and
// are copied onto each job, so editing the template never changes existing jobs.
// Phase 0 is overhead (not billed), so its hours never count toward the estimate.
import { DEFAULT_OVERHEAD } from '../lib/time.js';
import { DEFAULT_CATEGORIES, DEFAULT_PROJECTS, DEFAULT_FINISHING } from '../lib/plan.js';

export const STARTER_PHASES = [
  { n: 0, name: 'Lead and design', optional: false, billable: false,
    steps: ['Site meeting', 'Measure', 'SketchUp or eCabinets design', 'Revisions', 'Estimate', 'Contract and final renderings', 'Deposit'] },
  { n: 1, name: 'Preliminaries', optional: false,
    steps: ['Set up job', 'Add to schedule', 'Finalize SketchUp and Aspire cut files', 'Check glue, stain, veneer and finish stock', 'Order sheet goods', 'Order hardware', 'Log orders', 'Plan the rest of the work'] },
  { n: 2, name: 'Cabinet boxes', optional: false,
    steps: ['Cut parts on CNC', 'Sand edges', 'Edgeband decks, tops and soffits', 'Biscuit, Tenso or pocket-hole joinery', 'Assemble'] },
  { n: 3, name: 'Shelves', optional: true,
    steps: ['Cut blanks', 'Laminate in vacuum press', 'Cut to size', 'Biscuit and edgeband'] },
  { n: 4, name: 'Doors, drawer fronts and panels', optional: false,
    steps: ['Cut blanks', 'Sand MDF edges', 'Laminate', 'Cut to size and edgeband', 'Mill stiles and rails', 'Tenso joinery', 'Door moldings', 'Glue up end panels', 'Bore hinges', 'Drill pulls'] },
  { n: 5, name: 'Drawer boxes', optional: true,
    steps: ['Build', 'Glue up', 'Laser-engrave logo on sides'] },
  { n: 6, name: 'Moldings and trim', optional: true,
    steps: ['Mill lumber', 'Run crown', 'Mantel and upper crown', 'Clean up'] },
  { n: 7, name: 'Countertop', optional: true,
    steps: ['Build', 'Cut to size', 'Edgeband'] },
  { n: 8, name: 'Back panel and slats', optional: true,
    steps: ['Work out in Aspire', 'Cut on CNC', 'Sand'] },
  { n: 9, name: 'LED lighting', optional: true,
    steps: ['Plan lighting', 'Notch shelves', 'Drill for cables', 'Prepare LED strips'] },
  { n: 10, name: 'Finishing', optional: false,
    steps: ['Sand all parts', 'Primer', 'Sand primer', 'Top coats', 'Putty and caulk', 'Spray backsides'] },
  { n: 11, name: 'Delivery and installation', optional: false,
    steps: ['Install, often in sections', 'Punch list'] },
  { n: 12, name: 'Close-out', optional: false,
    steps: ['Portfolio photos', 'Estimate vs actual review', 'Receipts to Gwen'] },
];

/** Phases for a new job: optional phases start switched on, Keith switches off what the job doesn't need. */
export function phasesFromTemplate(template = STARTER_PHASES) {
  return template.map((p) => ({
    n: p.n,
    name: p.name,
    on: true,
    optional: !!p.optional,
    billable: p.billable !== false,
    estMinutes: p.estMinutes || 0,
    steps: [...(p.steps || [])],
  }));
}

export const JOB_STATUSES = [
  { id: 'lead', label: 'Lead' },
  { id: 'quoted', label: 'Quoted' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'finishing', label: 'Finishing' },
  { id: 'installing', label: 'Installing' },
  { id: 'on-hold', label: 'On hold' },
  { id: 'closed', label: 'Closed' },
];
export const OPEN_STATUSES = new Set(['lead', 'quoted', 'in-progress', 'finishing', 'installing', 'on-hold']);
export const ACTIVE_STATUSES = new Set(['in-progress', 'finishing', 'installing']);
/** The phases a new job of this type starts from: its type template, else the starter template. */
export function templateFor(settings, type) {
  return (settings.typeTemplates || []).find((t) => t.type === type)?.phases || settings.phaseTemplate;
}
export function statusLabel(id) {
  return JOB_STATUSES.find((s) => s.id === id)?.label || id || '—';
}

export const DEFAULT_JOB_TYPES = [
  'Built-ins', 'Fireplace surround', 'Floating shelves', 'Millwork', 'Kitchen', 'Vanity',
  'Furniture', 'CNC services', 'Repair', 'Other',
];

export const DEFAULT_SETTINGS = {
  shopRateCents: 7500,
  amberBand: 0.1,
  snapMinutes: 15,
  workingDay: { start: '04:00', end: '17:00' },
  stalePriceDays: 90,
  jobTypes: DEFAULT_JOB_TYPES,
  phaseTemplate: STARTER_PHASES,
  // Per job type: phases with estimated hours, built with Ask Claude from past jobs. [{ type, phases, basis }]
  typeTemplates: [],
  // Keith's own, saved from a job under a name (lib/phases.js). [{ id, name, phases }]
  templates: [],
  overheadCategories: DEFAULT_OVERHEAD,
  overheadTarget: [0.3, 0.4],
  // Phase 4: tasks and calendar.
  workDays: [1, 2, 3, 4, 5],
  categories: DEFAULT_CATEGORIES,
  projects: DEFAULT_PROJECTS,
  finishingTemplates: DEFAULT_FINISHING,
  google: { calendarId: '', showCalendars: [], importAsBlocks: true },
  // Phase 5: Today and Schedule.
  weekTargetHours: 38,
  scheduleHoursPerDay: 6,
};
