---
"@laticent/lattice": patch
---

The word "backdrop" is gone from the docs, the Studio and the code. Each use now names what it meant.

- **Foundry and `finish-override:`.** A finish's strength, clearance and spotlight group is now `restraint:` (the
  Foundry panel says "Restraint"). A finish saved or a deck written before this still says `backdrop:` there; it is
  read once as `restraint:` and saved back under the new name.
- **Docs and help text** say "finish" or "finish layer" for what is painted behind a slide, and "background" for the
  colour behind text when contrast is measured.
- **PDF report (`LATTICE_PDF_REPORT`).** The reasons a finish layer stays in the photo are named `finish-layer-*`,
  and the drawn count is `finishLayers`.
- **The Settings search** still finds the finish when you type "backdrop".
