---
status: shipped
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
worker or timeout change, and retire followups.d/3367 into this note · PRs #3398, #3843, #3857, #3862*

## 1. What went wrong

`npx vitest run src/lib/compose src/components/studio` (docs/) passed alone but failed 27 to 109 tests when a 4-worker
Playwright run shared the 4-core box (2026-11-21, PR #3398). In the merge queue, where `docs-test` runs alone, the
followup first found nothing: of about 350 runs from 2026-11-08 to 11-22, `docs-test` failed 3 times, none of them G1
(runs 43376276820, 43994458532, 43999565415), so G1 read as local-only. Later queue runs did eject PRs on whole-Studio
tests: run 47538269089 ("Draft all" past the 3 s budget, #3843) and run 47541814002 (a leftover toast, fixed in #3843).
#3843 put each at about 1 in 300 `docs-test` runs.

Full docs suite on the 4-core sandbox, 2026-11-22: alone 492–499 s, all green; beside a Playwright run 2,989–4,084 s
with 64–102 failures; `--maxWorkers=2` alone 703 s, green. Under the heaviest load the corpus-wide `rendered-index`
(3 times, at its 240 s limit), `payload-elision.oracle` and `deck-render.hole` also timed out. Never measured:
`--maxWorkers=2` loaded, and `--pool=forks` alone and loaded.

## 2. The four causes

| | cause | outcome |
|---|---|---|
| G2 | a timed-out test's leftover work landed on the next test's page (about 10 failures) | fixed, #3398: `docs/src/test/orphan-guard.ts` |
| G3 | five tests each swept the whole shipped corpus | fixed, #3398: one test per deck (`docs/src/test/corpus.ts`) |
| G4 | `studio.editor-hold` and `studio.controls` raced product timers (the 6 s first-slide backstop, the strip notes) | fixed, #3398: each file drops exactly those timers and checks a signal |
| G1 | about 90 whole-Studio tests do real CPU work (about 10 StudioShell renders each): 1–4 s alone, 20–43 s under load. `studio.findings-fix` ("1 to address") and the `StudioShell` tablet tour row, first counted as G4, are G1 on Testing Library's 3 s budget | mitigated: scoped waits, below |

Two corpus-wide tests stay whole because neither nears 20 s: `scoped-resync`'s "scoped resync over every deck" (its own
600 s limit) and `raw-block`'s "opens every deck". Split them too if unit tests are ever made to share the box with a
browser run. `engineering/decisions/2026-08-23-jsdom-suite-timeout-budget.md`
had already measured that the render work cannot be cut cheaply.

## 3. G1: scope the waits

#3843 profiled `studio.findings-fix`: `screen.findByRole` re-runs its query on every DOM mutation and works out the
role of every element on the page. While the Studio rendered, that polling took 5.9 s of CPU against 2.1 s for the
render. The flake desk had ruled out a bigger timeout. A worker or pool change is the owner's call (the followup's
open question), so the flake desk kept this rollout to test code and asked for every page-wide role wait in the
whole-Studio files to wait for its container first.

- #3857 (P1): `studio.controls` (86 waits) and `StudioShell` (55).
- #3862 (P2): the other six whole-Studio files (35 waits). Files that render one layout, not the Studio, keep
  their page-wide waits: their page is that layout.

Measured, paired runs (the old and the scoped file side by side, idle and at 4 workers beside 4 CPU burners):

