---
title: 〰️ Compose kpi pill fill
owner: James Tiberius Kirk · session_015KSkL4MrSr3QXbUP8ttrBQ
branch: claude/compose-kpi-pill-fill
pr: 4383
role: worker
desk: none
tags:
  - compose
  - kpi
  - pills
line: compose-kpi-pill-fill
state: working
checkpoint: 90% (kirk)
updated: 2026-12-19T13:33:26Z
budget: 7 agent runs (Opus)
goal: Compose gives kpi status pills the slide's fill, edge and ink (owner event 9bff335a)
waits_on: none
unblocks: none
---

## Where it stands
- PR #4383, head `005fc44`. Compose reads `--lat-pill-bg/-edge/-ink` off the live preview for the slide it shows, keyed by slide shape (`docs/src/lib/compose/pill-context.ts`, ComposeView context-paint block). A gray `data-cs-pending` chip shows until a kpi slide is seen.
- A read counts only when the preview drew after Compose's last real edit (`editSeq`/`frameSeq`; silent passes don't count). This closes the claim-5 review finding: a hidden phone preview had stored an old row's color after an Enter split two pills.
- Local runs on `005fc44` were in progress at this checkpoint. Phone runs passed 10/10 after the silent-pass fix. CI is not yet built on `005fc44`: add `ci:run`.
- The deployed preview of `005fc44` was checked: pills fill at phone size, light and dark.

## Open questions
None. The owner funded one review round past the cap (event f3172c16); that round is the claim-5 review, and its finding is now fixed.

## Next steps, in order
1. **P1 · finish #4383's card**
   - why: the owner's merge decision needs a current card
   - where: PR #4383; card YAML at the session scratchpad, card.yml
   - done when: local runs green on `005fc44`, `ci:run` added and CI green, the claim-5 checker regrades the fix, the PR body is updated (claim 5 now rests on the edit counter plus a per-frame phone e2e; the iPhone screenshot was taken on an earlier build), the card is reposted, and `card ready #4383 005fc44` is sent
   - evidence: the e2e `an edit a hidden preview has not drawn never takes the old row's color`, which failed without the counter (webkit-phone)
   - verify: `npm run card -- --check`

## Gotchas met
- A push does not run CI here: add the `ci:run` label for each head.
- A followups.d file name must start with its PR number; the build's ownership guard refuses `0-…`.
- Compose's own silent passes (kernels load) are document changes: any edit counter must skip `isSilentPass`.
- The quality gate counts function complexity; keep new logic out of `dispatchTransaction` and `syncPillSheet`.
- The owner's iPhone screenshot sits in a private artifact (https://claude.ai/artifact/773LQBvbZoASfijV7aDxV3); never copy it onto the public PR.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Treat "looks good" as a merge; only `merge #4383` or a pick in the merge question merges.
