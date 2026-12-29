---
"@laticent/lastra": minor
---

`lanczosResizeAsync` resizes a large picture without freezing the page.

It returns the same bytes as `lanczosResize` and gives the event loop a turn after every strip it reads. `holdMs`
makes those turns rarer: at least that many milliseconds apart. An optional `signal` stops it.

`lanczosResize` itself is 7 to 11% faster on an opaque photo, with the same bytes.
