---
title: 🗄️ Storage B1 · boot cache per tab
owner: James Tiberius Kirk · session_015KSkL4wTGws3aJo7cv4Cuq
branch: claude/boot-cache-per-deck
pr: 4381
role: worker
desk: none
tags:
  - area:studio
  - desk:storage
  - line:storage-vault
  - plan:issue-3581
line: storage-vault
state: working
checkpoint: 75% (kirk)
updated: 2026-12-19T05:40:46Z
budget: "1 agent run (Opus): 1 checker, which also grades the card; the 1 grader is the same agent's warm turn"
goal: a reload of a tab whose deck is not the last used paints its own text and ratio at once and replays an unsaved edit
waits_on: none
unblocks: none
---

## Where it stands
- Commit 923ca8c holds the fix:
  - per-tab slot `lattice-studio-tab-boot-src` in studio-store.ts (`writeBootCache`, `heardActive`, `tabLeftLastUsed`, `TAB_SLOT_EAGER_MAX`);
  - deck-shelf-io.ts `hydrate` reads the tab slot first, and so does studio.astro's pre-paint;
  - unit tests in boot-cache-per-tab.test.ts (15) and the e2e in docs/e2e/boot-cache-per-tab.spec.ts (2 arms);
  - the decision doc section "Each tab's own boot text" and a changeset; the follow-up file is deleted.
- Unit: 15/15 pass. Each new rule has a mutation that turns its own test red.
- e2e arm 1, on an earlier build of the branch: red on main on all 3 engines; green 10x alone and 5x under 4 workers per engine.
- The checker ran 2 rounds with no must-fix; every finding is taken.
- A background run (scratchpad run-all.sh) is redoing the #34 bar on the final code.

## Open questions
None.

## Next steps, in order
1. **P1 · finish the evidence on the final code**
   - why: arm 2 changed (a big deck over 64 KB) and the design changed after the first #34 run
   - where: docs/e2e/boot-cache-per-tab.spec.ts; run on the build:e2e build
   - done when: both arms 10x alone and 5x under `--workers=4`, on desktop, webkit-tablet and gecko, retries 0; arm 2 red on main; open-deck-per-tab, deck-vault and both smokes green
   - evidence: the run logs in the PR body
   - verify: `E2E_PREBUILT=1 npx playwright test e2e/boot-cache-per-tab.spec.ts --project=<p> --retries=0`
2. **P1 · route bytes, look, captures, card**
   - why: the brief's evidence list
   - where: `cd docs && npm run build` (check-route-budget); `npm run look -- /studio/`; the first-paint captures are in the scratchpad
   - done when: bytes declared in the PR body; captures sent; `npm run card` posted; "card ready #4381 <sha>" sent to @parent
   - evidence: the card on #4381
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- **Main's red run, now that the work is committed.** `git stash -- src` stashes nothing once the work is committed, so the stash trick builds the fix, not main. Build main from a worktree of origin/main with the new spec copied in.
- **A cut-off save in a unit test.** Hang `vault.write` until the save reaches it (the `cutOff` helper), then restore it. Restore it any earlier and the save lands, and the test passes for nothing.
- **A sessionStorage write is slow at size.** On Chromium it costs 6 to 12 ms at 400 KB, against 0.5 ms for localStorage. A probe must write a fresh value each time, because Chromium skips a write of the same value.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge or arm auto-merge; talk only to @parent (session_015KSkL6hnZ7mxGrfVp9WgXg).
