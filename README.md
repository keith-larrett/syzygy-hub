# Syzygy Woodworks Hub

One private, installable web app (PWA) for running Syzygy Woodworks. It replaces Google Calendar time blocking, Todoist, TSheets, Airtable and the old Gantt app, and shows live whether each job is making money.

- **Live:** https://syzygywoodworks.com/apps/hub/ (after the first upload)
- **Design:** [`design/`](design/) — the Claude Design handoff. [`design/HANDOFF-ADDENDUM.md`](design/HANDOFF-ADDENDUM.md) wins where it differs from [`design/HANDOFF-SPEC.md`](design/HANDOFF-SPEC.md).

## Status

| Phase | What | State |
|---|---|---|
| 1 | Foundation, clients and jobs: app shell, Firebase sign-in and offline data, Clients, Jobs, Job detail, New job from the 13-phase template, Settings, Airtable import | Done |
| 2 | Inventory and materials costing (weighted average, landed cost, pull to job, job costs) | Done |
| 3 | Time clock, TSheets history (Settings > Import a TSheets CSV), Profit screens, shop-rate report | Done |
| 4 | Tasks, Calendar with drag/resize/push-later, finishing schedules, Google Calendar two-way sync, time block starts the clock, Todoist import | **This release (0.3.0)** |
| 5 | Schedule (Gantt), Today, Equipment | |

## Stack

- Plain HTML, CSS and JavaScript ES modules. **No build step, no framework.** Edit a file, reload.
- Firebase Auth (Google sign-in) and Firestore with on-device persistence, so the hub works offline and syncs later. The Firebase SDK is vendored in `app/vendor/firebase/` (v13.5.0) so nothing loads from a CDN.
- Static hosting on Bluehost, uploaded with FileZilla. Hash routes (`#/jobs/…`) so no server rewrites are needed.
- Light theme only. Fonts self-hosted.

## Run it locally

```bash
npm start          # http://localhost:8080/apps/hub/
npm test           # profit maths and formatting
```

Node 20 or newer. No `npm install` needed. The hub asks for Google sign-in. Add `?demo` to the address (`http://localhost:8080/apps/hub/?demo`) to run on the sample data from the design, kept in your browser only.

## Layout

```
app/                  Everything that gets uploaded to /apps/hub
  index.html, sw.js, manifest.webmanifest, .htaccess
  css/                tokens.css (from the design), app.css, fonts.css
  js/main.js          Boot, sign-in, routes
  js/config.js        Firebase web config
  js/lib/             h() DOM helper, router, formatting, icons, profit maths
  js/data/            store (cache, sync state, undo), Firestore and demo backends, job template
  js/ui/              Shell (sidebar, rail, tab bar), toasts, sheets, chips
  js/screens/         Jobs, Job detail, Job form, Clients, Settings, placeholders
design/               Design handoff (spec, addendum, screens, tokens, sample data)
docs/                 FIREBASE-SETUP.md, DEPLOY.md
scripts/              Dev server, release, icons, Airtable import converter
tests/                node --test
firestore.rules       Security rules (owner only)
```

## Data model (Phase 1)

Amounts in integer cents, time in minutes, dates as ISO strings.

