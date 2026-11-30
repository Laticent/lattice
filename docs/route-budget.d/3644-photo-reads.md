studio: +4

The image node in the editor (image-node-view.ts, eager) now asks for its own photo by name through
`ensureAssetUrlsFor` and `hasAssetName`, instead of reading the whole Library's map, so it tells
"loading" from "not in this Library" before the bytes arrive. Every other route is +0. Allowed by the
owner (D1 A, event 28045979-fbb7-432c-b3e7-01481a365dee): +3 B measured against `78ecfc82`; CI measured +4 B
against a later `main` (the same code, one byte of gzip), and the owner allowed that too (D3 A, event
b80bec1e-e98b-4a23-a36f-62b755478cfc).
