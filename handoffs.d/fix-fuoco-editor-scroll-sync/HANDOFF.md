---
title: "〰️ Fix: scrolling Source or Compose moves the preview, through the Fuoco hub"
owner: James Tiberius Kirk · session_015KSkL7ALV8Qz4M7rauujH6
branch: fix/fuoco-editor-scroll-sync
pr: 4302
role: worker
desk: none
tags:
  - area:studio
  - claim:editor-scroll-preview-sync
  - desk:jank
  - origin:desk-jank
line: editor-scroll-sync
state: working
updated: 2026-12-18T05:50:26Z
budget: "1 agent run (Opus): checker"
goal: an editor scroll moves the preview, no bounce
waits_on: none
unblocks: none
---

## Where it stands
Three commits pushed, PR #4302 open. e2e studio-scroll-sync: 52 passed on 7 projects, 520/520 at x10 under 4 workers.
Failing arm: 6 of 7 red on the main build. The checker ran before commit, and its 5 correctness findings are fixed.
CI lint (quality:check) went red on two test clones and on Compose's dispatchTransaction complexity (37 → 42); both fixed in 1c47f25, quality:check clean locally, e2e 52/52 again.
Then unit (us-english stem audit: cancelledAt) and docs-build (route budget, studio +2281 B gzip) went red; fixed by the rename and docs/route-budget.d/4302-reader-scroll-sync.md. A push to a ready PR needs the ci:run label.
Frames: artifacts/measurements/before-strip-1440.png and after-strip-1440.png (Chromium 1440x900).

## Open questions
None.

## Next steps, in order
1. **P1 · Drive CI green on #4302**
   - why: the merge gate
   - where: PR #4302 checks
   - done when: all required checks green
   - evidence: the checks list
   - verify: gh api repos/Laticent/lattice/commits/<head>/check-runs
2. **P2 · Raise loop and 🚦 card**
   - why: CLAUDE.md, merge ask
   - where: workflow/pre-merge-card.md
   - done when: 🚦 card on #4302 and `card ready` sent
   - evidence: the card comment
   - verify: npm run queue:precheck exits 0

## Gotchas met
- Playwright's mobile WebKit has no mouse.wheel and no DevTools touch input; the spec dispatches touch events and scrolls by script there (labelled emulation).
- A one-shot CDP synthesizeScrollGesture did not scroll Source on a fresh tablet-touch page; raw Input.dispatchTouchEvent drags do.
- #4301 and #4300 conflict textually with this branch; whichever lands second merges main in.

## Do not
- Push to a branch another session holds (HARD RULE #31).
