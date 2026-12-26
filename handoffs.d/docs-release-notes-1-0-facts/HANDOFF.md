---
title: 🚢 1.0 facts + Studio harness
owner: John Luke Picard · session_01DPMMjG7KYmc8NtrRNysgMt
branch: docs/release-notes-1-0-facts
pr: 4566
role: worker
desk: none
tags: []
line: release-1-0-facts
state: working
updated: 2026-12-26T19:49:12Z
budget: 2 agent runs (Opus), prose-checker and checker
goal: fix 1.0.0 release-doc counts; Studio evidence
waits_on: harness dispatch (macOS, Windows)
unblocks: none
---

## Where it stands
Two commits pushed: the counts (notes, RELEASE.md, .changeset/README.md) and the tooling sweep. Draft PR #4566 open with the proof plan. Gates green locally. Follow-up filed for the release-publish.yml header count (release desk's ask). Harness runs 51997692479/51997694853 refused: dispatched on main; asked the command center to re-dispatch on the branch.

## Open questions
None.

## Next steps, in order
1. **P1 · Studio harness runs**
   - why: release evidence for the desktop app
   - where: PR #4566 comments
   - done when: both OS screenshots in the PR body
   - evidence: harness-<os> artifacts
   - verify: look at the PNGs
2. **P2 · Pre-merge card**
   - why: the merge ask
   - where: PR #4566
   - done when: card posted, card ready sent
   - evidence: the card
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
