---
---

Text you type right after closing a menu now lands where you clicked. A menu, popover, list or dialog hands focus back to the button that opened it once its fade-out ends, about 150 ms after it closes. A click in the editor during that fade had already moved focus, and the hand-back moved it away again. Your next keys went to the button, and the deck never got them: close the deck menu with Escape, click into the editor, type, and the first letters were gone. Now focus goes back to the button only when you have not put it somewhere else (`docs/src/components/ui/focus-return.ts`).
