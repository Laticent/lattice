---
---

New deck on a phone now raises the keyboard with the tap, so you can type into the new deck's first line at once. Before, the caret was there but iOS showed no keyboard until a second tap, because the line takes the focus a few renders after the tap and iOS raises the keyboard only for a focus made inside the tap itself. The tap now focuses a tiny transparent text field at once, and Compose's line takes the focus from it, which keeps the keyboard up. This needs Compose, the default mode; in Source, New deck works as before. The home page's "Start a deck, free" opens the Studio by a page load, not a tap, so on an iPhone that path still shows the caret with no keyboard.
