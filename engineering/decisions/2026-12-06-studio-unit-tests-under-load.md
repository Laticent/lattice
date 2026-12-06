---
status: in-progress
summary: >
  Whole-Studio jsdom tests ran past their waits when the machine was loaded, and a few ejected merge-queue PRs. Four
  causes were found (followups.d/3367, now retired here). Three were test bugs and are fixed: leftover work from a
  timed-out test (G2), corpus-wide sweeps in one test (G3), and races with product timers (G4). The fourth (G1) is the
  Studio's real render cost. No CI, worker or timeout change was made for it. Instead every page-wide role wait in the
  whole-Studio files now waits for its container first (`docs/src/test/regions.ts`). That speeds a wait that polls while
  the Studio renders, which is the shape of the failures, and leaves file totals unchanged. The 🧪 flake desk watches the
  merge-queue ejection rate on #2035.
---

# Studio unit tests under load

*2026-12-06 · the 🧪 flake desk's ruling (session_015KSkL7iC93vutRnqY6y9BP): scope the waits, test code only, no CI,
worker or timeout change · PRs #3398, #3843, #3857 and the P2 PR*

## 1. What went wrong

`npx vitest run src/lib/compose src/components/studio` (docs/) passed alone but failed 27 to 109 tests when a 4-worker
Playwright run shared the 4-core box (2026-11-21, PR #3398). In the merge queue, where `docs-test` runs alone, a Studio
unit test ejected a PR about 1 run in 300.

Full docs suite on the 4-core sandbox, 2026-11-22: alone 492–499 s, all green; beside a Playwright run 2,989–4,084 s
with 64–102 failures; `--maxWorkers=2` alone 703 s, green.

## 2. The four causes

| | cause | outcome |
|---|---|---|
| G2 | a timed-out test's leftover work landed on the next test's page (about 10 failures) | fixed, #3398: `docs/src/test/orphan-guard.ts` |
| G3 | five tests each swept the whole shipped corpus | fixed, #3398: one test per deck (`docs/src/test/corpus.ts`) |
| G4 | `studio.editor-hold` and `studio.controls` raced product timers (the 6 s first-slide backstop, the strip notes) | fixed, #3398: each file drops exactly those timers and checks a signal |
| G1 | about 90 whole-Studio tests do real CPU work (about 10 StudioShell renders each): 1–4 s alone, 20–43 s under load | mitigated: scoped waits, below |

Two corpus-wide tests stay whole because neither nears 20 s: `scoped-resync`'s "scoped resync over every deck" (its own
600 s limit) and `raw-block`'s "opens every deck". `engineering/decisions/2026-08-23-jsdom-suite-timeout-budget.md`
had already measured that the render work cannot be cut cheaply.

## 3. G1: scope the waits

#3843 profiled `studio.findings-fix`: `screen.findByRole` re-runs its query on every DOM mutation and works out the
role of every element on the page. While the Studio rendered, that polling took 5.9 s of CPU against 2.1 s for the
render. The flake desk ruled out a bigger timeout and a worker or pool change, and asked for every page-wide role wait
in the whole-Studio files to wait for its container first.

- #3857 (P1): `studio.controls` (86 waits) and `StudioShell` (55).
- The P2 PR: the other six whole-Studio files (35 waits). Files that render one component, not the Studio, keep
  their page-wide waits: their page is that component.

Measured, paired runs (the old and the scoped file side by side, idle and at 4 workers beside 4 CPU burners):

P2_TIMING

**What it buys.** A wait that polls while the Studio renders gets several times faster, and that is the failure's
shape: a wait running past the 3 s budget mid-render. A wait on a settled page gains nothing, and no file's total time
moved beyond noise. So this narrows the window for an ejection; it does not make the Studio tests cheaper.

## 4. What stays open

Only merge-queue history shows whether the ejection rate falls. Before: about 1 in 300 `docs-test` runs ejected a PR
on a Studio unit test. The flake desk watches it on #2035. If the rate holds, the next lever is the render cost itself
(G1), which needs the owner: a worker or pool change for the docs suite, or a change to what the tests render.
