---
"@laticent/lattice": major
---

**Breaking:** the engine's public API is six documented names: `render`, `geometry`, `addThemes`, `hasTheme`, `languages` and `createEngine`.

`paneOrientations`, `referenceTargets` and `stripDebugAttrs` were exported without documentation. They are internal now, and so is the `themes` store on an engine `createEngine()` returns. The README's new "The engine API" table lists each public name and what it returns, `geometry` included, and a unit test holds the engine to that list (#3776).
