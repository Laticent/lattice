---
---

With the Studio open in two tabs or windows, every view now shows what the other one wrote as soon as it lands, even while you are typing in Compose. Before, Compose held another tab's edit back until you clicked out of it. Your caret and selection stay where you left them, so you can keep typing. An open photo's Library details now show a description, credit or date another tab saved, unless you are changing that field yourself.

`docs/src/components/studio/ComposeView.tsx` applies an outside change in place (only the changed slides are replaced, with the caret mapped through the change) instead of parking it until blur. It still waits for an IME composition and for a note being written. `media-store.ts` tells other tabs when a photo is saved, edited or deleted, and `MediaDetailDialog.tsx` takes another tab's save into the fields you have not touched.
