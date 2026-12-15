---
"@laticent/lattice": patch
---

The command line and the Studio now subset fonts with the same, current HarfBuzz, and exported files stay byte-for-byte the same.

- harfbuzzjs moves from 0.10.3 to 1.6.4 in both lockfiles. 1.x moved the subsetter's wasm from
  `harfbuzzjs/hb-subset.wasm` to `harfbuzzjs/dist/harfbuzz-subset.wasm`. The PDF writer, the editable PowerPoint
  export and the Studio's font-subset worker now read the new path. The player's subsetter (`subset-font`) already
  read it; the Studio now hands it the 1.6.4 wasm instead of the 0.10.3 one.
- The subsetter's C calls did not change. `createFontSubsetter` now calls the wasm's `_initialize` first, as an
  Emscripten reactor build expects (subset-font does the same).
- `tools/build-symbol-font.js` moves to the 1.x object API (`new hb.Face(new hb.Blob(…))`, loaded with `import()`
  because 1.x is an ES module with a top-level await); the glyph coverage table it writes is unchanged.
- Every bundled text face subsets to the same bytes as on 0.10.3 (35 of 35 faces, sha256-identical), and the PDF,
  editable PowerPoint and player exports of a demo deck are byte-identical. The wasm grows from 634,892 to 683,531
  bytes. The color-emoji build in `lib/fonts/hb/` is our own and stays on 0.10.3.
