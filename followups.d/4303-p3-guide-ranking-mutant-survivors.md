---
origin: 4303
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: off-path — the survivors are in the Guide's mark ranking, which 4303 does not change; each needs a fixture that reaches the rule
swimlane: engineering/decisions/2026-12-18-guide-proportional-marks.md
source: https://github.com/Laticent/lattice/pull/4303
---

# Two Guide ranking rules have no test that fails when they break

```text
  P3 · [no ticket] give the two surviving ranking mutants a test that kills them
       why now   — tools/mutate-guide-gestures.mjs counted every mutant as killed until 4303:
                   vitest 5 writes its JSON report to a file, the tool parsed stdout, every
                   parse threw, and the catch read it as a failure. Fixed on 4303 (it reads the
                   report file, runs an unmutated control first, and stops on a suite that does
                   not load). The honest run: 115 mutations, 113 killed, 2 survived. Both are
                   older than 4303 and in code it does not touch:
                     - "a short corroborated mark outranks the exact one" (passed.sort by
                       labelLen, then corroborated)
                     - "the label tier claims a chart slide's frame sentence" (the label tier's
                       FIGURE_SELECTOR guard)
       where     — docs/src/components/studio/present-guide.ts (findValueLedMark's ranking,
                   findLabelTarget); docs/src/components/studio/present-guide.test.ts
       done when — node tools/mutate-guide-gestures.mjs reports 0 survived, or a mutant shown to
                   be EQUIVALENT is removed with a note saying why, as the tool's other notes do.
```
