---
status: in-progress
summary: >
  The Studio nightly's legs hit the 45-minute step on slow runners, not because tests got slow: on 2026-12-23 the
  suite measured 815 test-minutes against 850 planned, but legs on slow runners ran 67 to 82 test-minutes and legs on
  fast runners 53 to 59. Sixteen legs would put the worst slow-runner leg near 36 min, for about 20 more
  runner-minutes a night.
---

# Studio nightly: legs at the 45-minute step on slow runners (2026-12-23)

**Status:** the owner picked 16 legs (2026-12-23, command center event 274fa175: "16 groups (Recommended)"); built in #4502 with the weights re-blessed from the scheduled runs of 12-20 to 12-23 (16 legs planned at 26.3 min each, max/mean 1.00).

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

**The tests did not get slower in total.** On 12-23 the 12 legs measured 815 test-minutes (sum of each test's
reported time). The weights the legs were dealt with (`docs/e2e/shard-weights.json`, re-blessed by #4454 on 12-21)
planned 850 for the same pairs, about 72.8 per leg. Only 8 test-minutes came from pairs with no weight yet.

**Runner speed decides which legs run long.** The time from a leg's start to "Running N tests" (checkout, `npm ci`,
build) sorts the runners into two groups, and the leg's test time follows:

| Night | Fast runners (setup 239–290 s) | Slow runners (setup 291–342 s) |
|---|---|---|
| 12-23 | 4 legs: 52.9–59.4 test-min | 8 legs: 66.7–81.6 test-min (legs 7, 11 cut at 81.6, 81.4) |
| 12-22 | 10 legs: 48.2–57.2 test-min | 2 legs: 68.4, 79.2 test-min (43 and 41 min) |

Same deal, same tests, two nights: the slow group runs about 1.3× the fast one, the ratio studio-smoke measured on
the same day (`2026-12-23-studio-smoke-time.md`). A re-bless cannot fix this; it balances planned seconds, and the
runner a leg draws is chance. #3798 found the same on 2026-12-04 (0.73× to 1.46× between runners) and went from 8
to 12 legs.

**What grew:** `studio-deleted` gained about 600 test-seconds over four projects (new tests in #4442, #4457, #4487,
#4494), `studio-chat-storage` about 250, `stage-window` about 100. That is ordinary growth a re-bless absorbs.
#4454 measured the suite growing about 7 test-minutes a night over December.

## The model

A leg's step ≈ setup (about 5.5 min on a slow runner) + its test-minutes ÷ 2 workers. On 12-23 leg 7:
5.5 + 81.6 ÷ 2 = 46.3 > 45. The worst slow-runner leg scales with the leg count as 81.6 × 12 ÷ N test-minutes.

| Legs | Worst slow-runner leg | Nights until it reaches 42 min (+7 test-min a night) | Extra runner time a run |
|---|---:|---:|---:|
| 12 (today) | ~46 min | already over | none |
| 14 | ~40 min | ~5 | ~+10 min |
| **16** | **~36 min** | **~22** | **~+20 min (+4%)** |
| 18 | ~33 min | ~40 | ~+30 min (+6%) |

A run today costs about 503 runner-minutes (12 legs, 12-23). Each extra leg costs its setup, about 5 min. The
manual dispatches of the same workflow (five on 12-23) pay the same per run.

A longer step (55 min, with the job's 60 raised to match) buys about the same time as 14 legs at no runner cost, but
the nightly finishes later, nothing gets faster, and it is the option the owner turned down on 2026-12-04.

## Earlier calls

- 2026-12-04, #3798: the owner picked "A (12 legs)" over a 60-minute step, for this cause.
- 2026-11-12, `engineering/development/ci.md`: "When a job nears its cap, cut its time; do not raise the cap."
- 2026-12-21, #4454's ❓ card, event 54d88b5b: "A", no time limit or leg change at that time (re-deal the weights
  only). More legs reverses that call.
- 2026-12-21 (15A, #4460): the nightly keeps a trace only for failed tests and no video. Already in effect on both
  nights above.
