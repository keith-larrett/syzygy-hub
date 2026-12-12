# Syzygy Woodworks Hub · design handoff

Version 1.0 · 12 December 2026 · for Keith Larrett, Syzygy Woodworks

This is the design for the Hub, a private, installable web app (PWA). It replaces Google Calendar time blocking, Todoist, TSheets, Airtable and the home-made Gantt app with one tool. Its most important job is to show, live, whether each job is making money.

The original brief is in `docs/original-brief.txt`. Where this spec and the brief differ, this spec wins; each difference is listed under **Decisions made in the design**.

---

## 1. How to read this bundle

| Folder | What it holds |
|---|---|
| `screens/` | A PNG of every artboard, numbered in reading order. These are the visual source of truth. |
| `design-source/` | The artboards as HTML (`.dc.html`, Claude Design format), the canvas index and the logo SVGs. Useful for exact spacing, colours and copy. Open any file in a text editor; the markup is plain HTML with inline styles. |
| `tokens/` | `tokens.css` (CSS custom properties) and `tokens.json`. Start the app's stylesheet from these. |
| `data/` | `sample-data.json`: the clients, jobs, phases, stock and numbers used in the screens. Good seed data for development. |
| `prompts/` | Ready-to-paste prompts for Claude Code and for a Claude chat. |
| `docs/` | The original brief. |

The live, editable design canvas is at https://claude.ai/code/artifact/2e179d49-6af6-40e5-bf25-ea0e1ac505d4 (private to Keith).

---

## 2. Product principles

1. **The job is the centre.** Tasks, time entries, stock pulls and schedule bars all belong to a job, or to a non-job project (Personal, Investing, Woodturning, CNC, Shop improvement).
2. **Money is always visible.** Running profit and rate appear on Today, the job, the jobs list and the profit screens.
3. **One or two taps in the shop.** Clock in, tick a task, pull stock: each is one or two taps, with 56 px targets, and works with no signal.
4. **Direct manipulation everywhere.** Anything with a time or position can be dragged, stretched and duplicated, on mouse and touch, at least as fluidly as Google Calendar.
5. **Every change can be undone** from a 6-second toast or Ctrl-Z.
6. **Claude proposes, Keith approves.** Claude never changes data without an approval card.

---

## 3. Visual system (light theme only)

Keith chose a light theme only. There is no dark theme.

### Colour

