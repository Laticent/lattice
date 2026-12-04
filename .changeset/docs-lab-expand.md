---
---

A docs lab's slide can open large: the expand button shows it in the site's own dialog, sized to the window, with pinch zoom.

On a phone a lab's slide is about 330 px across and its body text a few pixels tall. The button reuses the home page's expand dialog, which now fits by height as well as width, so a phone held sideways shows the whole slide and its close button. The dialog also takes a lab's edited theme, CSS and canvas. `docs/e2e/craft-lab-expand.spec.ts` holds it.
