---
origin: 4383
priority: P2
recorded: 2026-12-19
area: website
severity: low
swimlane: docs/src/lib/compose/pill-context.ts
deferred: off-path — option B of the owner's A/B/C question; the command center asked for it as a follow-up, measured on a phone first
source: https://github.com/Laticent/lattice/pull/4383
---

# Compose knows a kpi pill's color only once the preview has shown its slide

```text
  P2 · a kpi slide not yet shown since the deck opened wears the neutral chip in Compose
       why now   — Compose reads a context-colored pill's fill, edge and ink off the live preview, which
                   draws only the slide the Studio is on (pill-context.ts). Until the author goes to a
                   kpi slide, its pills wear the neutral filled chip (`data-cs-pending`), then switch to
                   warn or pass. Not wrong, never an outline, but a visible switch the first time.
       where     — ComposeView.tsx (the context-paint block: readPaintRef, schedulePaintRef);
                   pill-sheet.ts collectContextClasses; a hidden render built from the existing
                   single-slide renderer (no new sanitizer sink, HARD RULE #22).
       done when — every kpi pill in Compose wears its slide's color from first open, with a measured
                   cost: an extra hidden render per context-colored slide, debounced after edits.
       evidence  — FIRST the cost on a phone (iPhone Safari, or webkit-phone as the floor): time to
                   render N kpi slides hidden, and main-thread time per edit, before and after. Then the
                   two-slide e2e in compose-fidelity.spec.ts tightened: no `data-cs-pending` ever seen.
       verify    — tier 1 checker; the owner decides on the measured cost before it ships.
```
