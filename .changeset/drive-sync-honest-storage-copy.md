---
---

With Google Drive connected, the Studio no longer says your decks live only in this browser: the backup panel, the storage settings and the backup reminder now say they live in this browser and in your own Drive, and the Features page says Lattice has no server that keeps your files rather than that nothing is ever sent anywhere.

The §9.1 copy rule of `engineering/decisions/2026-11-22-local-first-drive-storage.md`, applied in the follow-on to sync slice 6: `docs/src/components/studio/storage-copy.ts` picks each line from whether Drive is on and an account is connected, so every string is true either way. Without Drive the lines read as before, and the backup panel adds that Lattice has no server that keeps the decks.
