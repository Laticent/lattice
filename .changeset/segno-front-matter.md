---
"@laticent/segno-languages": minor
---

The Studio now finds a deck's front matter exactly where the engine does. Both read it through one fence, which `@laticent/segno-languages` now publishes as `./front-matter` (`frontMatterFence`, `frontMatterMatch`, `FRONT_MATTER_FENCE`). Before, the Studio ran its own pattern. That pattern read an opening `--- ` with a trailing space or tab as front matter, but the engine does not, so the Inspector showed settings (a `size:`, a theme) that no render or export applied. Now the Studio reads no block there either. The engine's own reading is unchanged: `lib/core/front-matter-fence.mjs` is now a generated copy of the package's fence, the same code byte for byte.
