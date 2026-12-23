---
---

Text you type right after closing a menu now lands where you clicked. A menu, popover, list or dialog hands focus back to the button that opened it once its fade-out ends, about 150 ms after it closes. A click in the editor during that fade had already moved focus, and the hand-back moved it away again: your next keys went to the button, and the deck never got them. Close the deck menu with Escape, click into the editor, type, and the first letters were gone. Now a click elsewhere during the fade keeps its focus; a close with no such click hands back as before. And a panel opened from a menu item, such as the deck menu's Deleted, gives focus back to the menu's button when it closes; on a busy machine it used to leave focus nowhere (`docs/src/components/ui/focus-return.ts`).
