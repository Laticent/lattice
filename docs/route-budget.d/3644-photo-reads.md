studio: +3

The image node in the editor (image-node-view.ts, eager) now asks for its own photo by name through
`ensureAssetUrlsFor` and `hasAssetName`, instead of reading the whole Library's map, so it tells
"loading" from "not in this Library" before the bytes arrive. Every other route is +0. Allowed by the
owner (D1 A, event 28045979-fbb7-432c-b3e7-01481a365dee). Measured against `78ecfc82` with the
gate's own `--measure`.
