---
marp: true
palette: indaco
pagination: true
footer: "Lattice · Player controls"
---

<!-- @meta{layout=title} -->

# The player wears the Studio's controls.

`Lattice · Feature deck`

Buttons, the view switch and the toolbar read one shared control layer.

<!-- @note{The bar's buttons, focus ring and toolbar come from lib/ui, the same file the Studio reads.} -->

---

## One source, two hosts

- The Studio reads the tokens through its Tailwind theme.
- The exported player embeds the same values, inlined at build time.
- A gate fails when either side writes a value the layer owns.

<!-- @note{Press n to open these notes: the notes button takes the pressed fill.} -->

---

## Drift fails a check, not a viewer

- A side-by-side render compares each control, light and dark.
- A Radix bump that renames a state attribute turns that check red.
- The attributes our styles read are listed in lib/ui/README.md.
