---
title: "Red: perf-nightly engine bench past 45 min (Bench — head 28 min vs 8)"
owner: James Tiberius Kirk · session_015KSkL7nSNqs8UE2KSVQ95A
branch: fix/bench-export-load-wait
pr: 4351
role: worker
desk: none
tags:
  - area:ci
  - flaky-test
line: bench-load-wait
state: working
checkpoint: 50% (kirk)
updated: 2026-12-19T00:45:01Z
budget: 0 agent runs (Opus)
goal: engine-perf done well inside 45 min, cause fixed
waits_on: none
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

Done since: dispatch 50396762931 green (engine-perf 28 min; head 9:41, base 10:52, all rows ok). On one busy core,
the bench's own export page waits 61.9 s under the old wait and 1.9–2.2 s under the new one. Baseline blessed
(29ecc65b), and the requirements page is regenerated from it. Lente's 100-slide cold row is over budget on main too
(followups.d/4351-p1). CI lint went red on a duplication clone; fixed by reusing lib/core/font-settle.js (2826174b).
The independent review found no blocker; its two should-fixes (per-draw try, a guard for media the bench skips)
are in 5e813bfa. Its media guard first searched the HTML string and threw on CI (dispatch 50417116565); it now
reads the laid-out DOM. Verified: the nightly command runs clean locally, and a lazy-image arm throws.

## Open questions
None.

## Next steps, in order
1. **P1 · Get the card graded and post it on #4351**
   - why: the work is done; the owner merges through the command center
   - where: PR #4351; `npm run queue:precheck`, raise loop, `npm run card`
   - done when: the card is on the PR's current head
   - evidence: green CI on the head
   - verify: `npm run queue:precheck` exits 0
2. **P2 · Tell the Flake Desk, the command center and the Chat Input session (#4313)**

## Gotchas met
- `test/helpers/page-settle.js`'s ledger cannot attach to a `setContent` page (it uses `evaluateOnNewDocument`).
- Pre-commit `affected-tests` on bench files runs ~700–950 s; don't commit mid-bench.
- A bless changes `baseline.json`, which `docs/src/content/docs/reference/requirements.md` cites: run `npm run build`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Raise the engine-perf timeout or change the CI job: that is the owner's call, through the Flake Desk.
