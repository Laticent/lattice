---
"@laticent/lattice": patch
---

A Studio export no longer fails with "Nothing to export yet" on a slow connection. Every raster export (PDF, PowerPoint, LibreOffice, images) draws the deck in its own hidden frame, and the export went on after 10 seconds even when that frame had not loaded. On an iPhone on a slow link the PDF failed with no file. The export now waits up to a minute for the frame, and if it never loads it says so plainly.
