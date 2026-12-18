---
"@laticent/lattice": patch
---

Present's first-run tip ("Swipe or use ← → to move · controls reveal as you go") now fades in, stays 5 seconds (enough to read it at a slow pace), and fades out on its own; it still leaves on your first swipe or arrow key. Before, it stayed over the slide until you tapped its ×. The fades are kept when Reduce Motion is on. Running out of time does not count as dismissing it: if you never move a slide, it shows again briefly the next time you present. It also follows the toast switch for tests (`lattice-notices: record`), so no test meets it unless the test is about the tip.
