---
"@laticent/feybon": patch
---

A flowchart or state chart in a PDF exported on an iPhone or iPad is now the size it has on the slide.

Safari leaves a CSS scale out of the position it reports for an SVG shape. A chart that Feybon had enlarged or shrunk to fit its slide came out of the Studio's PDF at its unfitted size. The export now checks once whether the browser leaves the scale out, and puts it back only there. The same fix makes a tap near a thin chart line pick that line in a webpage export opened on an iPhone, and draws small SVG pictures at their right size in a PowerPoint file with editable text, where they were 6% too large. PDF and PowerPoint files from other browsers and from the command line do not change.
