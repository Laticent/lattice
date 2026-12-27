---
"@laticent/feybon": patch
---

PDF, PowerPoint, LibreOffice and image exports finish sooner, with the same pictures.

Each slide used to be photographed with the engine's whole stylesheet attached. It now carries only the rules that slide uses, and only the font weights and symbols it draws.

A deck font whose name holds an escaped character (`My\ Font`) no longer drops out of an exported picture.

The Studio's PowerPoint, LibreOffice and image exports also photograph the next slide while the last one's picture is being written.

An image set draws each thumbnail from its slide's own shot instead of photographing the slide a second time.

Writing a picture as PNG takes about a third less time: a row that repeats the one above is no longer searched for the best filter.
