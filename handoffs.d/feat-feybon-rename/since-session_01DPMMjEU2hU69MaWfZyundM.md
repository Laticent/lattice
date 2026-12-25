# Desktop vault move: session H, on `feat/feybon-rename--desktop`

For session A to fold into HANDOFF.md when it merges this branch, then delete. This file freshens
the handoff without editing session A's HANDOFF.md (`engineering/decisions/2026-11-23-handoff-folder.md`
§since-<session>.md).

- **Done:** the owner-approved one-time move (Q5 = A, 09:58Z). `desktop/src-tauri/src/name_move.rs`
  runs from `vault_open` before the folder opens. It moves the default Documents folder and the
  hidden Studio folder to the new names, carries the folder's index to its new key, deletes
  leftover temporary files, and renames the decks' former front-matter key to `ffm:`. If both
  names exist, the new one wins and the old one is left untouched and logged. A failed rename
  stops the launch with the error.
- **Tests:** `cargo test --locked` 30/30, 6 of them new. The failing arm (no move, or log and go
  on) fails 3 of them. Three repeat runs, and a run under load, are green. Checker reviewed it;
  its two fixes are in.
- **For session A:** protect `const OLD: &str = "lattice";` and `const OLD_KEY: &str = "lfm";`
  in the codemod map's `allow` (sent). S8 deletes `name_move.rs`, its `mod` line in `lib.rs` and
  its two calls in `vault.rs`.
- **UNVERIFIED:** no run of the real app on a real old vault, and no failed rename on Windows or
  macOS (a locked folder). Old checkpoints in `.feybon/` keep the former key in their text.
