---
title: 🚢 release notes 1.0 facts + Studio harness
owner: John Luke Picard · session_01DPMMjG7KYmc8NtrRNysgMt
branch: docs/release-notes-1-0-facts
pr: 4566
role: worker
desk: none
tags: []
line: docs-release-notes-1-0-facts
state: working
updated: 2026-12-26T19:42:28Z
budget: 2 agent runs (Opus), prose-checker and checker
goal: fix the 1.0.0 release-doc counts and carry the macOS and Windows Studio harness evidence
waits_on: command center dispatch of platform-suites.yml harness=4566 (macos-26, then windows-2025)
unblocks: none
---

## Where it stands
Two commits pushed: the counts (notes, RELEASE.md, .changeset/README.md) and the tooling sweep. Draft PR #4566 open with the proof plan. Gates green locally.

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
