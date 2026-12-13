---
---

Behind the testers' Google Drive flag, Lattice now folds a deck's many small edit files in Drive into one file once they pile up, so a computer you connect later downloads a few files per deck instead of every edit ever made, and no edit is lost along the way.

Compaction from §6.4 of `engineering/decisions/2026-11-22-local-first-drive-storage.md`, the follow-on to slice 6 (`docs/src/lib/drive-sync/README.md` §Compaction). At 32 update files in Drive, one device takes a lease on the deck folder, merges every base and update file it holds with `Y.mergeUpdates`, reads the new base back, and only then removes what the base holds; other devices remove a file only when a base they hold contains it. The Drive folder format is now 2, so an older tab stops instead of sending compacted files back up. Measured on the fake Drive, one device for an hour at one save every 30 s: 18,855 quota units, one compaction included.
