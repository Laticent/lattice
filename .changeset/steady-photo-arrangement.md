---
"@laticent/feybon": patch
---

A collage of the same photos now looks the same in every browser and on the command line. The one exception is an SVG on another site that states no size.

An SVG photo that states no size was measured differently by each browser, and the command line drew an even grid for photos carried in the deck's text. Both now read the exact shape from the file. A photo that loads late no longer leaves the even grid behind, and one photo a pixel wider no longer rearranges the others. A slide whose photos are all but the same shape can change once, to the arrangement photos of exactly that shape already had. Web photos on the command line, allowed with `--allow-remote`, are arranged by their shapes too.
