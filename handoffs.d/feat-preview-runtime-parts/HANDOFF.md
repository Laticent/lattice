---
title: ⚡ Perf 11 · smaller preview engine and editor
owner: John Luke Picard · session_01DPMMjEaCGoaWNo1TVmJacJ
branch: feat/preview-runtime-parts
pr: 4624
role: worker
desk: none
tags: []
line: perf-startup-bytes
state: working
updated: 2026-12-27T20:23:07Z
budget: 1 agent runs (Opus)
goal: the preview's startup script carries only what every slide needs, and the rest loads on first need
waits_on: none
unblocks: none
---

## Where it stands
Built, reviewed three times by one checker, tested in Chromium, draft PR open. The startup runtime is 351 → 213 KB
compressed; the first slide on an emulated phone overlaps `main`. Record: `engineering/decisions/2026-12-27-preview-runtime-parts.md`.

## Open questions
None.

## Next steps, in order
1. **P1 · Green CI on the draft PR**
   - why: WebKit and the full suites run only there
   - where: PR 4624
   - done when: every check passes
   - evidence: the PR's checks
   - verify: `gh api repos/laticent/feybon/commits/<head>/check-runs`

## Gotchas met
- Never name a part after a plugin: Mermaid's pass takes a script tag with its name in it for the host's own library.
- Do not edit sources while a docs build runs: it reads them throughout.

## Do not
- Merge or mark ready before 1.0.0 is out and the owner says so.
- Push to a branch another session holds (HARD RULE #31).
