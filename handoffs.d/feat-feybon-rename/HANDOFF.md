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
updated: 2026-12-25T18:27:24Z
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
- S3a: texture-id checks pinned to `TEXTURE_SET_PREFIXES`; the OOXML latitude attribute in `dml-main.xsd` stays.
- FFM (S1): the three spec acronyms that took their L from the old name now start with F (FFM, FPM, FTT), no alias (the owner's B). The routes ledger, its redirects and their changelog line keep the old spec addresses until S8.
- Desktop (S6): the vault opens `~/Documents/Feybon`; ci.yml `desktop-build-native` builds and tests it on Windows and macOS when #4534 is ready.
- Every slice reports 0 old-name lines in its files, and lint green.

## Open questions
- Answered (event c3d441a4): record the 7 voice clips, spend for this only; the acronyms became FFM, FPM, FTT. Done.
- Answered (event 9547191a): delete the 4 frozen evidence PDFs and link them at main 2ac09abf. Done; the two empty sanctions went with them (desk A).
- Answered (desk): `examples/ftt-timing-track.pdf` is left to the golden bless.
- Answered (owner, events 512ee08f and e4153447): saved data does not move. Every one-time move (Studio storage, Drive, Library, deck key, desktop vault, CLI home) was removed before merge; the owner moves their own data by hand from the checklist sent to the desk.

## Next steps, in order
1. **Full CI on the final head, then the 🚦 card** (desk). Card items: the desktop native `cargo test` run, the PDF line, Sample-Deck before/after, the studio-craft strips, the moves removed and the quality bless, S2's residuals, the owner's board-update renders, TRADEMARKS and LICENSE-EXCEPTIONS sign-offs.
2. **D9 after #4534 merges** (plan v2 §220): the codemod over the 7 issue titles and 100 bodies (dry run 2026-12-25), then regenerate `backlog.d/`.
3. Sign with `FEYBON_ACTOR`, set from the former name's actor variable (D4).

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
