---
"@laticent/lattice": patch
---

Present's first-run tip ("Swipe or use ← → to move · controls reveal as you go") now leaves on its own after 6 seconds, as a toast with a button does, and still leaves on your first swipe or arrow key. Before, it stayed over the slide until you tapped its ×. Running out of time does not count as dismissing it: if you never move a slide, it shows again briefly the next time you present. It also follows the toast switch for tests (`lattice-notices: record`), so no test meets it unless the test is about the tip.
