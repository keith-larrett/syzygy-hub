# Notes for Claude sessions on this repo

- Read `design/HANDOFF-SPEC.md`, then `design/HANDOFF-ADDENDUM.md` (the addendum wins). Match `design/screens/*.png`.
- Plain ES modules, no build step, no framework, no npm runtime dependencies. Keep it that way unless Keith agrees otherwise.
- Light theme only. Never add a dark theme or theme switch.
- Money in integer cents, time in minutes. Profit maths only in `app/js/lib/profit.js`, with tests in `tests/`.
- Every user-visible change goes through `store.create/update/replace/remove` with an undo label, so it gets the 6-second undo toast and Ctrl-Z.
- Colour never carries meaning alone: status chips have an icon and a word.
- Touch targets 44 px minimum (56 px for the clock and phone rows).
- Paths must work from `/apps/hub/` on Bluehost: relative asset URLs, hash routes.
- When adding files the app needs offline, run `npm run release` so `sw.js` precaches them.
- Never commit client data exports (`*.import.json`, `/import/`).
- "Copy to tomorrow" copies, never moves (addendum A.4). Drag/resize/duplicate is core from Phase 4.
- Stock changes that touch several docs (item onHand/avg cost plus a stock move, PO receipts) go through `store.batch(ops, label)` so they write together and undo as one step. Inventory maths lives in `app/js/lib/inventory.js` (weighted average, landed cost), tested in `tests/inventory.test.js`.
- The job page (`app/js/screens/job-detail.js`) is the editor: every tab edits one session, and Save writes it with `planner.saveJob` as one undo step. Screens with unsaved edits call `guardUnsaved` (`app/js/ui/unsaved.js`).
- Statuses and Job Types live in `app/js/lib/job-lists.js`. Older values are translated when read (`normaliseJob`), never bulk-rewritten. Money uses the job's own `estMinutes`; phase hours are for comparing.
- Preliminaries and Close-out are never billed, whatever the spelling (`isUnbilledPhase` in `lib/phases.js`). Time on any phase with `billable: false` is overhead, not job labor: test entries with `isBilled` / `store.billedTime`, not `t.jobId`.
- The Schedule owns a job's start and finish (`scheduledDates` in `lib/schedule.js`). The job page shows them read-only, new jobs have none, and nothing else writes them. `normaliseJob` makes an open job's `startDate` follow its bar; a finished job keeps its own.
- What the Schedule shows goes by Job Status alone (`jobState`): both Scheduled statuses are Not started, then In progress and Complete. Estimate Submitted and Unproductive Bid never appear there; any dates they have are kept.
