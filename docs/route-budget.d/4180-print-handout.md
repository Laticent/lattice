studio: +13

The printed handout (#4180). CI measured +13 B gz on StudioIsland after this branch removed
`handoutRegions` from the shared print-sheet module (which the playground no longer carries, so it
needs no line). What stays eager is the export option that ships with the Studio shell: the
`handoutNotes` field and the deck check for handout notes (`export-options.ts`) and the share route
to the handout PDF (`ShareSheet.tsx`). The layout kernel, the pdf-lib writer and the drawer preview
load on demand with the export and the Print drawer.
