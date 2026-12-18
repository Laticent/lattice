---
title: "Red: perf-nightly engine bench past 45 min (Bench — head 28 min vs 8)"
owner: James Tiberius Kirk · session_015KSkL7nSNqs8UE2KSVQ95A
branch: fix/bench-export-load-wait
pr: none yet
role: worker
desk: none
tags:
  - area:ci
  - flaky-test
line: fix-bench-export-load-wait
state: working
checkpoint: 50% (kirk)
updated: 2026-12-18T22:09:18Z
budget: 0 agent runs (Opus)
goal: perf-nightly's engine-perf job finishes well inside 45 min again, with the root cause fixed
waits_on: none (started by the 🧪 flake desk, session_015KSkL7ncoXnq7hbcPCLUFw)
unblocks: null
---

## Where it stands
Root cause found and fixed in fb4cda15, which is pushed. It was the bench harness, not `lib/`, and not only the runner.
The export, print and sweep tiers waited on `setContent(…, networkidle0)`. After `setContent`, Chrome 158 sometimes
never reports network idle for a page that fetches nothing, and each miss cost the full 60 s timeout, swallowed by
a `.catch`. On slow runners every cycle missed. Fix: `loadInlinePage` waits for `load`, then fonts, then the graph
flush, as `lattice.js`'s export does, and warns on a failed wait.

Evidence so far:
- The slow head 2bef4ba has the same engine code as 3c7598d, whose head arm ran in 8 min; eb86810 and 1a0f24f are
  in neither arm.
- perf-nightly history is bimodal: slow runs on Nov 29 and Dec 4, 5, 8 and 9, three of them timeouts on `main`.
- Slow artifacts: calibration only 1.6× slower, but each export cycle is +60 s (charts 73 s vs 9 s).
- Reproduced here: 1 cycle in 6 stalls on an idle machine; 8 of 8 on one busy core; `load` takes 1.0–1.5 s.
- 145/145 slides are pixel-identical to `networkidle0`, except the author-mode fit tabs (`.overflow-tab`,
  `.fixme-tab`), which the 800 ms backstop sweep stamps later.

Running: local before/after of `--json --export --inline-runs 5` (scratchpad `bench/`); CI dispatch 50396762931.

## Open questions
None.

## Next steps, in order
1. **P1 · Record before/after, bless, open the PR**
   - why: #19 wants the numbers, a blessed baseline and the path covered
   - where: `test/benchmark/baseline.json`; PR from the template
   - done when: the PR is open with `## Performance` before/after (local, plus CI run 50396762931 vs 50318146841)
   - evidence: the bench JSONs, the run's step times
   - verify: engine-perf's "Bench — head" step runs well under 15 min on the dispatch
2. **P2 · Drive CI green, post the 🚦 card, tell the Chat Input session and the Flake Desk**

## Gotchas met
- `test/helpers/page-settle.js`'s ledger cannot attach to a `setContent` page (it uses `evaluateOnNewDocument`).
- Pre-commit `affected-tests` on `test/benchmark/engine-bench.mjs` runs ~690 s; don't commit mid-bench.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Raise the engine-perf timeout or change the CI job: that is the owner's call, through the Flake Desk.
