---
---

A function plot is now the same size on every machine. The plot takes its size from its box, and the plugin host used to draw it while the deck's web fonts were still loading, so the box it measured depended on how far the fonts had got: the same deck drew its plot 1px taller on one machine than another, and every PDF with a plot changed by a pixel between them. The host now waits for the page's fonts before it draws any plot, in the PDF, PNG and PowerPoint exports, the HTML player, `--fluid`, `--html`, the Studio preview and the Playground. If a font is still loading after 2 seconds, the host draws anyway, so a font that never loads cannot leave a plot blank. A plot on a slide with text above it can be drawn 1 or 2px shorter than before, at the height its box really has.
