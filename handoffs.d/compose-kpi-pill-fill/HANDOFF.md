---
title: 〰️ Compose pill fill
owner: James Tiberius Kirk · session_015KSkL4MrSr3QXbUP8ttrBQ
branch: claude/compose-kpi-pill-fill
pr: 4383
role: worker
desk: none
tags:
  - compose
  - kpi
  - pills
line: kpi-pill-fill
state: handed off
reason: usage
checkpoint: 90% (kirk)
updated: 2026-12-19T14:25:38Z
budget: 7 agent runs (Opus)
goal: kpi pills in Compose wear the slide's colors
waits_on: none
unblocks: none
---

## Where it stands
- PR #4383, head `b613533`. Compose reads kpi pill colors off the live preview, keyed by slide shape. A gray chip shows until a slide is seen.
- A read counts only when the preview drew after Compose's last real edit (`editSeq`/`frameSeq`). Silent passes don't count; a rebuild (Source or another tab) does.
- Local runs on `b613533` under load: kpi tests and the hidden-preview test 104/104 (desktop, webkit-phone, mobile). The hidden-preview e2e runs on mobile only (iOS Enter harness limit, noted in the spec).
- CI: `ci:run` must be added for `b613533` (the last label landed on the checkpoint head).

## Open questions
None. The owner funded one review round past the cap (event f3172c16); that round is the claim-5 review, and its finding is now fixed.

## Next steps, in order
1. **P1 · finish #4383's card**
   - why: the owner's merge decision needs a current card
   - where: PR #4383; card YAML at the session scratchpad, card.yml
   - done when: card reposted on the head; card ready sent
   - evidence: the hidden-preview phone e2e, red without the counter
   - verify: `npm run card -- --check`
   - steps: ci:run + CI green; claim-5 checker regrades; PR body (claim 5 basis: edit counter; iPhone shot from an earlier build; resync door has no e2e)

## Gotchas met
- A push does not run CI here: add the `ci:run` label for each head.
- A followups.d file name must start with its PR number; the build's ownership guard refuses `0-…`.
- Compose's own silent passes (kernels load) are document changes: any edit counter must skip `isSilentPass`.
- The quality gate counts function complexity; keep new logic out of `dispatchTransaction` and `syncPillSheet`.
- A rebuild bypasses dispatchTransaction: anything counting edits must count it too.
- On an iPhone user agent, a Playwright Enter in Compose is unreliable under load; drive phone edits on the mobile project.
- The owner's iPhone screenshot sits in a private artifact (https://claude.ai/artifact/773LQBvbZoASfijV7aDxV3); never copy it onto the public PR.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Treat "looks good" as a merge; only `merge #4383` or a pick in the merge question merges.
