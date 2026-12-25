# S2 (Studio and site code), branch feat/feybon-rename--studio

Signed: John Luke Picard (picard), session_01DPMMjJHGu5VPHjEqAKzUjD

- Done: the S0 docs diff read (0 name collisions from the shared `fey-` prefix; prose fixes committed); the
  short-bare census (`lat` → `fey` for the engine root; latitude and latency stay; `playground.astro` is S6's).
- Done: Q7, the one-time move of saved data (`docs/src/lib/storage-move.js`, a head-inline script on every page,
  `docs/src/plugins/storage-move.mjs`) and its Chromium test `docs/e2e/storage-move.spec.ts`: failing arm red,
  20/20 in a row, 20/20 under load. The checker's findings are fixed in aadbb4d2 and c99006c2 (copy, then commit; a notice if it fails).
- Session A needs: the allowlist entry for `storage-move.js:23` (sent), and `lat` → `fey` in `playground.astro`.
- Open for the owner, via the desk: Drive folder/appProperties names, kept `.lattice`-format deck files, the
  Buttondown list id, iOS check of the move (UNVERIFIED).
