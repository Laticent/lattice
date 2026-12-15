---
---

With the Studio open in two tabs, a deck made, renamed or deleted in one tab now shows in the other tab's deck list right away. Before, the other tab listed it only after a reload. Seen on iPhone Safari.

`docs/src/components/studio/StudioShell.tsx` re-reads the list when another tab rewrites the shared deck index (`isDeckIndexKey` in `studio-store.ts`).
