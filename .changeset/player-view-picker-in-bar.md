---
"@laticent/lattice": minor
---

The exported player's bar has a new order and a progress line. Left to right it reads: the deck title (cut off with "…" when space runs short), the Present / Read · Slides / Read · Article switch, View (in a `--lenses` file only), Speaker notes, Play (in a narrated deck), light/dark, then fullscreen. A thin line along the bar's bottom edge fills as you move through the deck. On a phone it replaces "1 / N"; tap it to see "3 of 7" for a moment. Wider screens keep "1 / N" beside it. Screen readers still hear "Slide 3 of 7".

A `--player --lenses` file no longer has a bar of its own above the player. Its View menu now sits in the player's bar: a layers button, labeled "View" on wide screens and an icon on phones. The menu, headed by the deck's title, opens under the button, and the arrow keys, Enter, Space and Escape work it. Space or Enter on any focused bar button now presses that button instead of turning the slide. The light/dark choice now covers the whole page and carries over when you switch views. Before, the outer bar kept its own color and did not follow the player's switch.
