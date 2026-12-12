# Syzygy Hub · handoff addendum 1

12 December 2026 · decisions by Keith after reviewing the Claude Design handoff v1.0.

Put this file in the repository as `design/HANDOFF-ADDENDUM.md`. **Where it differs from `HANDOFF-SPEC.md`, this addendum wins.**

---

## A. Decisions (replaces spec section 10 items 1, 2, 4, 6)

1. **Profit colour.** The colour (good / warn / bad) comes from the **projected rate**. **Running profit** is shown in `bad` red text, with a down arrow, whenever it is below $0, even when the row colour is amber or green. Both signals are always visible.
2. **Amber band** stays at 10% of the shop rate ($67.50 to $74.99 at $75), editable in Settings.
3. **Starter template phases** are the 13 phases below, from Keith's Todoist history. They replace the phase names in the screens and in `data/sample-data.json`. Phases are data, so screen layouts don't change. Optional phases start switched on or off as listed.

   | # | Phase | Typical steps | Optional |
   |---|---|---|---|
   | 0 | Lead and design | Site meeting; measure; SketchUp or eCabinets design; revisions; estimate; contract and final renderings; deposit | No (overhead, not billed) |
   | 1 | Preliminaries | Set up job; add to schedule; finalize SketchUp and Aspire cut files; check glue, stain, veneer and finish stock; order sheet goods; order hardware; log orders; plan the rest of the work | No |
   | 2 | Cabinet boxes | Cut parts on CNC; sand edges; edgeband decks, tops and soffits; biscuit, Tenso or pocket-hole joinery; assemble | No |
   | 3 | Shelves | Cut blanks; laminate in vacuum press; cut to size; biscuit and edgeband | Yes |
   | 4 | Doors, drawer fronts and panels | Cut blanks; sand MDF edges; laminate; cut to size and edgeband; mill stiles and rails; Tenso joinery; door moldings; glue up end panels; bore hinges; drill pulls | No |
   | 5 | Drawer boxes | Build; glue up; laser-engrave logo on sides | Yes |
   | 6 | Moldings and trim | Mill lumber; run crown; mantel and upper crown; clean up | Yes |
   | 7 | Countertop | Build; cut to size; edgeband | Yes |
   | 8 | Back panel and slats | Work out in Aspire; cut on CNC; sand | Yes |
   | 9 | LED lighting | Plan lighting; notch shelves; drill for cables; prepare LED strips | Yes |
   | 10 | Finishing | Sand all parts; primer; sand primer; top coats; putty and caulk; spray backsides. Or outsource (see C) | No |
   | 11 | Delivery and installation | Install, often in sections; punch list | No |
   | 12 | Close-out | Portfolio photos; estimate vs actual review; receipts to Gwen | No |

4. **Copy to tomorrow copies; it never moves.** Right-click "Copy to tomorrow morning", `T`, and swipe-left on a task row all create a copy at the start of the next working day. The original stays where it was, shown as **"Carried over"** (muted, with a ↪ glyph and the new date), so estimate-vs-actual history keeps the record of what slipped. Ticking the copy done does not tick the original. Blocks copy the same way.
5. **Tax and freight are part of cost.** On receiving, invoice tax, freight and delivery charges are spread across the lines in proportion to each line's value and added to the unit cost before the weighted average is recalculated:
   - landed unit cost = invoice unit price + (line value ÷ subtotal × (tax + freight)) ÷ qty
   - average cost = (onHand × avg + qty × landed unit cost) ÷ (onHand + qty)

   The receiving screen shows tax and freight as their own rows above the total, and a "Landed" column beside "Invoice price". `purchaseOrders` gains `taxCents` and `freightCents`; each line stores `landedUnitCents`.
6. **Light theme only**, confirmed. Do not build a dark theme or a theme switch; remove the Theme row from Settings.
7. **Profit on phone lives under More**, with at-risk jobs on Today, as designed.

---

## B. Job costs outside inventory (new)

Running profit must include costs that never pass through inventory: outsourced finishing (Roberts Refinishing), one-off purchases for a job, delivery fees and subcontractors.

- New collection `jobCosts`: jobId, phase, vendor, description, amountCents (including tax and freight), date, receiptPhoto, source (manual, receipt).
- **Materials so far** in every profit formula = inventory pulls + `jobCosts`. Show them separately in the Job detail Materials tab as "From stock" and "Other costs", each with a subtotal.
- Snap receipt (phone quick add) asks: "Stock purchase" (goes to a purchase order) or "Job cost" (goes to `jobCosts` for the chosen job). Claude reads the receipt in both cases and proposes the lines for approval.
- A phase step can be marked **Outsourced**: it carries a vendor and an expected cost instead of estimated hours, and the actual cost is the matching `jobCosts` entry.

---

## C. Finishing schedules (new, build in the Tasks and Calendar phase)

Replaces the "Spray Schedule" Google calendar.

- A **finishing template** is an ordered list of steps, each with a duration and a wait (cure) time after it: for example Set up 30 m; Primer coat 1 h, cure 1 h; Sand primer 1 h; Top coat 1 1 h, cure 2 h; Top coat 2 1 h, cure 2 h; Clear coat 1 h; Clean gun 30 m.
- Each template lists the finishes it uses (from inventory) with expected quantities.
- From a job's Finishing phase: "Add finishing schedule" → pick template → pick start time. The steps land on the calendar as linked blocks, with the cure gaps left free. Dragging one step with push-later moves the rest of the sequence and keeps the cure gaps.
- Marking the schedule done offers to pull the listed finishes from inventory to the job.
- Templates are edited in Settings, beside block templates.
- Design reuses existing components (time block, task row, stock row). No new visual design is needed.

---

## D. Smaller fixes

- **Monthly report** (approved by Keith 12 Dec 2026): rename "Revenue billed" to **"Work completed"** = sum over jobs of quote × (hours so far ÷ estimated hours, capped at 100%) for hours clocked that month. Year-end uses quotes of jobs closed in the year.
- **Equipment:** replace the "$[PRICE]" placeholder with the real purchase price field.
- **Today on phone:** hide the clock pill while the current-block card that shows the same running timer is on screen.
- **Phone block and task editors** were not designed. Build them as bottom sheets using the laptop editor fields and the phone sheet style from Pull to job.
