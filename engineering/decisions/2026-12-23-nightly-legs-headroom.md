---
status: in-progress
summary: >
  The Studio nightly's legs hit the 45-minute step on slow runners, not because tests got slow: on 2026-12-23 the
  suite measured 862 test-minutes against 874 planned, but legs on slow runners ran 72 to 84 test-minutes and legs on
  fast runners 54 to 67. Sixteen legs would put the worst slow-runner leg near 37 min, for about 20 more
  runner-minutes a night. On 2026-12-30 the suite had grown 12% in five nights and a leg was cut again: twenty legs.
---

# Studio nightly: legs at the 45-minute step on slow runners (2026-12-23)

**Status:** the owner picked 16 legs (2026-12-23, command center event 274fa175: "16 groups (Recommended)"); built in #4502 with the weights re-blessed from the scheduled runs of 12-20 to 12-23 (16 legs planned at 26.3 min each, max/mean 1.00; the bless script prints a plan for the input runs' leg count, 12, so the 16-leg figure comes from `planLegs` (`docs/e2e/shard-plan.mjs`) over the committed weights with N = 16).

## Why

Scheduled run 51324673366 (2026-12-23): legs 7 and 11 hit the 45-minute "Run Studio E2E" step with every test so far
passing (leg 11: 428 of 431 passed; leg 7 cut with 486 queued). Legs 3, 5 and 8 failed on tests of their own; those
belong to the 🧪 flake desk. A leg has reached the step in 9 of the last 10 scheduled nightlies:

| Night | Run | Longest leg (min) | Shortest | Sum of 12 run steps |
|---|---|---:|---:|---:|
| 12-23 | 51324673366 | 45 (cut, 2 legs) | 29 | 471 |
| 12-22 | 51052473679 | 43 | 29 | 404 |
| 12-21 | 50798911860 | 45 (cut) | 28 | 467 |
| 12-20 | 50612956391 | 45 (cut) | 29 | 425 |
| 12-19 | 50475293423 | 45 (cut) | 28 | 431 |
| 12-18 | 50279197665 | 45 (cut) | 28 | 436 |
| 12-17 | 50039821874 | 45 (cut) | 30 | 431 |
| 12-16 | 49835047010 | 45 (cut) | 28 | 474 |
| 12-14 | 49398256882 | 42 | 28 | 415 |

## Measured: what the time went to

**Method.** Every test-minute figure here is the sum of each leg's `studio-e2e-text-K/report.txt`, parsed with
`parseReport` from `docs/scripts/e2e-shard-bless.mjs` (the parser the weights come from). A cut leg's figure is a
lower bound: it stops at the step.

**The tests did not get slower in total.** On 12-23 the 12 legs measured 862 test-minutes (860 without failed
tests). The weights the legs were dealt with (`docs/e2e/shard-weights.json`, re-blessed by #4454 on 12-21) planned
874 for the same pairs, about 73 per leg. About 13 test-minutes came from pairs with no weight yet.

**Runner speed decides which legs run long.** The time from a leg's start to "Running N tests" (checkout, `npm ci`,
build) sorts the runners into two groups, and the leg's test time follows:

| Night | Fast runners (setup 239–291 s) | Slow runners (setup 309–342 s) |
|---|---|---|
| 12-23 | 4 legs: 54.0–67.4 test-min | 8 legs: 71.5–83.8 test-min (legs 7, 11 cut at 81.6, 83.8; leg 2 ran 80.1 in a 43.1-min step) |
| 12-22 | 10 legs: 52.9–64.4 test-min | 2 legs: 77.0, 81.4 test-min (steps 41.9 and 44.0 min) |

Same deal, same tests, two nights: the slow group runs about 1.3× the fast one, the ratio studio-smoke measured on
the same day (`2026-12-23-studio-smoke-time.md`). A re-bless cannot fix this; it balances planned seconds, and the
runner a leg draws is chance. #3798 found the same on 2026-12-04 (0.73× to 1.46× between runners) and went from 8
to 12 legs.

