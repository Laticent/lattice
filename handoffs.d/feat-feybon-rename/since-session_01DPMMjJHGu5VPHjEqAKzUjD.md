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
