---
---

In the Studio, "Jump to bottom" in the Markdown and Compose editors now shows the top of the last slide at the top of the pane, instead of going past it into the empty space below the deck. A jump made right after picking a slide on the rail now stays where it landed.

Both editors scroll past their last line on purpose, so the jump's old target, the end of the scroll range, sat in that space: the Markdown editor showed only its blank last line, and Compose stopped with the last slide partway down the pane. Each editor now names the top of its last slide as the jump's end. Compose also makes enough room past its end for that slide to reach the top, as the Markdown editor already did. The jump also ends the framing a rail pick starts. Before, a keyboard rising or the browser's toolbar resizing within 3 seconds of the pick pulled the view back to the picked slide.
