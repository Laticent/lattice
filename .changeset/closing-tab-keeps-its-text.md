---
"@laticent/feybon": patch
---

Text typed in a tab you close at once is no longer lost when the same deck is open in a second tab.

The closing tab now leaves its last text for the other tab, or for the next one you open, which saves it into the deck. If
the deck changed in that same moment, the text goes to Version history as "Text from a closed tab" (#4617).
