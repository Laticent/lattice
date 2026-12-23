---
status: shipped
summary: >
  studio-smoke hit its 20-minute cap on a slow runner. 15 green runs and a local sweep show the tests are 73%
  of the job and one 4-core runner is saturated at 2 workers; a 2-way shard would bring a normal run to ~9.3 min
  and a slow one to ~12.1 min, for +3.8 runner-minutes a run.
---

# studio-smoke under 14 minutes, cap held at 20 (2026-12-23)

**Status:** the owner picked two runners (2026-12-23, command center event 23a6b14c: "Split across two machines (Recommended)"); built in #4497.
**Owner's call (2026-12-23, via command center):** "so we fix the issue": keep the 20-minute cap and make the job faster.

## Why

On 2026-12-23 `studio-smoke` hit its 20-minute cap on #4494 (run 51276648515, job 158394549821) with 207 of 219
tests passed and none failed. The cause was a slow runner, not a test.

## Measured: 15 green runs on 2026-12-23 (05:01 to 08:55 UTC)

The runs fall into two groups. 12 ran 12.6 to 14.8 min; 3 ran 17.3 to 18.0 min. The build and the tests slow down
by the same ~30% in the slow group, so the runner sets the pace. The failed run was slower again.

| Step | Median s | Min s | Max s |
|---|---:|---:|---:|
| checkout + setup-node | 21 | 9 | 32 |
| root `npm ci` (builds root `dist/` through `prepare`) | 66 | 53 | 91 |
| docs `npm ci` | 11 | 8 | 16 |
| Playwright browser (cache restore + install) | 5 | 2 | 8 |
| `build:e2e` | 124 | 109 | 154 |
| **@smoke tests (219, 2 workers)** | **623** | 560 | 803 |
| **Job total** | **856 (14.3 min)** | 754 | 1082 |

Tests are 73% of the job. Setup before the first test is ~3.8 min.

The slowest specs, in test-seconds per run (3 runs): `library-image-metadata` 133 (20 tests), `typed-text-invariant`
100 (9), `library-images-export` 83 (9), `collage-lightbox` 71 (13), `export-fonts-policy` 69 (5). No one spec
dominates. The total is 1,311 test-seconds over 2 workers.

## Measured: the suite on one 4-core box (this sandbox: 4 cores, 15 GB, like a GitHub runner for a public repo)

| Run | Wall | Sum of test times | Result |
|---|---:|---:|---|
| 2 workers | 11.5 min | 1,234 s | 219 passed |
| 3 workers | 10.0 min | 1,638 s | 219 passed |
| 4 workers | 9.6 min | 2,084 s | 219 passed |
| `--shard=1/2`, 2 workers | 6.0 min | | 110 passed |
| `--shard=2/2`, 2 workers | 5.7 min | | 109 passed |

More workers barely help: each test takes longer as workers rise, so one 4-core box is already saturated at 2. A
second box halves the test time. Playwright's own `--shard` (it splits by test count, after the `@smoke` filter)
splits this subset evenly (622 vs 589 test-seconds). The nightly's `E2E_SHARD` does not fit: its weights come from the
full suite, so it deals 81 and 138 tests (510 vs 700 s).

## Options

| Option | Normal run | Slow runner (×1.3) | Extra runner time per run | Notes |
|---|---:|---:|---:|---|
| **2 shards** (matrix, `--shard=K/2`) | ~9.3 min | ~12.1 min | +3.8 min (+27%) | Recommended. One more job per PR run |
| 3 shards (extrapolated, not run: 233 s setup + 623 s / 3 = 441 s) | ~7.3 min | ~9.6 min | +7.6 min (+53%) | Twice the cost of 2 shards for 2.0 min more |
| 3 workers on one box | ~12.9 min | ~16.8 min | none | Misses the target on a slow runner; CI load would rise from 2 to 3 workers, so testing.md's 4-worker margin over CI load falls from 2× to 1.33× |
| Shared docs build (one build job, artifact to the test jobs) | slower | slower | saves ~2 min only with shards | Adds a serial job and one more runner wait (p50 4.5 min, `2026-11-21-ci-load-plan.md`) |
| Cache `build:e2e` keyed on its inputs | no change | no change | none | Almost never hits: the job runs only when `docs/**`, `lib/**`, `palettes/**` change, which are the build's inputs |

Not offered: dropping or retagging any `@smoke` test. `typed-text-invariant` also runs, blocking, in
`studio-journeys` in the merge queue, but moving it off the PR side would weaken the PR signal.

Projections scale the local shard times by CI/local (623 s / 691 s) and add the measured 3.8 min of setup.
