---
"@laticent/feybon": patch
---

The README and the features page no longer say every export format is pixel-identical.

By default a PowerPoint or OpenDocument export is one picture per slide, a PNG is a picture, and the command-line PDF is vector, so the formats cannot match pixel for pixel, and no test compares them. The README now says what the code does: the pictures are taken from the same Chromium layout the PDF is made from, a 4K deck exports its pictures and its `--raster` pages at 1×, and the PDF keeps a picture behind its text and shapes, which also holds any drawing the writer cannot draw exactly. `feybon --help all` says the same about `--raster`: 2× for an HD deck, 1× for a 4K one. The features page drops the "Pixel-identical" row and keeps the claim a test holds: from the command line, the same deck and the same version of Feybon on the same machine give the same PDF, byte for byte, except that on a busy machine a few bytes can differ.

The `--paper` and `--raster` warnings of the command-line tool now say what it does. With `--raster` and `--paper` together it no longer prints that `--paper` is ignored: both flags apply, as they did before. For an output that is not a PDF, the `--paper` warning no longer calls the paper-fit PDF vector (each sheet holds a picture of its slide), both warnings name the file's extension as you typed it (a `.zip` used to read ".imageset"), and a `.feybon` project and an `--editable` PowerPoint or OpenDocument file each get a reason that is true of them. No export changes.

Two more fixes on the website, which ships in no package. The home page's drift picture now shows every small slide whole at the eight widths its new test checks, 390 to 1920 px: on a desktop screen three or four of the eight, depending on the browser, had lost their chart or cut their list. The footer's "How Feybon compares" opens the top of the comparison page, not its Marp section.
