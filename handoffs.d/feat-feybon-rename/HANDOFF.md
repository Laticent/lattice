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
updated: 2026-12-25T17:08:53Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1 (S7 next)
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
S0 is done: the mechanical commit e940d511, reported to the desk at 91cef3bf, and wave 1 (S1-S6) branches from it. Main's #4535 is merged in (81f0a530). `npm test` is green. In the docs suite, 5 lesson-voice tests are red on purpose: their clips await the owner's spend decision. Since then, slice fixes to the codemod, map and gate land here.

## Slices merged (S7)
S3b ef509b04, S2 4dc73d7f, S3a 314619bd, S4 963ee8fe, S5a 6e663329, S5b 70fa532f, S6 278b1b34, S1 04d07a70 (final), S2 fd31cb89 (final), FFM 56062c0d (S1's acronym rules). S6 desktop 8a7a3adc (after FFM). Every slice is merged. Their since-notes are folded here:
- S6: for the owner's sign-off at the card, TRADEMARKS.md claims only "Feybon" and "Laticent", and LICENSE-EXCEPTIONS is the "FEYBON OUTPUT EXCEPTION, version 1.2" with no version bump.
- S2: Q7 move ships as `docs/src/lib/storage-move.js`, injected by `docs/src/plugins/storage-move.mjs`, tested by `docs/e2e/storage-move.spec.ts`; S8 deletes all three. The changeset covers S2's caption, the "Woven grid" label and the move's notice. S2 adds one more commit (the waitlist list name), and the Drive and old-format moves if the owner says yes.
- S2, rounds 3-4 (b881ca4e, merged early for the iOS probe): the move also rewrites the vault's own hidden-folder record paths in IndexedDB rows, keys and JSON Web Storage values; IDB Blobs are copied as their own bytes (WebKit lost them); the storage-move spec runs on WebKit as well as Chromium. Round 5 (696ead0f): Drive adopts a root folder made before the rename in place, once; the deck line `ffm:` becomes `ffm:` at every start; old-format Library files and the vault's undo backup convert; the iOS probe is `docs/scripts/ios-safari/storage-move-probe.js` (PROBE=storage-move, warm harness on PR 1, the devices desk dispatches it). S2 names out-of-scope residuals: old exported PDF/PPTX embeds keep their old deck name, and old deck versions in history or the Trash keep `ffm:`. Rounds 6-7 (fd31cb89, final, two checker rounds, the raise loop at its limit): the deck-key fix takes its key from the engine (`isDeckSettingKey('ffm')`), so it wakes only on a tree with FFM; Continue in a stale tab is locked; copies are size-checked; Safari before 26 copies OPFS in a blob worker (UNVERIFIED: the Simulator runs 26.5). Card residuals (desk): old PDF/PPTX exports embed the old deck name, so "Open as deck" fails on them; old history and Trash versions keep the old key; Firefox ESR 115 skips the database move (LOW); the CSP's old domain moves in S8; the real Drive account is UNVERIFIED.
- S3a: texture-id checks pinned to `TEXTURE_SET_PREFIXES`; the OOXML latitude attribute in `dml-main.xsd` stays.
- FFM (S1): the three spec acronyms that took their L from the old name now start with F (FFM, FPM, FTT), no alias (the owner's B). The routes ledger, its redirects and their changelog line keep the old spec addresses until S8. The codemod's FFM pass over the merged tree had rewritten S2's move code to look for the new deck key; the move files and S6's `name_move.rs` are now excluded from `acronym-markdown`, pinned by a test (record, "What stays").
- iOS storage-move probe PASSED on iPad and iPhone, Safari 26.5, at 008f3f7: seed plus 7/7 after-the-move steps each (#4534 comment 8066850754, run 51785826284). For the card.
- Desktop (S6, from the desk): verified on Linux under Xvfb against a real old vault; Windows and macOS are covered by ci.yml `desktop-build-native` (`cargo test --locked`, 6 move tests) when #4534 goes ready; put that run on the card. UNVERIFIED: a rename on a locked folder (no runner holds such a lock). S6's note: `name_move.rs` runs from `vault_open`; the new name wins if both exist, a failed rename stops the launch; `cargo test --locked` 30/30 (6 new, failing arm red on 3, repeat and load green, checker's two fixes in). Residual: old checkpoints in `.feybon/` keep the former deck key in their text.
- Every slice reports 0 old-name lines in its files, and lint green.

## Open questions
- Answered (event c3d441a4): record the 7 voice clips, spend for this only, `OPENROUTER_ALLOW_SPEND=1`, `--limit 1` first; the key never in logs, commits or tests (#24). The acronyms became FFM, FPM, FTT.
- The desk: re-render `examples/ftt-timing-track.pdf` (only moved; pages say the old acronym) in regen (1), or leave it to golden-bless?

## Next steps, in order
1. **Regen (1), now**: everything from the engine (fonts, `*.generated.*`, goldens and the player-host re-bless, the 5 PDFs with the three checks, the og card, lockfiles) and the 7 voice clips
2. **Merge S2's last commits**; re-run the codemod; then regen (2): the Studio retakes and whatever those commits made stale
3. **S7 · regenerate and prove**: lockfiles, `*.generated.*`, fonts, re-render against the 3895f381 baseline, the 5 hand-committed PDFs (three checks, each 0: raw grep, grep after qpdf decompression, pdftotext; desk 2026-12-25; the ~713 goldens are covered by #4535's content compare at the first bless after merge), `builtin-finishes.generated.js`, `docs/public/og/feybon.png` (`node tools/make-og-card.js`), re-bless `test/integration/export/player-host-parity.test.js:123-124` (GOLDEN_SHA/BYTES, after the font rebuild; export bytes, owner list), retakes of `examples/media/studio-craft.png` and `examples/media/getting-started/keys-dialog.jpg` (the old Studio brand), the gate blocking, the major changeset; send the desk "ready for workflows"
4. Sign with `FEYBON_ACTOR`, set from the former name's actor variable (D4)

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
