---
"@laticent/feybon": patch
---

Feybon Studio Desktop moves a vault made under the former product name to the new name, once, on launch. The default folder in Documents becomes `~/Documents/Feybon`. The hidden Studio folder becomes `.feybon/`, and the folder's index and deck history move with it. Deck files have their `lfm:` front-matter key renamed to `ffm:`. If both names exist, the app keeps the new folder, leaves the old one untouched and says so in its log. If a rename fails, the app stops with the error rather than open an empty new folder beside the old one. The vault folder variable under the former name is no longer read: set `FEYBON_VAULT_DIR` instead, and the next launch moves that folder's hidden folder. `desktop/src-tauri/src/name_move.rs`, #4223.
