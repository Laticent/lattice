studio: +3
playground: +29
The rule that stops iPhone Safari enlarging text moved from the preview's and Present's own pages into `slideBox()`, which every page that shows, exports or prints a slide shares (#4689). `deck-preview-attrs`, the startup file that holds `slideBox()`, grows by 29 bytes, and `single-slide-render`, which lost its copy, shrinks by 26.
Both figures are CI's own, on `c9fc43c5`. Nothing to give back: it is one CSS rule, written once.
