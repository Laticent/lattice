---
"@laticent/lattice": patch
---

Shared Studio controls follow the UI motion contract. Buttons and tabs ease only their colors, border and focus ring, never their size or position. A dialog's dimming fades in with the dialog on its ease-out curve and leaves after it, in 300 ms. The Add slide dialog's dimming now stays until its own fade ends; before, it was cut off with its box. A persistent sheet (settings, Share, the slide overview) dims like every other sheet: in 150 ms, out in 400 ms.
