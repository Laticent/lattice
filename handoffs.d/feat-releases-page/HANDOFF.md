---
title: feybon.com release-notes pages (release desk)
owner: John Luke Picard · session_01DPMMjF81huHXGNBxDCamoS
branch: feat/releases-page
pr: 4600
role: worker
desk: none
tags: []
line: feat-releases-page
state: working
updated: 2026-12-27T16:42:40Z
budget: 2 agent runs (Opus), the checker
goal: a feybon.com page per release-notes file
waits_on: none
unblocks: none
---

## Where it stands
One commit on #4600: the route, the rehype image swap, the footers, the gates (lastmod, check-discovery, route ledger, overflow, axe ROUTES), the docs-site.md section, the changeset; the followup is deleted. Docs build green. Proof plan reviewed by the checker; its code review is addressed (0444bd8); CI lint red on complexity fixed (contentSources). axe clean on the page and two Learn pages. Claim 15 of #4581 confirmed and sent (`ok 15 #4581`).

## Open questions
None.

## Next steps, in order
1. **P1 · verify and card #4600**
   - why: the owner asked for the page; the card is the merge ask
   - where: docs/src/pages/releases
   - done when: CI green, axe clean, card graded
   - evidence: look shots, axe, overflow
   - verify: `npm run queue:precheck` exits 0, then `npm run card`

## Gotchas met
- The ownership guard refuses a regex HTML attribute reader and a private CRLF fold: the swap is a rehype step and the fold is lib/core normalizeSourceText.
- release-notes.mjs resolves the notes folder from cwd = docs/, like CatalogLayout; run vitest from docs/.

## Do not
- Push to a branch another session holds (HARD RULE #31).
