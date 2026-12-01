---
---

Closing the add-slide gallery from Compose gives the caret back again the first time you open it. The gallery's code loads on that first click, so a stand-in sheet opens first and the real gallery replaces it, and the swap lost the place to return to: the caret went nowhere on a mouse, and on a touch screen focus did not go back to the control you tapped. The sheet that takes over now inherits where focus came from, and a stand-in replaced while closing gives focus back itself (`docs/src/components/ui/persistent-surface.tsx`).
