playground: +71
The Playground's render bridge (src/lib/playground-engine.ts) takes a deck's fresh stylesheet from the engine's
`render().restyle()` when a style-loader scan grows the base, instead of rendering the deck again: a small helper,
used at both re-sheet points, that falls back to a render when the hook is missing and carries the hook across its
own spread. +71 B gz on the eager PlaygroundIsland chunk, as CI measured against main at 512bc52. In exchange the
loader's re-sheet step falls from 1,425 to 751 ms on the 120-slide gallery at 4x CPU.
