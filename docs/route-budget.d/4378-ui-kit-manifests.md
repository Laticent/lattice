playground: +2

ResizableSplitPanel moved out of the Playground island into its own `ui/resizable-split-panel.tsx`
module, so the UI kit can list it as a primitive. The import split costs `_astro/PlaygroundIsland`
2 bytes of compression; no behavior changes.
