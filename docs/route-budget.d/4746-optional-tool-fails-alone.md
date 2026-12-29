studio: +470
The slide map, Find, the Deleted list, Compose and the slide's ⋯ menu each get an error boundary, and a failed one closes
with a notice. This code has to be in the startup files: it runs when a later download fails, so it cannot be one.
CI measured 455 bytes; the rest covers a few bytes of difference in compression when `main` moves. Nothing was given back.
