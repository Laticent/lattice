---
marp: true
pagination: true
header: "Lattice · dark images from the command line"
---

<!-- @meta{layout=title} -->

# Dark images on request

`Export · Release 1.0`

Render this deck with `--image-mode dark` to get dark slides.

---

<!-- @meta{layout=content, footer=What changed} -->

`The fix`

## The image mode now reaches every image you export.

Image sets honored the flag, but loose PNGs rendered light without a word. A dark image now looks exactly like a deck that says it is dark.

- `out.png --image-mode dark`: dark slides.
- `out.zip --image-mode dark`: the same slides, zipped.
- `out.pdf --image-mode dark`: a warning to set `color-mode:` instead.
