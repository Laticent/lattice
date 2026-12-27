---
title: ⚡ Perf 5 · split the export's longest freeze
owner: John Luke Picard · session_01DPMMjH3E2XiYH4yUVHXyXo
branch: perf/photo-shrink-steps
pr: 4611
role: worker
desk: none
tags:
  - area:export
  - line:perf-export-freeze
line: photo-shrink
state: working
updated: 2026-12-27T19:03:54Z
budget: 0 agent runs (Opus)
goal: exporting a slide with a large photo no longer freezes the page
waits_on: the 1.0.0 release, for merging only
unblocks: none
---

## Where it stands
PR 4611 (draft) is built and proved: same bytes, longest task 7 to 13 s down to 2.6 s. It waits for 1.0.0.

## Open questions
Peak memory reads about 5% higher before cleanup, with overlapping ranges. Sent to the desk.

## Next steps, in order
1. **P1 · After 1.0.0 ships, rebase and rerun the proof**
   - why: the PR must not ride in 1.0.0
   - where: this branch
   - done when: bytes and timings are repeated
   - evidence: the PR's tables, updated
   - verify: the PR body

## Gotchas met
- Make canvases for pixel work in the page, never in a slide's iframe: arrays from five iframes make the loop 4 times slower.
- `docs/scripts/csp.mjs` reads a quoted script tag in a chunk as an inline-script writer and drops the Studio's policy without failing the build. After a build, check `docs/dist/studio/index.html` still has its Content-Security-Policy tag: without it the export takes the `srcdoc` path and proves nothing.
- PDF bytes carry the date: fix the page clock before comparing them.
- `docs/scripts/serve-h2.mjs` caches files in memory: restart it after a rebuild.

## Do not
- Merge, or mark the PR ready, before 1.0.0 ships and the owner says so.
- Batch the runtime's measure loop: built, measured and dropped (2026-10-29-studio-activity-audit.md §8).
- Push to a branch another session holds (HARD RULE #31).
