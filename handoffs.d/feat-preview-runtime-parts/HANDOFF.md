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
updated: 2026-12-27T23:01:12Z
budget: 1 agent runs (Opus)
goal: a smaller preview startup script
waits_on: none
unblocks: none
---

## Where it stands
Parked by the desk's rule: under 0.3 s gained on slow 4G. The startup runtime is 351 → 213 KB compressed, and no timing moved.
Built, reviewed, tested in Chromium; CI has not built it (drafts never build). Record:
`engineering/decisions/2026-12-27-preview-runtime-parts.md`.

## Open questions
None.

## Next steps, in order
1. **P2 · Pick up the startup freeze from the ranked list**
   - why: the freeze is larger than the split could save
   - where: issue 4591, the Perf 11 comment, point 4
   - done when: the desk picks an item, or drops the list
   - evidence: the trace shares in that comment
   - verify: repeat the trace on `main`
2. **P3 · Settle branch `perf/first-visit-sheet`**
   - why: #4612 removes the same double read
   - where: the branch has no PR
   - done when: #4612 lands and the branch is deleted, or the branch gets a PR
   - evidence: 28 rounds in the same comment
   - verify: `npx vitest run newcomer-bake adopt-bake` in `docs/`

## Gotchas met
- Never name a part after a plugin: Mermaid's pass takes a script tag with its name in it for the host's own library.
- Do not edit sources while a docs build runs: it reads them throughout.
- Chrome's own network throttling can stall a load for good on a busy machine. Use `link-shaper.mjs` from #4593.
- Two docs builds at once collide on port 4391.

## Do not
- Merge or mark ready before 1.0.0 is out and the owner says so.
- Push to a branch another session holds (HARD RULE #31).