| file | first wait | idle, median before → after | load, median before → after |
|---|---|---|---|
| `StudioShell` (#3857) | the rail's Open Library, mid-render | 291 → 16 ms | 159 → 49 ms |
| `studio.coach-card` | the Coach card's "The ask", mid-render | 72 → 17 ms | 206 → 132 ms |
| `studio.refine` | the editor's stub button (cold editor) | 94 → 61 ms | 307 → 200 ms |
| `studio.local-components` | the preview's New slide door | 96 → 50 ms | (file did not run, below) |
| `studio.controls` (#3857) | a Palette menu item, menu already open | 44 → 54 ms | 116 → 152 ms |
| `studio.theme-depth` | the settings palette combobox, settled | 15 → 34 ms | 77 → 76 ms |
| `studio.coach-card-race` | the Coach card's Structure, settled | 169 → 196 ms | 364 → 350 ms |
| `studio.fuzz` | the deck menu's items, menu open | 14 → 18 ms | 39 → 44 ms |

No file's wall time moved beyond run-to-run noise, idle or loaded. Two tests sit at their limits under this load
(4 workers beside 4 burners on 4 cores, about twice CI's), on code this rollout did not touch:

- `studio.local-components`: its `beforeAll` (the panel preload) passed vitest's 10 s hook budget in all 8 loaded runs,
  4 old and 4 new, so the file skipped. This is the hook-budget shape already seen in `studio.coach-profile` and
  `studio.editor-hold`.
- `studio.theme-depth`, "refuses to save one palette onto ANOTHER saved palette's name": 18.2–19.4 s under load on the old
  file (0 of 4 failed) and 18.2–20.3 s on the new one (3 of 4 passed 20 s), against a 20 s limit; about 6 s idle.
  Neither the test nor its helpers have a converted wait, so both arms run the same code there. With 4 samples a side
  the gap read as noise at the limit, but it was observed, so it was rerun: 10 paired loaded runs per arm on the same
  rig, all 20 green, the test taking 12.5–13.5 s old and 11.9–13.6 s new. That container loaded more lightly than the
  first pass (about 13 s against 19 s), so the rerun shows the two arms equal, not how close to the limit they sit.

The 🧪 flake desk ruled both a watch item, not a fix (`engineering/testing.md` §When to stop): neither shows in CI or
the merge queue. If either fails in CI or ejects a PR, it returns to the flake desk as G1 render cost.

**What it buys.** A wait that polls while the Studio renders gets several times faster, and that is the failure's
shape: a wait running past the 3 s budget mid-render. A wait on a settled page gains nothing, and no file's total time
moved beyond noise. So this narrows the window for an ejection; it does not make the Studio tests cheaper.

## 4. What stays open

Only merge-queue history shows whether the ejection rate falls. Before: about 1 in 300 `docs-test` runs ejected a PR
on a Studio unit test. The flake desk watches it on #2035. If the rate holds, the next lever is the render cost itself
(G1), which needs the owner: a worker or pool change for the docs suite, or a change to what the tests render. That is
the followup's original done-when ("the owner has picked a config"); it was never answered, and it stays open here as
the next ❓ if the rate holds.

## 5. One test, one job: the Logo rows (2026-12-31)

`studio.controls` "the Logo field writes `logo:`" timed out at its 20 s limit in 12 of 20 runs on `main` beside a full
Studio suite, counted by the session that reported it. Nothing it waits for was late. It was G1 in its plainest form:
one chain of three menus and two edits, about 3 s on an idle machine, over half of it spent getting to the settings
section.

The fix (#4870) changes test code only, with the same limit:

- Four tests each run two neighboring steps of the old chain, from a deck that holds at least the words the chain had at
  that point. A step that forgets what the step before it wrote still fails. A fifth opens with no logo, writes the file
  twice and picks a placement.
- Every wait for the `logo:` line also checks that no old-style key was written.
- The file's `beforeAll` loads the Editor with the other chunks. Cold, it cost whichever test ran first about 0.6 s on an
  idle machine.

Measured beside 16 CPU burners on 4 cores (load 11 to 20), the Logo tests alone, 30 runs each:

| | failed | slowest test, median | slowest test, max |
|---|---|---|---|
| the old chain | 30 of 30 | past 20 s | past 20 s |
| first split, Editor cold | 1 of 30 | 15.6 s | past 20 s |
| as merged, Editor loaded first | 0 of 30 | 14.3 s | 15.6 s |

Two things cost time here. Loading the Editor first was not enough alone: the old chain then took 21 to 24 s under a
similar load. And four earlier splits each lost something the chain checked, which a checker found by breaking the product
and comparing old with new. Before splitting a chain, list every check it makes, the ones it makes only by its order
included, and name the new test that makes each. Then run the breaks against both versions.
