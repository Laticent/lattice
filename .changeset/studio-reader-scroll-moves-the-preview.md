---
"@laticent/lattice": patch
---

Scrolling Source or Compose now moves the Studio preview to the slide you are reading. Before, only the caret moved the preview, so scrolling an editor, or jumping to its end, left the preview on the old slide. The slide changes once each time you cross into a new slide, never back and forth. The preview reads the slide just below the top of the editor, and the last slide once you reach the end. Your caret stays where it was: type or move it, and the preview returns to the caret's slide. Scrolls the Studio makes itself to follow another pane never move the preview.
