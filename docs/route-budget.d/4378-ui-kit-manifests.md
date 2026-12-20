playground: +2

ResizableSplitPanel moved out of the kit's `ui/resizable.tsx` into the app-only `ui/resizable-split-panel.tsx`,
so the kit primitive no longer imports app code. The Playground island now imports it from its own module,
which costs `_astro/PlaygroundIsland` 2 bytes of compression; no behavior changes.
