---
title: ⏱️ Typing speed · where the 24 ms keystroke-to-preview goes (measure only)
owner: John Luke Picard · session_01DPMMjH73xyqEQvYoRzc9W2
branch: docs/typing-latency-census
pr: 4459
role: worker
desk: none
tags: []
line: typing-latency
state: working
updated: 2026-12-22T00:32:58Z
budget: "3 agent runs (Opus): scout, checker, prose-checker"
goal: measure keystroke-to-preview latency by stage on big decks; a dated note with the top 3 costs and fixes; no product code
waits_on: none
unblocks: none
---

## Where it stands
Note and harness committed and pushed (e9b7bef), draft PR #4459 open. Measurements done on this container (12 cells,
repeats, self-tests, plain-build check). The checker (abd448bf9fee614c1) is reviewing the code; the card is next.

## Open questions
None.

## Next steps, in order
1. **P1 · Fix the checker's findings, then the card**
   - why: HARD RULE #28; the command center needs `card ready #4459 <sha>`
   - where: tools/typing-latency-census.mjs, engineering/decisions/2026-12-21-typing-latency-census.md
   - done when: CI green, card posted, `npm run queue:precheck` exits 0
   - evidence: .scratch/typing-census/ (raw results; not committed, lost with the container)
   - verify: `node tools/typing-latency-census.mjs 300 chromium` against a running `astro preview`

## Gotchas met
- The pre-commit hook runs the whole unit suite (~11 min); never measure while it runs (it ruined one matrix).
- The docs build has no source maps; the stage split needs a temporary `vite.build.sourcemap: 'hidden'` (not committed).
- The frame body carries runtime <style> text; count only visible text nodes to match a key to its patch.

## Do not
- Push to a branch another session holds (HARD RULE #31).
