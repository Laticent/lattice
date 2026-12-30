---
"@laticent/feybon": patch
---

PDF, PowerPoint, LibreOffice and image exports finish sooner in Chrome, Edge, Firefox and on the command line, with the same pictures.

Each slide used to be photographed with the engine's whole stylesheet attached. It now carries only the rules that slide uses.

In Chrome and Edge, the Studio's PowerPoint, LibreOffice and image exports also photograph the next slide while the last one's picture is being written.

In Chrome, Edge and Firefox, an image set draws each thumbnail from its slide's own shot instead of photographing the slide a second time.

In Safari an export takes about as long as before. Safari keeps memory for each new stylesheet and for the last large pictures it drew, so its exports still use one stylesheet for all slides and a second round for thumbnails.

Writing a picture as PNG takes about a third less time: a row that repeats the one above is no longer searched for the best filter.

In Firefox, the first export after opening a deck no longer leaves out logos and other drawings.
