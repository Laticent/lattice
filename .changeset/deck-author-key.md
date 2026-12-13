---
"@laticent/lattice": minor
---

A deck's `author:` line now reaches its exports. Every PDF carries it as the Author field, whichever writer made it (the vector PDF, `--chrome-pdf` or `--raster`), the HTML page and the player carry it as their author meta, and PowerPoint and OpenDocument files carry it as the creator, from the command line and the Studio alike. It never shows on a slide. A deck without one names no author in its PDF, HTML or PowerPoint: the Studio's PDF used to give "Lattice Studio" as its author, and now leaves the field out, as the command line does. Lattice used to accept `author:` as Marp metadata and ignore it. In the Studio, Settings ▸ General has an Author field. While you are signed in to Google Drive, an empty field offers your Google name, and Enter keeps it.
