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
