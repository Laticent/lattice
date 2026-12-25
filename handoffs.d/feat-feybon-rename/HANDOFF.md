---
title: 🏷️ Feybon rename · session A (S0, S7)
owner: John Luke Picard · session_01DPMMjJUZYjsuhoGiAXj7sJ
branch: feat/feybon-rename
pr: 4534
role: worker
desk: none
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-25T11:04:30Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1 (S7 next)
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
S0 is done: the mechanical commit e940d511, reported to the desk at 91cef3bf, and wave 1 (S1-S6) branches from it. Main's #4535 is merged in (81f0a530). `npm test` is green. In the docs suite, 5 lesson-voice tests are red on purpose: their clips await the owner's spend decision. Since then, slice fixes to the codemod, map and gate land here.

## Slices merged (S7)
S3b ef509b04, S2 4dc73d7f, S3a 314619bd, S4 963ee8fe, S5a 6e663329, S5b 70fa532f, S6 278b1b34, S1 04d07a70 (final), S2 696ead0f (merged first in plan, last in time: the files are disjoint). S2's follow-ups still to come. Their since-notes are folded here:
- S6: for the owner's sign-off at the card, TRADEMARKS.md claims only "Feybon" and "Laticent", and LICENSE-EXCEPTIONS is the "FEYBON OUTPUT EXCEPTION, version 1.2" with no version bump.
- S2: Q7 move ships as `docs/src/lib/storage-move.js`, injected by `docs/src/plugins/storage-move.mjs`, tested by `docs/e2e/storage-move.spec.ts`; S8 deletes all three. The changeset covers S2's caption, the "Woven grid" label and the move's notice. S2 adds one more commit (the waitlist list name), and the Drive and old-format moves if the owner says yes.
- S2, rounds 3-4 (b881ca4e, merged early for the iOS probe): the move also rewrites the vault's own hidden-folder record paths in IndexedDB rows, keys and JSON Web Storage values; IDB Blobs are copied as their own bytes (WebKit lost them); the storage-move spec runs on WebKit as well as Chromium. Round 5 (696ead0f): Drive adopts a root folder made before the rename in place, once; the deck line `lfm:` becomes `ffm:` at every start; old-format Library files and the vault's undo backup convert; the iOS probe is `docs/scripts/ios-safari/storage-move-probe.js` (PROBE=storage-move, warm harness on PR 1, the devices desk dispatches it). S2 names out-of-scope residuals: old exported PDF/PPTX embeds keep their old deck name, and old deck versions in history or the Trash keep `lfm:`. A checker-fix commit may follow.
- S3a: texture-id checks pinned to `TEXTURE_SET_PREFIXES`; the OOXML latitude attribute in `dml-main.xsd` stays.
- Every slice reports 0 old-name lines in its files, and lint green.

## Open questions
- The owner, through the command center: record the 7 tour-voice clips (OpenRouter spend)? If yes, S7 records them, `--limit 1` first.
- The desk: LFM/LPM/LTT acronyms, now expanded with the new name (keep the letters, or rename the specs).

## Next steps, in order
1. **Merge S2's later commits** when S2 sends "S2 done"; land any map, allowlist or gate fix as it comes
2. **S7 · merge the slices** in order S1, S3b, S2, S3a, S4, S5a, S5b, S6; keep this HANDOFF (`--ours`) on each merge; fold each slice's `since-*.md` note here and delete it (S4 and S6 add one)
3. **S7 · regenerate and prove**: lockfiles, `*.generated.*`, fonts, re-render against the 3895f381 baseline, the 5 hand-committed PDFs (three checks, each 0: raw grep, grep after qpdf decompression, pdftotext; desk 2026-12-25; the ~713 goldens are covered by #4535's content compare at the first bless after merge), `builtin-finishes.generated.js`, `docs/public/og/feybon.png` (`node tools/make-og-card.js`), re-bless `test/integration/export/player-host-parity.test.js:123-124` (GOLDEN_SHA/BYTES, after the font rebuild; export bytes, owner list), retakes of `examples/media/studio-craft.png` and `examples/media/getting-started/keys-dialog.jpg` (the old Studio brand), the gate blocking, the major changeset; send the desk "ready for workflows"
4. Sign with `FEYBON_ACTOR`, set from the former name's actor variable (D4)

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
