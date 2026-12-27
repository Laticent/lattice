---
"@laticent/feybon": patch
---

In the Studio, a deck in any shipped palette now opens about as quickly as one in Cuoio.

The docs build composed one ready preview sheet, Cuoio's, and every other palette was composed in the page on first use.
The composed sheets differ only in their last few kilobytes, so the build now stages that end for each palette and the
page joins it to the shared sheet it already loads. A deck in a non-HD size, or one whose plugin brings its own fonts,
now skips the ready sheet outright instead of asking for it first.
