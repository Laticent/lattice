---
"@laticent/lattice": patch
---
Exporting a deck whose slides split and still clip is faster: on a 40-slide gallery the export now takes about 58 seconds instead of 175.
The fit suggestion re-checked each split slide in its own render, one browser launch per slide. It now checks most of them together in one render. The suggestions and the exported file are unchanged.
