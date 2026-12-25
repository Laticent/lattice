# S2 (Studio and site code), branch feat/feybon-rename--studio: done

Signed: John Luke Picard (picard), session_01DPMMjJHGu5VPHjEqAKzUjD

- The S0 docs diff read: 0 name collisions from the shared `fey-` prefix; prose the swap made false is reworded.
- The short-bare census: `lat` → `fey` for the engine root; latitude and latency stay; `playground.astro` is S6's
  (sent to session A).
- Q7: `docs/src/lib/storage-move.js` (copy every store, then delete the old names; a notice if it fails), injected
  into every page's <head> by `docs/src/plugins/storage-move.mjs`; test `docs/e2e/storage-move.spec.ts` (4 tests,
  Chromium): failing arm all red, 20x each in a row, 96/96 on 8 workers with every CPU busy. One checker, two
  rounds; its last findings fixed in 2d965363.
- Session A: allowlist entry for `storage-move.js` (sent). S7: changesets; S8: delete the three Q7 files.
- Gates: lint clean; docs vitest red only in the 5 known lesson-voice tests; touched Studio specs green.

## Round 3 (desk-routed fixes)
- Merged feat/feybon-rename (04ee7936, the allowlist entry) in; the rename gate on `docs/**` is clean.
- Texture word → `weave` on the docs side; Buttondown list name restored (allowlisted until S8).
- `ConceptFeybon.astro` → `ConceptMap.astro`; `fig="concept-map"` (nothing in CSS reads `fig`); astro.config base-path wording.
- Waiting on session A: the engine half of `weave` (lib/finishes/finish-generate.js:39,292, loom.recipe.json:9, design/skills/finish.md:54). Until it lands, docs `finish-system-vocab.test.ts` has 2 red.

## Round 4 (move defects, WebKit proof)
- e6682d18: the move renames the vault's own `.<old>/…` record paths in IndexedDB rows and keys and in JSON Web Storage values (deck history was kept but unread before).
- db454d4e: the spec runs on WebKit (`webkit-tablet`, persistent profile, OPFS granted) as well as Chromium. Fixes it found: IDB Blobs are copied into their own bytes (WebKit lost them when the old DB was deleted); a blocked DB waits on every engine; old DB deletes finish before the reload. 80/80 under CPU load on both engines.
- Waiting on the desk: Drive move and old-format conversion (owner decision), then the iOS Simulator run through the warm harness on PR 1 (`/harness sh` with a new PROBE=storage-move; no registry entry needed).

## Round 5 (owner's A on Drive, old-format files and the deck key)
- 82f25ed7: Drive. `ensureRoot` adopts a root folder made before the rename IN PLACE, once: renames its hidden `.<old>` child, the root (if it still has the default name) and its appProperties tags. Stub-Drive tests, failing arm all red.
- e9cefad4: the content pass (`docs/src/components/studio/rename-move.ts`):
  - deck version line `lfm:` → `ffm:` (`fixVersionKey` in storage-move.js: the default 1.0 line is deleted, other values renamed). localStorage decks are fixed in the head move; vault decks through deck-shelf-io `fixVaultDeck` (save chain, skip while unsaved, announced like another tab's change);
  - Library project files under the old format tag: tag, deck line and extension, on Library open (`swapRefDocDeck`, compare-and-swap);
  - the vault's undo backup: workspace format tag, once.
- 0ddd9d89: the deck pass runs at every start (a deck pulled from Drive after the first start is fixed too).
- f3a92b00: `docs/scripts/ios-safari/storage-move-probe.js` (PROBE=storage-move, warm harness; names read from storage-move.js). Local WebKit and Chromium 7/7 with the service worker live; no-move arm 7/7 red.
- Proof: unit tests 15/15 with an old-format fixture shaped like main's exporter; e2e 14 tests × Chromium + WebKit, each mechanism's failing arm red, 70/70 repeated, 70/70 under 4-core load. Real Drive account and the iOS Simulator run: UNVERIFIED until the harness runs on PR 1.
- Residuals (not in scope): PDF/PPTX re-openable embeds still named `deck.<old>`; old deck versions in history or the Trash keep `lfm:`; a backup restored from a file keeps `lfm:` decks until the next start.

## Round 6 (checker round 1: LOW; fixed in 0a76e7d8)
- The version-key fix now takes its key from the engine (deck-settings `isDeckSettingKey('ffm')`). It is null on this branch, so decks are untouched until S1's lfm→ffm rename lands, then it runs on its own. S1 must allowlist the `lfm` literals in storage-move.js, rename-move.ts and their tests.
- Every major-1 line is deleted (renders identical; `fffm:` from two devices is repaired). A block left empty goes, with its blank line.
- Try again after a reload works; Continue drops half-made copies. On Safari before 26, OPFS files are copied in a blob: worker. Database copies read at most 16 MB of Blob bytes at a time. fixVaultDeck is guarded. Library Markdown decks are fixed. Drive read failures retry.
- Proof: e2e 20 tests × 2 engines, 100/100 under load. F4/F5 arms red. The deck tests pass with the key forced to ffm.
- Checker round 2 pending.

## Round 7 (checker round 2: MEDIUM; its four findings fixed)
- N1: Continue in a stale tab is locked and checks MOVED first, so work saved after another tab's Continue survives.
- N2: a body that opens with `---` keeps its block, with the line renamed.
- N3: localStorage decks are fixed once per engine key, at boot.
- N4: a dead worker fails the copy; copies are size-checked before phase 2.
- e2e 24 × 2 engines, 120/120 under load; the N1–N4 arms are red. The raise loop is at its limit (2 rounds); no third checker.
