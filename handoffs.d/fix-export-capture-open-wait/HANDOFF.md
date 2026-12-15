---
title: "🔧 iPhone PDF export: Nothing to export yet"
owner: John Luke Picard · session_01DPMMjECvboc4SHENqiUsdw
branch: fix/export-capture-open-wait
pr: none yet
role: worker
desk: none
tags: []
line: fix-export-capture-open-wait
state: working
updated: 2026-12-15T05:49:03Z
budget: 0 agent runs (Opus)
goal: A Studio export waits for its capture frame to load instead of exporting an empty frame after 10 s
waits_on: none
unblocks: none
---

## Where it stands
Root cause: createCaptureFrame raced the capture document's open against a 10 s timer that RESOLVED, so a slow capture shell (iPhone, slow link) left a blank frame and sectionsOf threw 'Nothing to export yet'. Fix in deck-export.js (wait up to 60 s while nothing is written; fail truthfully). Spec: docs/e2e/studio-export-slow-capture.spec.ts holds the shell 13 s.

## Open questions
None.

## Next steps, in order
1. **P1 · Red on main, green on branch (desktop + webkit-phone), PR, CI, card**
   - why: the owner's iPhone export fails
   - where: docs/src/components/studio/export/deck-export.js, docs/e2e/studio-export-slow-capture.spec.ts
   - done when: spec red on main, green x3 on branch; iPhone probe rerun green
   - evidence: run logs in the PR body
   - verify: npx playwright test e2e/studio-export-slow-capture.spec.ts --project=webkit-phone

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
