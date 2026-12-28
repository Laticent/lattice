---
"@laticent/feybon": patch
---

The README and the features page no longer say every export format is pixel-identical.

By default a PowerPoint or OpenDocument export is one picture per slide, a PNG is a picture, and the command-line PDF is vector, so the formats cannot match pixel for pixel, and no test compares them. The README now says what the code does: the pictures are taken from the same Chromium layout the PDF is made from, a 4K deck exports its pictures at 1×, and the PDF keeps a picture behind its text and shapes. The features page drops the "Pixel-identical" row and keeps the claim a test holds: from the command line, the same deck on the same machine gives the same PDF, byte for byte, except that on a busy machine a few bytes can differ.

Two more fixes on the website, which ships in no package. The home page's drift picture now shows every small slide whole at every width: on a desktop screen three or four of the eight, depending on the browser, had lost their chart or cut their list. The footer's "How Feybon compares" opens the top of the comparison page, not its Marp section.
