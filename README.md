# Renders for #4316 (never merged)

examples/divider-light-sections.md, rendered with this repo's own build (`npm run look`).

- before/ — main 8b3ebca
- after/ — fix/divider-light-sections e6e5dbb

Each has a light and a dark PDF and a contact sheet per mode.

## Rework (edeb30f + 3c4b343): divider gallery text only

The engine renders all 531 tracked decks byte-identically. The only rendered change is the divider gallery text, slides 4 and 6, light and dark:

- rework-gallery/compare-p4-p6.png — before (left, fe5ab22) and after (right), light then dark
- rework-gallery/{before,after}/ — the full gallery PDFs and the two pages as PNG

The first-direction renders above (before/, after/) are superseded.
