---
---

Fixed a rare loss of text with the same deck open in two tabs. A tab that had not shown the other tab's latest save could, on reload, save its older text over it, deleting what the other tab typed. Seen on iPhone Safari. A save cut off by a reload is now replayed only onto the text it was built on; when another tab saved since, that save stands.

`docs/src/components/studio/studio-store.ts` (`fromSum` on the shelf entry, the boot cache's `base`) and `deck-shelf-io.ts`; found by the iPhone journey probe (#4232).
