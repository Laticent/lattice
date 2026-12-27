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
updated: 2026-12-27T21:44:23Z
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
1. **P1 · Trace the 2.2 s the preview freezes a phone during startup**
   - why: it is outside this script, and larger than anything the split could save
   - where: PR 4624's session, on a new branch from `main`
   - done when: the desk has a ranked list
   - evidence: a CPU trace by share
   - verify: repeat the trace on `main`

## Gotchas met
- Never name a part after a plugin: Mermaid's pass takes a script tag with its name in it for the host's own library.
- Do not edit sources while a docs build runs: it reads them throughout.

## Do not
- Merge or mark ready before 1.0.0 is out and the owner says so.
- Push to a branch another session holds (HARD RULE #31).
