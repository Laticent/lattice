---
origin: 4063
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: off-path — lib/core/slide-title.mjs `clean` is the shared title kernel of the lint's title rules, the Lente outline and every Studio title; changing it moves lint findings and outline titles, which is its own reviewed change, not this dedupe's
swimlane: engineering/decisions/2026-12-12-lente-deck-facts.md
source: https://github.com/Laticent/lattice/issues/4063
---

# Slide titles keep single-`_` and single-`~` emphasis marks

```text
  P3 · [no ticket] Lente's title rule strips `**`, `__`, `*`, `~~` but not a single `_` or `~`
       seen      — `# _Why_ now` titles as "_Why_ now" (lib/core/slide-title.mjs `clean`, ~:147). The Studio's old
                   hand-written readers stripped every `_`, which mangled `snake_case_name`; the kernel keeps both.
       why now   — since the Studio dedupe every Studio title reads the kernel, so a deck that italicizes with `_x_`
                   shows the marks in Present's section names, the motion sheet and the change card.
       where     — `clean` in lib/core/slide-title.mjs: drop a `_` or `~` pair only at word boundaries (CommonMark's
                   left/right-flanking rule), so `snake_case_name` survives.
       done when — `_Why_ now` titles "Why now", `snake_case_name` stays, and the lint's title rules and the Lente
                   outline tests still pass.
       evidence  — a kernel test with both cases.
       verify    — tier 1: one checker (shared kernel).
```