**What grew:** `studio-deleted` gained about 600 test-seconds over four projects (new tests in #4442, #4457, #4487,
#4494), `studio-chat-storage` about 250, `stage-window` about 100. That is ordinary growth a re-bless absorbs.
#4454 measured the suite growing about 7 test-minutes a night over December.

## The model

A leg's step ≈ setup + its test-minutes ÷ 2 workers. The setup inside the step (the site build before the first
test) is about 3.3 min, and it reproduces the 12-22 slow legs exactly: 3.3 + 81.4 ÷ 2 = 44.0, the measured step.
The model below uses 5.5 min, the setup from the job's start on a slow runner, as margin. The worst slow-runner leg
on 12-23, leg 11, ran 83.8 test-minutes before the cut, and it scales with the leg count as 83.8 × 12 ÷ N.
Growth: the suite gains about 7 test-minutes a night, and the worst leg gets 7 × 1.3 ÷ N of it.

| Legs | Worst slow-runner leg | Nights until it reaches 42 min | Extra runner time a run |
|---|---:|---:|---:|
| 12 (today) | ~47 min | already over | none |
| 14 | ~41 min | ~2 | ~+10 min |
| **16** | **~37 min** | **~18** | **~+20 min (+4%)** |
| 18 | ~33 min | ~34 | ~+30 min (+6%) |

A run today costs about 503 runner-minutes (12 legs, 12-23). Each extra leg costs its setup, about 5 min. The
manual dispatches of the same workflow (five on 12-23) pay the same per run.

A longer step (55 min, with the job's 60 raised to match) leaves the 12-leg worst case (~47 min) about 8 minutes of headroom at no runner cost, but
the nightly finishes later, nothing gets faster, and it is the option the owner turned down on 2026-12-04.

## 2026-12-30: twenty legs

The owner picked twenty ("split to 20 parts"). The suite grew far faster than the 7 test-minutes a night the model
above assumes: 5,473 to 6,119 tests and 832 to 932 test-minutes in the five scheduled nights from 12-26 to 12-30.
Scheduled run 52747721885 had no failing test, but leg 1 drew a slow runner and was cut at the 45-minute step with 341
tests passed. Tests that ran on all five nights took the same total time, so the growth is new tests.

**The weights were too low for files that grow.** The bless took the median of each file's own totals, so a file that
gained tests every night weighed what it did on the middle night: `filo-live` in WebKit at tablet size weighed 624 s and
ran 1,300. The bless now takes each test's median over the runs and adds up the tests of the newest one.

The weights are re-blessed that way from the scheduled runs of 12-28, 12-29 and 12-30 and the branch run below. `planLegs`
over the committed weights gives 30.8 minutes of tests a leg with N = 16 and 24.7 with N = 20.

| Legs | Tests per leg | Step, usual runner | Step, slow runner (1.4×) | Extra runner time a run |
|---|---:|---:|---:|---:|
| 16 | 30.8 min | 33.8 min | 47.6 min | none |
| **20** | **24.7 min** | **27.7 min** | **38.9 min** | **~+24 min** |

The step also builds the site: 3.0 minutes on a usual runner and 4.4 on a slow one (step time less test time, run
52747721885). The slowest leg of the five nights ran 1.40× its tests' usual time (run 51939742871, leg 5).

**On the branch** (dispatch run 52819455837, the whole suite, dealt with the older weights): of 6,210 tests 6,020 ran and
190 were skipped, and the 20 steps took 21.8 to 36.1 minutes. The longest, leg 4, held the under-weighed `filo-live`. One
test failed there, in `filo-live` itself, a test that landed the same day (#4769).

At the pace of those five nights (about 25 test-minutes a night) a slow leg gains about 0.9 minutes a night and reaches
the 45-minute step in about 7 nights. The estimate leaves out a runner slower than 1.4× (1.46× has been seen) and heavy specs
slowing each other in one leg, so it can be sooner. `test/unit/tools/e2e-shard-plan.test.js` fails at 90% of the step
(40.5 min), about 2 nights of growth away, but it reads the committed weights: between re-blesses nothing reads the growth.

## Earlier calls

- 2026-12-04, #3798: the owner picked "A (12 legs)" over a 60-minute step, for this cause.
- 2026-11-12, `engineering/development/ci.md`: "When a job nears its cap, cut its time; do not raise the cap."
- 2026-12-21, #4454's ❓ card, event 54d88b5b: "A", no time limit or leg change at that time (re-deal the weights
  only). More legs reverses that call.
- 2026-12-21 (15A, #4460): the nightly keeps a trace only for failed tests and no video. Already in effect on both
  nights above.
