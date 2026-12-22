---
---

Behind the testers' Google Drive flag, a deck's chat and your Studio settings now reach your other devices: a chat turn on one computer shows in the open chat on another with no reload, both devices' turns are kept when you chat on both, and a setting such as page numbers or the callout grid follows you.

Storage slice 8 of `engineering/decisions/2026-11-22-local-first-drive-storage.md` (§6.1, §6.3, §10). The sync engine gains mergeable files, which every device writes at one path and the engine merges instead of overwriting (`docs/src/lib/drive-sync/README.md` §Chats and settings). Each deck's chat syncs as `.lattice/chats/<deck-id>.yjs`, its Yjs state, merged into the chat store in one IndexedDB transaction. The settings that roam sync as `.lattice/settings.json`, last writer wins per key; the posture dial, the editor mode and crash reports stay on each device, and no key or secret is ever in the file. A synced setting now also reaches the other open tabs of the same browser. A chat or settings file from Drive is checked before anything here changes.
