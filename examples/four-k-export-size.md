---
marp: true
size: 4k
palette: indaco
pagination: true
header: "Export canvas · a 4K deck stays 4K"
terms:
  HD: { pronounce: aitch dee }
---

<!-- @meta{layout=title} -->

# A 4K deck now exports at 4K.

`Lattice CLI · export canvas`

A plain `lattice deck.md deck.pdf` keeps the deck's size; `--size hd` shrinks the file.

---

<!-- @meta{layout=kpi} -->

## Hairlines keep their 4K weight in the PDF.

1. 2880 × 1620
   - PDF page size, in points
   - the deck's own 4K
2. 1×
   - Line weight against the goldens
   - was 3× at HD
3. 1.6×
   - Typical 4K PDF size over HD
   - ask for HD to go down
