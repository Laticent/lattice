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
line: export-freeze
state: working
updated: 2026-12-27T17:44:16Z
budget: 0 agent runs (Opus)
goal: a Studio export opens without a long freeze, same bytes
waits_on: the 1.0.0 release, for merging only
unblocks: none
---

## Where it stands
The writer has no timer now. Bytes match `main`; the opening freeze is 2.9 s to 1.6 s. 102 export specs pass on it, on four browser setups.

## Open questions
None.

## Next steps, in order
1. **P1 · Open the photo-shrink PR**
   - why: it is the longest freeze of an export
   - where: branch `perf/photo-shrink-steps`
   - done when: a draft PR is up with byte and freeze proof
   - evidence: the PR body
   - verify: the camera and resize unit tests
2. **P2 · After 1.0.0 ships, rebase and rerun the proof**
   - why: the PR must not ride in 1.0.0
   - where: this branch
   - done when: bytes and timings are repeated
   - evidence: the PR's tables, updated
   - verify: the PR body

## Gotchas met
- `docs/scripts/csp.mjs` reads a quoted script tag in a chunk as an inline-script writer and drops the Studio's policy without failing the build. After a build, check `docs/dist/studio/index.html` still has its Content-Security-Policy tag: without it the export takes the `srcdoc` path and proves nothing.
- PDF bytes carry the date: fix the page clock before comparing them.
- `docs/scripts/serve-h2.mjs` caches files in memory: restart it after a rebuild.

## Do not
- Merge, or mark the PR ready, before 1.0.0 ships and the owner says so.
- Batch the runtime's measure loop: built, measured and dropped (2026-10-29-studio-activity-audit.md §8).
- Push to a branch another session holds (HARD RULE #31).
