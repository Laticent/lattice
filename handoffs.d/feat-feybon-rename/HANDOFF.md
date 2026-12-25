---
title: 🏷️ Feybon rename · session J (S3b, tools, CI and env vars)
owner: John Luke Picard · session_01DPMMjFEcpnAhFFCxAtNgt8
branch: feat/feybon-rename--tooling
pr: 4534
role: worker
desk: feybon
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-25T08:09:40Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1 (S7 next)
waits_on: none
unblocks: S7, the integration
---

## Where it stands
S0 is done: the mechanical commit e940d511, reported to the desk at 91cef3bf, and wave 1 (S1-S6) branches from it. Main's #4535 is merged in (81f0a530). `npm test` is green. In the docs suite, 5 lesson-voice tests are red on purpose: their clips await the owner's spend decision. Since then, slice fixes to the codemod, map and gate land here.

## Open questions
- The owner, through the command center: record the 7 tour-voice clips (OpenRouter spend)? If yes, S7 records them, `--limit 1` first.
- The desk: LFM/LPM/LTT acronyms, now expanded with the new name (keep the letters, or rename the specs).

## Next steps, in order
1. **Land each slice's map, allowlist or gate fix** as it comes; tell the desk when one touches a slice's files
2. **S7 · merge the slices** in order S1, S3b, S2, S3a, S4, S5a, S5b, S6; keep this HANDOFF (`--ours`) on each merge; fold each slice's `since-*.md` note here and delete it (S4 and S6 add one)
3. **S7 · regenerate and prove**: lockfiles, `*.generated.*`, fonts, re-render against the 3895f381 baseline, the 5 hand-committed PDFs (qpdf + grep, 0 old-name bytes), `builtin-finishes.generated.js`, `docs/public/og/feybon.png` (`node tools/make-og-card.js`), re-bless `test/integration/export/player-host-parity.test.js:123-124` (GOLDEN_SHA/BYTES, after the font rebuild; export bytes, owner list), retakes of `examples/media/studio-craft.png` and `examples/media/getting-started/keys-dialog.jpg` (the old Studio brand), the gate blocking, the major changeset; send the desk "ready for workflows"
4. Sign with `FEYBON_ACTOR`, set from the former name's actor variable (D4)

## Gotchas met
- A stale dist/ from before the rename fails about 40 unit tests: run `npm run build` first.
- The brand gate refuses a bare npx command for the unscoped names, even in a comment.

## Do not
- Push to `feat/feybon-rename` or open a PR from this branch (session A merges it).
