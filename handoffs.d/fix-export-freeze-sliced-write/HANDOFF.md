---
title: ⚡ Perf 5 · split the export's longest freeze
owner: John Luke Picard · session_01DPMMjH3E2XiYH4yUVHXyXo
branch: fix/export-freeze-sliced-write
pr: 4594
role: worker
desk: none
tags:
  - area:export
  - line:perf-export-freeze
line: fix-export-freeze-sliced-write
state: working
updated: 2026-12-27T15:23:18Z
budget: 0 agent runs (Opus)
goal: exporting a deck from the Studio no longer freezes the page for seconds, and the exported file is byte-for-byte the same
waits_on: the 1.0.0 release, for merging only
unblocks: none
---

## Where it stands
The capture document is written in slices (`docs/src/lib/capture-shell-open.js`), with unit tests and one new e2e arm. Not proven yet: exported bytes, full-export timings, WebKit and Firefox, a background tab.

## Open questions
None.

## Next steps, in order
1. **P1 · Run the proof plan**
   - why: exported bytes must not change, and the total time must not grow
   - where: the PR's `## Proof plan`, on a built `docs/dist` of `main` and of this branch
   - done when: every row has a result
   - evidence: byte hashes, alternated timings with their spread, e2e runs on three engines
   - verify: `cd docs && npm run test:e2e -- studio-export-slow-capture.spec.ts`
2. **P2 · Options for the second freeze**
   - why: one 2 to 3 s task when the PDF writer reads the first slide is now the longest
   - where: `lib/core/slide-camera.mjs`, `lib/core/pdf-compose/`
   - done when: the command center has options with numbers
   - evidence: a CPU profile of that task
   - verify: read the PR's Performance section

## Gotchas met
- `docs/scripts/csp.mjs` reads a quoted script tag in a chunk as an inline-script writer and drops the Studio's policy without failing the build. After a build, check `docs/dist/studio/index.html` still has its Content-Security-Policy tag: without it the export takes the `srcdoc` path and proves nothing.
- PDF bytes carry the date: fix the page clock before comparing them.
- `docs/scripts/serve-h2.mjs` caches files in memory: restart it after a rebuild.

## Do not
- Merge, or mark the PR ready, before 1.0.0 ships and the owner says so.
- Batch the runtime's measure loop: built, measured and dropped (2026-10-29-studio-activity-audit.md §8).
- Push to a branch another session holds (HARD RULE #31).
