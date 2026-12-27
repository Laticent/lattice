---
"@laticent/lastra": minor
---

`lanczosResizeAsync` resizes a large picture without freezing the page.

It returns the same bytes as `lanczosResize` and gives the event loop a turn after every strip it reads. It takes an
optional `signal` that stops it.
