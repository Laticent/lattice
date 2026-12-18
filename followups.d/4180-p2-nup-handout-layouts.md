---
origin: 4180
priority: P2
recorded: 2026-12-14
area: docs
severity: medium
deferred: off-path — the owner ordered 2-up and 4-up handouts as their own PR after #4180 (2026-12-14)
swimlane: engineering/decisions/2026-12-14-printed-handout.md
source: https://github.com/Laticent/lattice/pull/4180
---

# 2-up and 4-up handouts on the signed-off print grid

```text
  P2 · [no ticket] 2-up and 4-up with notes, and the no-notes N-up sheets, on the handout grid
       why       — the owner signed off one print system for 1, 2 and 4 slides per page, with and
                   without notes (https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST). #4180 ships 1-up
                   with notes; the owner ordered the rest as the next PR. Today the no-notes N-up
                   print still uses the old nUpCells sheet (2-up landscape stacks small slides).
       how       — extend handout-layout.mjs with the cells the prototype drew (scratchpad gen.mjs:
                   2-up portrait rows, 2-up landscape columns, 4-up portrait rows only; a long 2-up
                   landscape note gets its own continued page), drawn by handout-pdf.mjs.
       done when — the 12-case matrix prints from the real export, dark and light, and the owner
                   signs off the renders.
```
status    — narrowed 2026-12-18 (backlog pass 4): `nupLayout` landed in #4138 (1, 2 and 4 slides, with and without
            notes, `handout-layout.mjs:206`), and the print panel sends every layout through `buildHandoutPdf`.
            Left: print the 12-case matrix from the real export in dark and light, and get the owner's sign-off on
            the renders.
