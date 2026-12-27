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
updated: 2026-12-27T16:29:00Z
budget: 0 agent runs (Opus)
goal: exporting a deck from the Studio no longer freezes the page for seconds, and the exported file is byte-for-byte the same
waits_on: the 1.0.0 release, for merging only
unblocks: none
---

## Where it stands
PR 4594 (draft) is built, with timings and byte results in its body. The existing export specs are still running on four browser setups.

## Open questions
May this session build the two `lib/core` options (shrink pictures in a worker, pause between slides)? Sent to the command center.

## Next steps, in order
1. **P1 · Record the export spec results**
   - why: the last open row of the proof plan
   - where: the PR body, `## Tests`
   - done when: every failure is explained or fixed
   - evidence: the Playwright summary
   - verify: rerun the named spec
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
