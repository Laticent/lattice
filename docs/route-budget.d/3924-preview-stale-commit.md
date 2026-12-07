studio: +240

The live preview's renderer (single-slide-render.ts) stamps each full write's number on its document and checks the number on the document the frame commits. A stale commit, which WebKit makes under load, is sent again instead of being taken for the newest write. CI measured +172 at `fc53831`; the guard that answers one stale document once adds a few lines more.
