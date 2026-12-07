---
---

On a phone, the Studio opens an empty deck in Compose and a deck with slides in Preview from the first frame. Before, a
reloaded new deck showed Preview for a moment and then flipped to Compose.

- The start grid ("Start your deck" and its four starting slides) appears in its final place, with all four tiles at full
  size from the first frame. Before, it drew over Compose's first line, then jumped down as the tiles arrived.
- Opening another deck on a phone follows the same rule, and reloading a deck returns to the pane you left it on.
- "Start a deck" on the home page opens the new deck straight away. Before, the Studio showed the last deck in Preview
  first.

No package changes, so this changeset bumps nothing.
