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