Paper, walnut and brass from the Gantt app. Cherry red (#560D0C, from the logo data sheet) is used only for the logo, the active navigation item and the running clock. Full list in `tokens/tokens.css`.

| Token | Hex | Use |
|---|---|---|
| paper | #F8F5F0 | Page background |
| surface | #FFFDF9 | Cards, inputs |
| surface-2 | #F0EDE8 | Rails, secondary buttons |
| line | #E4DDD2 | Hairlines |
| border | #9A8B73 | Control edges (3:1) |
| ink | #2C2416 | Body text |
| heading | #1A120A | Headings, figures |
| muted | #6E5F49 | Labels, captions (passes 4.5:1 at 11 px) |
| brass | #8B6914 | Primary actions, focus ring |
| cherry | #560D0C | Logo, active nav, running clock only |
| good / warn / bad | #1F6E35 / #8F5200 / #C0262C | Profit status (with soft fills) |

### Profit status

- **Rate so far** = (quote − materials so far) ÷ hours so far.
- **Projected rate** = (quote − projected materials) ÷ (hours so far + remaining estimated hours). This drives the colour.
- **Running profit** = quote − hours × shop rate − materials so far.
- **Good** at or above the shop rate ($75). **Warn** within the amber band (10%, so $67.50 to $74.99). **Bad** below that.
- Never colour alone: good has a check, warn a triangle, bad a down arrow, each with a word ("On rate", "Close", "Below").

### Time-block categories

Ten muted fill and edge pairs, editable in Settings: job work, admin and email, design and estimates, app development, exercise, reading and mindfulness, personal, woodturning, CNC, shop improvement. Blocks use the tinted fill with a 1 px edge in the category colour; no coloured left bars.

### Type

- **Playfair Display 400** for page and section titles (44 / 32 / 24 px).
- **DM Sans 300–600** for body and controls (18 title, 15 body, 14 dense, 13 label).
- **DM Mono 400–500** for every number, date, time and the uppercase eyebrows (11 px, +12% tracking). Always `font-variant-numeric: tabular-nums`.

### Spacing, radius, elevation

- Spacing on a 4 px base: 4, 8, 12, 16, 24, 32, 48.
- Radius: 4 chips, 8 buttons and blocks, 12 cards, 16 phone sheets and pill, 999 clock pill on laptop.
- Elevation: e0 flat cards; e1 hover; e2 lifted item while dragging (shadow plus 1° tilt); e3 menus, sheets, toasts.

### Icons

24 px line icons, 1.75 px stroke, `currentColor`, round caps. The set is drawn inline in the source files.

### Touch

44 px minimum, 56 px for the clock button, steppers and phone list rows.

### Logo

Use the files in `design-source/brand/`:

- `logo-stacked.svg` in the style guide and reports.
- `logo-mark.svg` with `logo-wordmark.svg` side by side in the laptop sidebar.
- `logo-mark.svg` alone in the collapsed rail.

These are cropped from Keith's own `Syzygy_Stacked_Color.svg`; the lettering is Bitter, outlined.

---

## 4. Layout and navigation

**Sections, in order:** Today, Calendar, Tasks, Jobs, Clients, Inventory, Schedule, Profit, then Time, Equipment, Reports, Settings. An "Estimates · later" slot is reserved.

| Device | Layout |
|---|---|
| Phone, about 390 px | Bottom tab bar: Today, Calendar, Tasks, Jobs, More. Clock pill above the tab bar whenever a timer runs. Calendar is a day view with a day strip; swipe between days. Quick add and Ask Claude sit top right. |
| Tablet, 820–1180 px | Collapsed icon rail. Two panes where useful: list plus detail, and calendar plus task tray. |
| Laptop, 1280 px and up | Full sidebar with the logo and a sync line at the foot. Top bar with global search (/), running clock, Add (Q) and Ask Claude. Three panes where useful: tray, calendar, details. |

### Global elements on every screen

- **Quick add:** task, block, time entry, purchase or stock pull, with the current job filled in.
- **Running clock:** job, phase and elapsed time; switch and stop in one tap.
- **Search** across clients, jobs, tasks, stock and suppliers.
- **Sync indicator** with four states: Synced 9:38, Syncing n changes, Offline · n waiting, Google Calendar sync error · Retry.
- **Undo toast:** 6 s, with a brass bar that drains.
- **Ask Claude:** a side panel on laptop and tablet, a sheet on phone. Proposed changes appear as cards with Approve and Reject.

---

## 5. Screens

Every screen is in `screens/` as a PNG and in `design-source/` as HTML.

| # | Screen | PNG | Source | Size |
|---|---|---|---|---|
| 01 | Style guide | `screens/01-Main.png` | `design-source/Main.dc.html` | 1440×2260 |
| 02 | Components | `screens/02-Components.png` | `design-source/Components.dc.html` | 1440×2300 |
| 03 | Interaction states | `screens/03-InteractionStates.png` | `design-source/InteractionStates.dc.html` | 1440×1880 |
| 04 | Today · phone | `screens/04-TodayPhone.png` | `design-source/TodayPhone.dc.html` | 390×844 |
| 05 | Today · tablet | `screens/05-TodayTablet.png` | `design-source/TodayTablet.dc.html` | 1180×820 |
| 06 | Today · laptop | `screens/06-TodayLaptop.png` | `design-source/TodayLaptop.dc.html` | 1440×1000 |
| 07 | Calendar day · phone · dragging | `screens/07-CalendarDayPhone.png` | `design-source/CalendarDayPhone.dc.html` | 390×844 |
| 08 | Calendar week · tablet · dragging a task | `screens/08-CalendarWeekTablet.png` | `design-source/CalendarWeekTablet.dc.html` | 1180×820 |
| 09 | Calendar week · laptop · Shift-stretch | `screens/09-CalendarWeekLaptop.png` | `design-source/CalendarWeekLaptop.dc.html` | 1440×960 |
| 10 | Job detail · phone | `screens/10-JobDetailPhone.png` | `design-source/JobDetailPhone.dc.html` | 390×844 |
| 11 | Job detail · tablet | `screens/11-JobDetailTablet.png` | `design-source/JobDetailTablet.dc.html` | 1180×940 |
| 12 | Profit overview · phone | `screens/12-ProfitOverviewPhone.png` | `design-source/ProfitOverviewPhone.dc.html` | 390×844 |
| 13 | Profit overview · laptop | `screens/13-ProfitOverviewLaptop.png` | `design-source/ProfitOverviewLaptop.dc.html` | 1440×900 |
| 14 | Job profit detail · laptop | `screens/14-JobProfitDetailLaptop.png` | `design-source/JobProfitDetailLaptop.dc.html` | 1440×1100 |
| 15 | Pull to job · phone · offline | `screens/15-PullToJobPhone.png` | `design-source/PullToJobPhone.dc.html` | 390×844 |
| 16 | Tasks · phone | `screens/16-TasksPhone.png` | `design-source/TasksPhone.dc.html` | 390×844 |
| 17 | Tasks with task editor · laptop | `screens/17-TasksLaptop.png` | `design-source/TasksLaptop.dc.html` | 1440×960 |
| 18 | Time clock and timesheets · laptop | `screens/18-TimeLaptop.png` | `design-source/TimeLaptop.dc.html` | 1440×1000 |
| 19 | Jobs list · laptop | `screens/19-JobsListLaptop.png` | `design-source/JobsListLaptop.dc.html` | 1440×900 |
| 20 | New job from template · laptop | `screens/20-NewJobLaptop.png` | `design-source/NewJobLaptop.dc.html` | 1440×1000 |
| 21 | Clients · laptop | `screens/21-ClientsLaptop.png` | `design-source/ClientsLaptop.dc.html` | 1440×900 |
| 22 | Inventory · phone | `screens/22-InventoryPhone.png` | `design-source/InventoryPhone.dc.html` | 390×844 |
| 23 | Inventory and item detail · laptop | `screens/23-InventoryLaptop.png` | `design-source/InventoryLaptop.dc.html` | 1440×960 |
| 24 | Purchasing, receiving and Ask Claude · laptop | `screens/24-PurchasingLaptop.png` | `design-source/PurchasingLaptop.dc.html` | 1440×900 |
| 25 | Schedule (Gantt) · laptop | `screens/25-ScheduleLaptop.png` | `design-source/ScheduleLaptop.dc.html` | 1440×900 |
| 26 | Equipment · laptop | `screens/26-EquipmentLaptop.png` | `design-source/EquipmentLaptop.dc.html` | 1440×900 |
| 27 | Shop-rate report and Ask Claude · laptop | `screens/27-ShopRateLaptop.png` | `design-source/ShopRateLaptop.dc.html` | 1440×1000 |
| 28 | Monthly report · laptop | `screens/28-MonthlyReportLaptop.png` | `design-source/MonthlyReportLaptop.dc.html` | 1440×1100 |
| 29 | Settings · laptop | `screens/29-SettingsLaptop.png` | `design-source/SettingsLaptop.dc.html` | 1440×900 |
| 30 | Empty, loading, offline and error · phone | `screens/30-StatesPhone.png` | `design-source/StatesPhone.dc.html` | 1440×2460 |
| 31 | Storyboard A · Morning planning | `screens/31-StoryA.png` | `design-source/StoryA.dc.html` | 1440×1260 |
| 32 | Storyboard B · Starting work in the shop | `screens/32-StoryB.png` | `design-source/StoryB.dc.html` | 1440×940 |
| 33 | Storyboard C · Marking materials used | `screens/33-StoryC.png` | `design-source/StoryC.dc.html` | 1440×940 |
| 34 | Storyboard D · Receiving a purchase | `screens/34-StoryD.png` | `design-source/StoryD.dc.html` | 1440×820 |
| 35 | Storyboard E · Checking a job’s profit | `screens/35-StoryE.png` | `design-source/StoryE.dc.html` | 1440×1400 |
| 36 | Storyboard F · Starting a new job | `screens/36-StoryF.png` | `design-source/StoryF.dc.html` | 1440×1400 |
| 37 | Storyboard G · Reviewing the shop rate | `screens/37-StoryG.png` | `design-source/StoryG.dc.html` | 1440×880 |
| — | Prototype A · morning planning (interactive) | storyboard A | `design-source/PrototypeA.dc.html` | 1440×900 |
| — | Prototype B · starting work in the shop (interactive) | storyboard B | `design-source/PrototypeB.dc.html` | 390×844 |

Priority screens for the first build: Today, Calendar (week and day), Job detail, Profit overview, Job profit detail.

---

## 6. Components

Drawn on the Components board (`screens/02-Components.png`):

- time block (rest, current, done, Google read-only, fixed appointment, recurring)
- task row (56 px, swipe actions) and task chip inside a block
- clock button and clock pill (phone and laptop, running, idle, offline)
- Gantt bar (in progress, complete, not started, on hold, new; dependency arrow)
- job card, profit row
- stock row with whole-unit stepper
- context menu, undo toast, sync indicator, empty state

---

## 7. Interaction model

Applies to time blocks, tasks, time entries and Gantt bars. All states are drawn on the Interaction states board (`screens/03-InteractionStates.png`).

| Action | Mouse and keyboard | Touch |
|---|---|---|
| Move | Drag. Tray tasks drop into blocks; dropping on empty time makes a block. | Long-press 400 ms (haptic tick), then drag. The view auto-scrolls in edge zones. |
| Change duration | Drag the top or bottom edge; the cursor changes on hover. | Select, then drag the edge handle (56 × 36 hit area). |
| Push later items | Hold Shift while moving or stretching. | A "Push later items" switch chip appears at the top while dragging. |
| Duplicate | Ctrl-drag (Alt-drag on Mac), right-click Duplicate, or D. | Long-press menu, Duplicate, then place. |
| Carry over | Right-click "Copy to tomorrow morning", or T. | Same from the long-press menu; swipe left on a task row. |
| Undo | Ctrl-Z, or the toast. | The toast. |

### Rules

- **Snap:** every 15 minutes (Settings). Arrow keys nudge one step; Shift-arrow nudges and pushes.
- **During a drag:** a dashed ghost stays at the origin; the lifted item gets e2; a live label shows "11:00–2:00 · 3 h"; a brass snap guide marks the target; the drop target is highlighted.
- **Push later:** later items on the same day slide live with their new times.
  - A fixed appointment (client visit) never moves. The push stops there and warns.
  - Running past the end of the working day only warns.
- **Overlaps** are allowed and drawn side by side.
- **Recurring items:** "This one / This and following / All" is asked after the drop, never before.
- **Touch:** a short tap opens; a long-press picks up; a plain swipe scrolls. A picked-up item is dropped only by lifting the finger.
- **Context menu** (right-click and long-press share it): Duplicate, Copy to tomorrow morning, Move to…, Start clock, Mark done, Open job, Delete.
- **Sync glyph:** every change shows a small sync glyph on the changed item until Firestore and Google confirm; offline shows the cloud-off glyph.

### Clock

- Tapping a block opens it. Starting the clock is the big Start button, so a mis-tap never starts billing.
- At block end, a prompt offers: switch to the next block's job, extend 15 m, or clock out.
- Switching job is two taps from the pill. The next block's job is listed first.

---

## 8. Offline, sync and states

- **Works offline:** the clock, task ticks and stock pulls save on the device and sync later. Offline is never shown as an error.
- **Two-way sync with one Google Calendar** that Gwen also sees.
  - Her events show read-only, in a lighter dashed style.
  - Events made in Google become blocks (Settings toggle).
- **Every error says what still works:** "Couldn't load today. Your clock is still running."
- **State designs:** empty, loading, offline and error for Today, Calendar, Job detail and Pull to job are on `screens/30-StatesPhone.png`.

---

## 9. Suggested data model (Firestore)

A starting point, not a requirement. Amounts in cents, times as ISO strings or Firestore timestamps.

| Collection | Key fields |
|---|---|
| `settings/main` | shopRate, amberBand, snapMinutes, workingDay {start, end}, stalePriceDays, categories [{id, label, fill, edge}], blockTemplates |
| `clients` | name, phone, email, address, siteCard {gate, parking, notes} |
| `jobs` | clientId, name, type (built-ins, fireplace surrounds, floating shelves, millwork), status (lead, quoted, in progress, finishing, installing, closed, on hold), quote, materialsEstimate, phases [{n, name, on, estMinutes, steps[]}], dependsOn |
| `projects` | Non-job buckets: Personal, Investing, Woodturning, CNC, Shop improvement |
| `tasks` | jobId or projectId, phase, title, estMinutes, due, priority, repeat, notes, checklist[], attachments[], blockId, done, doneAt |
| `blocks` | title, categoryId, start, end, rrule, jobId, phase, address, startClockOnStart, fixed, googleEventId, source (hub or google), readOnly |
| `timeEntries` | jobId or overheadCategory, phase, start, end, note, approvedDay |
| `items` | category (wood, finishes, hardware), name, supplierId, supplierCode, unit, onHand, lowAt, avgCostCents, lastPriceCents, lastPurchaseAt, photo |
| `stockMoves` | itemId, jobId, qty (− pull, + receive, ± adjust), unitCostCents, at, source |
| `suppliers` | name, account, contact |
| `purchaseOrders` | supplierId, status (list, ordered, received, part), lines [{itemId, qty, poPriceCents, invoicePriceCents}], tracking[], receiptPhoto |
| `equipment` | name, maker, model, boughtAt, priceCents, photo, schedule[], log[] {date, type, notes, costCents} |
| `claudeProposals` | prompt, summary, changes[], status (pending, approved, rejected) |

**Derived, not stored:**

- **Labor value** = minutes ÷ 60 × shop rate.
- **Running profit, rate so far and projected rate** per section 3.
- **Average cost on receiving** = (onHand × avg + qty × invoice price) ÷ (onHand + qty).
- **Stale price** = no purchase in `stalePriceDays`.

---

## 10. Decisions made in the design

1. **Projected rate.** Rate so far flatters early jobs (Mudroom shows $185.58/h at 43% done), so the projected rate drives the colours. Both are shown.
2. **Amber overlaps "losing money."** With labor costed at $75, any job under $75/h already shows negative running profit. Decide which signal Keith reacts to.
3. **Push later stops at fixed events** and only warns past the end of the working day.
4. **Copy to tomorrow** moves a task (the original is marked with its new time) and copies a block.
5. **Profit on phone** lives under More. Today's "Needs a look" surfaces at-risk jobs in the shop.
6. **Light theme only.**
7. **Brand red is #560D0C** (logo data sheet), not #5C0B0C (brief).
8. **New-job quote check.** The New job screen checks the quote against the shop rate with the typical overrun before the job is created.

## 11. Not designed yet

- Job profit detail on tablet and phone.
- Calendar month view.
- Phone versions of the block and task editors.
- Estimates (a later phase).

## 12. Out of scope

Invoicing and bookkeeping (QuickBooks stays), multi-user roles, a public site, estimates.
