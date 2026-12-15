---
---

With the Studio open in two tabs, a deck made, renamed or deleted in one tab now shows in the other tab's deck list right away. Before, the other tab listed it only after a reload. Seen on iPhone Safari.

`docs/src/components/studio/StudioShell.tsx` re-reads the list when another tab changes the shared deck index or the list's title mirror (`isDeckListKey` in `studio-store.ts`), and when another tab's save reaches this tab's copy of a deck (`DECK_LIST_EVENT`, sent by `heardDeck` in `deck-shelf-io.ts`).
