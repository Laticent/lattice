---
---

Behind the testers' Google Drive flag, when a deck's Markdown file is edited outside Lattice, the Studio now asks slide by slide whether to keep Lattice's version or Drive's, with Lattice's picked, saves the deck as it was before as a version that is never trimmed, and lets one Undo take the whole answer back.

The per-slide review of §6.4 and §7 of `engineering/decisions/2026-11-22-local-first-drive-storage.md`, in the follow-on to sync slice 6. The device that adopts the edit first writes a synced review record and is the one that asks; the answer applies to the deck as it is now, so anything typed since is kept. `docs/src/lib/drive-sync/README.md` §The review of an outside edit.
