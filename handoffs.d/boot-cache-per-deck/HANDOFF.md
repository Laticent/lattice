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
state: handed off
reason: usage
checkpoint: 90% (kirk)
updated: 2026-12-19T13:49:57Z
budget: 1 checker agent (Opus), which also grades
goal: the raise round the owner approved on 4381, then card ready
waits_on: none
unblocks: none
---

## Where it stands
- Stopped at 95% usage (owner's line, event cddaae80) in the raise round the owner approved ("raise 4381", event 4cd653fd).
- Head fd25293b. The fix: a hidden, frozen or unloaded page writes its own slot, whatever the deck's size; a save while hidden writes it too.
- The new Chromium frozen-tab e2e (small and big deck) is red on the base build and passed 4/4 on the fix. Its #34 bar was stopped before finishing.
- +656 B declared. The old card (HIGH) is on the PR but names 30574054, so it is void.

## Open questions
None.

## Next steps, in order
1. **P1 · the #34 bar on fd25293b**
   - why: the raise round is unproven until it holds
   - where: docs/e2e/boot-cache-per-tab.spec.ts, grep "frozen mid-save"
   - done when: 10x alone, 5x under 4 workers on desktop; whole spec green on 3 engines
   - evidence: run logs in the PR body; CI green on the head
   - verify: npm run build:e2e, then playwright with --retries=0
2. **P1 · close, regrade, card**
   - why: HARD RULE 28; the handoff folder goes first
   - where: .scratch/card-4381.yml (rebuild it if gone); one checker grades
   - done when: card posted; "card ready #4381 sha" sent to the Storage Desk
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
