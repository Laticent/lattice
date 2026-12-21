---
marp: true
pagination: true
header: "Lattice · one default palette (#1895)"
---

<!-- @meta{layout=title} -->

# One default palette: cuoio

`Theming · Release 1.0`

This deck names no palette, so every surface renders it in the default.

---

<!-- @meta{layout=content, footer=What changed} -->

`The fix`

## A deck with no palette now looks the same on every path.

The command line and the Marp and Studio exports fell back to indaco, while the Playground and the default stylesheet used cuoio. One declaration now sets the default, and every fallback reads it.

- Command line, PDF and PowerPoint: cuoio.
- Studio and Playground: cuoio.
- A deck that names `palette: indaco` still renders in indaco.
