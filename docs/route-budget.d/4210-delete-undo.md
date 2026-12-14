studio: +798
playground: +3

Every Studio delete now acts at once and offers Undo (#4210, design/editorial.md §Studio buttons that commit). The
growth is that feature: the staged-delete store for decks (`stageDeckDelete` and its three siblings in
`studio-store`, +279), the Library's staged-delete module (`library-staged-delete.ts`, which the bundler places in the
shared component-library chunk next to the stores it purges, so theme-library's chunk shrinks by 1,104 as
component-library grows by 1,432), and the boot pass that finishes a delete a closed tab or a reload left staged
(`StudioIsland` +121). Playground's +3 is the `ACTION_DURATION` export from `notify`.
