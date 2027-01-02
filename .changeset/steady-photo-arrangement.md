---
"@laticent/feybon": patch
---

A collage of the same photos now looks the same in every browser and on the command line. The one exception is an SVG on another site that states no size.

An SVG photo that states no size was measured differently by each browser, and the command line drew an even grid for photos carried in the deck's text. Both now read the exact shape from the file. A photo that loads late no longer leaves the even grid behind, and one photo a pixel wider no longer rearranges the others. Collages also fill the slide better: an arrangement no longer wins by shrinking every photo, and a `hero` photo leads more often instead of only tying. About one in eight collages of camera photos changes its arrangement once. Web photos on the command line, allowed with `--allow-remote`, are arranged by their shapes too.