| Collection | Fields |
|---|---|
| `settings/main` | shopRateCents, amberBand, snapMinutes, workingDay, stalePriceDays, jobTypes[], phaseTemplate[], typeTemplates[], templates[] (saved from a job: {id, name, phases}) |
| `clients` | name, contactName, phone, email, address, siteCard {gate, parking, notes}, notes, since, source |
| `jobs` | clientId, name, number, type, status, quoteCents, materialsEstimateCents, estMinutes (the one time estimate; older jobs without it add up their phases), startDate, endDate, address, phases [{n, name, on, optional, billable, estMinutes, steps[] (the phase's tasks)}], notes, legacy {source, materialsCents, hiredLaborCents, ownerMinutes, …} |

Profit maths live in `app/js/lib/profit.js` with tests. Later phases add `timeEntries`, `stockMoves`, `jobCosts`, `items`, `purchaseOrders`, `tasks`, `blocks` as in spec section 9 and the addendum.

## Setup and deploy

- [docs/FIREBASE-SETUP.md](docs/FIREBASE-SETUP.md): one-time Firebase steps.
- [docs/DEPLOY.md](docs/DEPLOY.md): release and FileZilla upload.
- [docs/GOOGLE-CALENDAR-SETUP.md](docs/GOOGLE-CALENDAR-SETUP.md): one-time Google Calendar sync setup (Cloud Functions in `functions/`).
- [docs/ASK-CLAUDE-SETUP.md](docs/ASK-CLAUDE-SETUP.md): Ask Claude (Anthropic API key as a Firebase secret, `functions/claude.js`). Claude reads hub data through tools in `app/js/lib/claude-tools.js` and only proposes changes; Keith approves each one.

## Importing the Airtable Job Base

The import file holds client names and addresses, so it is never committed. It is made with `scripts/airtable-to-import.mjs` from an Airtable export and loaded in **Settings → Import**. Importing twice refreshes rather than duplicates, and **Remove imported records** undoes it.

Past purchases and job usage from the Airtable Wood, Finishes and Hardware bases (their Purchase Orders and Job Orders tables) come in the same way, from `scripts/airtable-history-to-import.mjs`. They show on each item (Purchases, Used on jobs) and on the job's Materials tab, but never change counts, average costs or profit. Import the inventory file before the history file.

## Tasks and calendar (Phase 4)

`tasks` (title, jobId/projectId, phase, priority, due, estMinutes, blockId, repeat, checklist, carriedTo) and `blocks` (date, start/end minutes or all-day, cat, jobId/projectId, phase, fixed, startClock, done, plus gId/gCal/gEtag/gSyncedAt for Google). Block maths (push later, first free slot, quick-add parsing, Google event mapping) lives in `app/js/lib/plan.js` with tests in `tests/plan.test.js`.

Google Calendar sync runs in the browser (`app/js/data/gcal.js`); the Cloud Functions in `functions/` only keep the Google refresh token and hand out short-lived access tokens.

Open Todoist tasks import from **Settings → Import** with a `kind: "todoist"` file (never committed). Each Todoist project is mapped to a hub job or an idea list before import. Importing again adds new tasks and moves ones without a job to their list; it never undoes work done in the hub.

**Tasks without a job** (`app/js/lib/todo.js`, tests in `tests/todo.test.js`) are either on To-Do (`todo: true`) or an idea in a list (`todo: false`). To-Do has no dates of its own: tasks stay, by priority and then `rank` (the order dragged into), until ticked or put in a time block, and one left unfinished in a past block comes back. `due` on these is a real deadline, and scheduling never changes it. Lists are `settings.projects` (`projectId` on the task), shown at `#/lists`; a list can point at an activity so its time counts there. Each list names its `group`; `settings.listGroups` keeps the groups' order and the empty ones.

## ScratchPad

`#/scratchpad` holds FixtureSpacingCalculator, CutListTracker and LumberTracker, rebuilt from Keith's three standalone apps. Maths and file formats are in `app/js/lib/scratch.js` (tests in `tests/scratch.test.js`), the screen in `app/js/screens/scratchpad.js`, and each app in `app/js/ui/scratch-*.js`.

A saved file is a `scratchFiles` doc: `app` (`spacing`, `cutlist` or `lumber`), `name`, `clientId`, `jobId` (either can be null) and `data`, which has the shape of the old apps' `.json` files. Those import as they are, and a downloaded copy opens in the old apps. A spacing layout can also have `offsetSide` (`first` is above, left or back; `second` is the other end; `both`) and `offsetAmount` (how much is at the first end), for parts of different lengths. Blank means the extra is past the end measured to, as in older files. Nothing in ScratchPad counts toward inventory or job costs. Unsaved edits are kept in the browser (`scratch-drafts-*`) until saved or discarded.
