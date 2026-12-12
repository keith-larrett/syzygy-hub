# Kickoff prompt for Claude Code

**How to use it:**
1. Unzip this bundle into the root of the Hub repository, as a folder named `design/`.
2. Open the repository in VS Code and start Claude Code.
3. Paste the prompt below.

**Model and effort:**
- Start with **Opus at high effort, in plan mode**. The first session sets the architecture: data model, offline sync, the drag engine and Google Calendar sync. Mistakes there are expensive to undo.
- Once the plan is approved, switch to **Sonnet at medium effort** for screen-by-screen building.
- Go back to **Opus, high effort** for:
  - the calendar drag, resize and push-later engine
  - Google Calendar two-way sync
  - the offline queue
  - the profit calculations

  These are the parts where subtle bugs hide.

If you keep an "App Security Reference / Syzygy Woodworks Development Standards" document, attach it to the first session too.

---

## Prompt

```
You are building the Syzygy Woodworks Hub, a private, installable PWA for my one-person cabinetry shop. The complete design is in ./design/. Read these first, in this order:

1. design/HANDOFF-SPEC.md: the spec, the source of truth.
2. design/screens/: a PNG of every screen. Match these closely: layout, spacing, type and copy.
3. design/tokens/tokens.css: start the stylesheet from these custom properties.
4. design/data/sample-data.json: seed data for development.
5. design/design-source/*.dc.html: exact HTML and inline styles for any detail the PNGs leave unclear. Treat these as reference, not code to ship; PrototypeA/B.dc.html show the intended drag and clock behaviour.
6. design/docs/original-brief.txt: the original brief; the spec wins where they differ.

Stack and hosting (my usual pattern):
- Plain HTML, CSS and JavaScript ES modules, no build step and no framework unless you make a strong case for one first.
- Firebase: Firestore with offline persistence for all data, Google sign-in, single user.
- Static files on Bluehost at https://syzygywoodworks.com/apps/hub/ (uploaded with FileZilla).
- Lessons from my other PWAs: Bluehost caches GET requests, so version asset URLs; the service worker must delete old caches on activate; manifest start_url and scope must use the absolute subfolder path /apps/hub/.
- Fonts: Playfair Display, DM Sans, DM Mono (self-host the woff2 files so the app works offline).
- Logo: design/design-source/brand/*.svg.

Hard requirements:
- Works fully offline for the clock, task ticks and stock pulls; syncs later.
- Two-way sync with one Google Calendar that my wife Gwen also sees.
- Drag, resize, push-later (Shift on laptop, a toggle chip on touch), duplicate, copy to tomorrow and undo, on mouse and touch, exactly as in spec section 7.
- Profit math exactly as in spec section 3; amounts stored in cents.
- WCAG AA contrast, visible focus, no meaning carried by colour alone, 44 px minimum touch targets (56 px for the clock).
- Light theme only.

Before writing code:
1. Propose the file and module structure, the Firestore data model (start from spec section 9), and how offline writes, undo and Google sync fit together.
2. Propose a phased build plan. My suggested order:
   1. App shell, navigation for phone, tablet and laptop, tokens, sign-in, sync indicator.
   2. Data layer with seed data, the job profit calculations, and tests for those calculations.
   3. Today, with the running clock and clock pill.
   4. Calendar day and week, with the full drag engine and undo.
   5. Job detail, the jobs list and New job from template.
   6. Profit overview and job profit detail.
   7. Tasks, Time and timesheets.
   8. Inventory, Pull to job, Purchasing.
   9. Schedule (Gantt).
   10. Clients, Equipment, Reports, Settings.
   11. Google Calendar sync.
   12. Ask Claude panel (proposals I approve).
3. List any questions, including the open decisions in spec section 10.

Wait for my approval before starting phase 1. At the end of each phase, give me a short checklist to test on my Windows laptop and my Pixel phone.
```
