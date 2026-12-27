---
"@laticent/feybon": patch
"@laticent/lastra": minor
---

The first slide an export or a thumbnail photographs no longer freezes the page while the engine's stylesheet is read: the reading is split into short slices, and only the rules a slide can use are prepared.

`@laticent/lastra` exports `yieldToEventLoop()`.
