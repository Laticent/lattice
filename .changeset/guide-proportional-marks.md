---
"@laticent/lattice": patch
---

The Guide's underlines, rings, boxes and hand in a narrated HTML export now land on what they name and keep the same proportion to the slide on a phone, a laptop or a 4K screen.

Two defects made a mark depend on the window. The Guide measured boxes in painted pixels but read a marker's size, a font size, a gutter and a line height from computed style in layout pixels, which agree only when the slide is shown at 1280 pixels wide: on a phone a numbered item's marker was lost and its ring became an underline, and on a 4K screen a one-line heading counted as two lines. And every stroke, gap, pad, radius, glow and the hand were fixed screen pixels, so a phone's underline was as thick as the words and a 4K ring was smaller than the row it circled. The Guide now converts computed style into the slide's painted scale, and each cue carries the slide's unit (screen pixels per slide pixel) to the stage, which draws every mark and the hand at that unit; the hand stops shrinking at 0.6 of its size so it stays legible on a thumbnail. A ring or box now also stops short of the next word beside what it names, so the box on a KPI number no longer cuts through the label under it. Present in the Studio uses the same conductor and stage, so it gets the same fix.
