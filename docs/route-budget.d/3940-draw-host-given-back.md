studio: +24
playground: +20

The previews' draw-host stub (`preview-draw-host.ts`, in every route's startup bundle) exports `drawKindIsDown`, so the host can ask whether the page has given a diagram kind back before it opens a frame for it. CI measured +16 and +13 at `ef924d7`, and the stub is the same at the head.
