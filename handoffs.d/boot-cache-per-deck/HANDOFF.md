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
checkpoint: 90% (kirk)
updated: 2026-12-19T13:46:38Z
budget: 1 checker agent (Opus), which also grades
goal: the raise round the owner approved on 4381, then card ready
waits_on: none
unblocks: none
---

## Where it stands
- Raise round (owner: "raise 4381"): a Chromium e2e test freezes tab A mid-save, then restores a discarded tab.
  - It runs for a small deck and a big one; both are red on the base build.
  - The big-deck fix is `onLeave`: a hidden, frozen or unloaded page writes its own slot.
- 4e28e038 fixes the big-deck arm: the shell's leave-time save had cleared the tab's copy, so a save while hidden now writes it too. Both arms pass 4/4. +656 B declared.
- Next: the #34 bar on this build (scratchpad raise3.sh), then the regrade.

## Open questions
None.

## Next steps, in order
1. **P1 · finish the raise round**
   - why: the owner approved it; the card waits on it
   - where: .scratch/waits/raise2-4381.log; CI on the head
   - done when: frozen tests 10x alone, 5x under load; whole spec on 3 engines
   - evidence: the log, then the PR body
   - verify: CI green on the head
2. **P1 · regrade and card**
   - why: HARD RULE 28
   - where: .scratch/card-4381.yml; checker a72ae5c4210e99a9c
   - done when: card posted; "card ready #4381 sha" sent to @parent
   - evidence: the card on 4381
   - verify: npm run queue:precheck exits 0

## Gotchas met
- **A ready PR's push builds nothing.** Add the ci:run label right after every push.
- **A frozen page wakes to unload.** Chromium runs a frozen page's queued storage event when it unloads, so reloading the frozen page tests the wrong path. Restore a fresh page from the copied sessionStorage instead.
- **Headless Chromium never hides a page.** Model a hide by dispatching visibilitychange with visibilityState returning hidden.
- **Route bytes.** CI measures against current main; declare its figure.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge or arm auto-merge; talk only to @parent.
