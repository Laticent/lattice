---
title: 🏷️ Feybon rename · session B (S1, engine and contracts)
owner: John Luke Picard · session_01DPMMjJLWNBjxPecZDqmSgZ
branch: feat/feybon-rename--engine
pr: 4534
role: worker
desk: none
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-25T09:20:34Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1 (S7 next)
waits_on: none
unblocks: S7, the integration
---

## Where it stands
S0 is done: the mechanical commit e940d511, reported to the desk at 91cef3bf, and wave 1 (S1-S6) branches from it. Main's #4535 is merged in (81f0a530). `npm test` is green. In the docs suite, 5 lesson-voice tests are red on purpose: their clips await the owner's spend decision. Since then, slice fixes to the codemod, map and gate land here.

## Slices merged (S7)
S3b ef509b04, S2 4dc73d7f, S3a 314619bd, S4 963ee8fe, S5a 6e663329, S5b 70fa532f, S6 278b1b34; S1 not yet. Their since-notes are folded here:
- S6: for the owner's sign-off at the card, TRADEMARKS.md claims only "Feybon" and "Laticent", and LICENSE-EXCEPTIONS is the "FEYBON OUTPUT EXCEPTION, version 1.2" with no version bump.
- S2: Q7 move ships as `docs/src/lib/storage-move.js`, injected by `docs/src/plugins/storage-move.mjs`, tested by `docs/e2e/storage-move.spec.ts`; S8 deletes all three. The changeset covers S2's caption, the "Woven grid" label and the move's notice. S2 adds one more commit (the waitlist list name), and the Drive and old-format moves if the owner says yes.
- S3a: texture-id checks pinned to `TEXTURE_SET_PREFIXES`; the OOXML latitude attribute in `dml-main.xsd` stays.
- Every slice reports 0 old-name lines in its files, and lint green.

## Open questions
- The owner, through the command center: record the 7 tour-voice clips (OpenRouter spend)? If yes, S7 records them, `--limit 1` first.
- The desk: LFM/LPM/LTT acronyms, now expanded with the new name (keep the letters, or rename the specs).

## Next steps, in order
1. **Merge S1** when done, and S2's later commits; land any map, allowlist or gate fix as it comes
2. **S7 · merge the slices** in order S1, S3b, S2, S3a, S4, S5a, S5b, S6; keep this HANDOFF (`--ours`) on each merge; fold each slice's `since-*.md` note here and delete it (S4 and S6 add one)
3. **S7 · regenerate and prove**: lockfiles, `*.generated.*`, fonts, re-render against the 3895f381 baseline, the 5 hand-committed PDFs (three checks, each 0: raw grep, grep after qpdf decompression, pdftotext; desk 2026-12-25; the ~713 goldens are covered by #4535's content compare at the first bless after merge), `builtin-finishes.generated.js`, `docs/public/og/feybon.png` (`node tools/make-og-card.js`), re-bless `test/integration/export/player-host-parity.test.js:123-124` (GOLDEN_SHA/BYTES, after the font rebuild; export bytes, owner list), retakes of `examples/media/studio-craft.png` and `examples/media/getting-started/keys-dialog.jpg` (the old Studio brand), the gate blocking, the major changeset; send the desk "ready for workflows"
4. Sign with `FEYBON_ACTOR`, set from the former name's actor variable (D4)

## Gotchas met
- The `lat-` and `latt-` merge into `fey-` broke a test regex that told them apart (export-formats.test.js, S3a's file).
- `npm run checkpoint -- --local` can't find this inherited folder, because the folder is named for `feat/feybon-rename`. This record was rewritten by hand.

## Do not
- Commit regenerated output, or push to `feat/feybon-rename` (HARD RULE #31).
