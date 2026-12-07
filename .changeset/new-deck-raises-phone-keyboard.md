---
---

New deck on a phone now puts the caret in the new deck's first line inside the tap itself, so the keyboard rises and your typing lands in the deck. iOS starts typing into a field only when that field is focused inside the tap. Before, Compose's line took the focus a few renders later, which showed the caret but no keyboard. New deck now commits the new deck at once and focuses that line there and then. Where Compose isn't ready yet, or you write in Source, it works as before: the caret, and a tap brings the keyboard. The home page's "Start a deck, free" opens the Studio by a page load, not a tap, so on an iPhone that path still shows the caret with no keyboard.
