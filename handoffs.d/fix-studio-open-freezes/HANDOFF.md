---
title: ⚡ Perf 10 · opening anything never freezes
owner: session G · session_015KSkL4oKP9HUok19HQNyw5
branch: fix/studio-open-freezes
pr: 4605
role: worker
desk: none
tags:
  - pr:4605
line: studio-opens
state: working
checkpoint: 60% (session G)
updated: 2026-12-30T16:20:00Z
budget: 1 agent run (one checker, reused)
goal: No Studio open blocks the page over 100 ms (4x CPU)
waits_on: "none; #4612 and #4597 would shorten first opens further"
unblocks: none
---

## Where it stands
The owner's 1.0.0 plan puts this before the release. `main` is merged in (`f2876e2cb`) and the first timings are done.
Present's first open was slower than `main` on a deck of charts and photos; `29f2d065b` fixes it (587 to 326 ms on
desktop, 578 to 362 on an emulated phone, 7 rounds). The PR body still shows the old numbers. Full CI has not run: the
PR is a draft.

## Open questions
None.

## Next steps, in order
1. **P1 · Time opening Compose, `main` against the branch**
   - why: the script in a comment on #4682 judges this PR on the same opens
   - where: comment 8200120859 on #4682
   - done when: 8 runs in Chromium and in WebKit
   - evidence: a table in the PR body
   - verify: run it with nothing else on the machine
2. **P1 · Browser suites and pixels against `main`**
   - why: the last run predates the merge of `main`
   - where: the specs under Tests in the PR body
   - done when: green, or the same on `main`
   - evidence: the counts in the PR body
   - verify: `npm run e2e -- --trace off`
3. **P1 · New PR text, full CI, the checker's grade, the card**
   - why: the body shows old numbers, and the first grade was MEDIUM
   - where: PR #4605
   - done when: every worse case is listed, CI is green, the card is posted
   - evidence: the card
   - verify: `npm run queue:precheck`
4. **P2 · iPhone Simulator run**
   - why: the keyboard is only simulated here
   - where: Share, Feedback and Chat
   - done when: each stands on the keyboard
   - evidence: the run's link on the card
   - verify: the command center runs it

## Gotchas met
- #4612 and #4597 meet this work: whichever lands second merges `main` in. #4612 rewrites the `css` line in `lib/engine/index.js` that `lateSheet` guards.
- Use 10 rounds where a gain is small or the ranges overlap; 3 gave a false 23% loss on the map once.
- Time the phone keyboard upright and sideways, up and closed again.
- A headless browser can get the `lite` device tier: the bench now asks for one and prints it.
- Never time while a build, a push hook or a test runs on the same machine.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Edit `lib/core/slide-camera.mjs` (Perf 8) or the sheet code in `lib/engine` (Perf 1).
- Merge or mark ready before 1.0.0 is out and the owner says so.
