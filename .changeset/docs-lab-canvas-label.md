---
---

A docs lab's canvas button now offers the canvas that is not showing: "Light" on a dark page, "Dark" on a light one.

An unpinned lab follows the site's mode, but its button read only the lab's own setting, so on a dark page it said "Dark" while the slide was already dark (seen on a real iPhone). The label now comes from the site's mode, set by CSS so it is right before the lab's script runs, and the first lab on the light-dark page opens light so its "Press Dark" hint holds. `docs/e2e/craft-lab-canvas.spec.ts` holds it.
