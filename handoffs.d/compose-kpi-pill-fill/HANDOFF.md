---
title: 〰️ Compose pill fill
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjJBSRAnpoNKM6ufUiq
branch: claude/compose-kpi-pill-fill
pr: 4383
role: worker
desk: none
tags:
  - compose
  - kpi
  - pills
line: kpi-pill-fill
state: working
checkpoint: 90% (kirk)
updated: 2026-12-20T15:32:40Z
budget: 7 agent runs (Opus)
goal: kpi pills in Compose wear the slide's colors
waits_on: none
unblocks: none
---

## Where it stands
- PR #4383, head after `88db5a2` plus a test-only refactor (shared split-deck helpers; quality gate clean). Taken over 2026-12-20 (owner's word relayed by the command center, event 878ac8e1).
- A fresh checker reviewed the final code: the edit counter alone let a stale frame through (a render in flight at an edit, a Compose mount after a Source edit, a frame on the other slide) and a remembered paint covered an author's own pill color. Fixed in 88db5a2: a read also needs each pill's rows to say the same text and the section to carry the slide's classes; `data-c` pills never take a context color; the frame-load timer is cleared on unmount.
- New e2e (Source edit while the preview is hidden, then Compose): red without the check (2/2), green after. kpi + hidden + Source e2e 84/84 under load (desktop, webkit-phone, mobile, --workers=4 --repeat-each=6); compose-fidelity + compose-pill-editor 41/41; units 3676/3676; tsc and lint clean.
- Renders looked at: desktop 1440 and WebKit 390, light and dark: Compose pills match the slide.

## Open questions
None. The owner funded one review round past the cap (event f3172c16); that round is the claim-5 review, and its finding is now fixed.

## Next steps, in order
1. **P1 · finish #4383's card**
   - why: the owner's merge decision needs a current card
   - where: PR #4383; card YAML at the session scratchpad, card.yml
   - done when: card reposted on the head; card ready sent
   - evidence: the hidden-preview phone e2e, red without the counter
   - verify: `npm run card -- --check`
   - steps: ci:run + CI green on 88db5a2; same checker grades; PR body updated (claim 5 basis: row text + class check, Source-door e2e)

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
