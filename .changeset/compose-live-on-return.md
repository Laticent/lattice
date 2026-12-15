---
---

With the Studio open in two tabs, Compose in a tab you left now shows what the other tab typed. Before, it kept the old text until you tapped out of it, while the source, the preview and the slide list already showed the change. Seen on iPhone Safari.

`docs/src/components/studio/ComposeView.tsx` holds an outside change back only while a person is at the tab (it is on screen and its window has focus), and applies anything held when the person leaves the tab.
