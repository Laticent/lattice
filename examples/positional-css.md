---
theme: indaco
size: 16:9
pagination: true
header: "Lattice · Positional CSS"
style: |
  section:nth-of-type(4) h2 {
    color: var(--accent);
  }
---

<!-- @meta{layout=title} -->

# Pick a slide by its place.

`Lattice · Feature deck`

Your CSS can name the third slide, and every export agrees on which one it is.

---

<style>
section:last-of-type h2 {
  color: var(--pass);
}
</style>

## Two rules in this deck pick a slide by where it sits

- The front matter's `style:` marks the fourth slide as written
- A `<style>` block on this slide marks the last slide
- The third slide is hidden, and it still counts
- Each rule lands on its slide in HTML, PDF, PNG and PowerPoint

---

<!-- @meta{hide} -->

## Backstage: the rehearsal plan

- Not shown in Present or in any export
- It keeps its place in the deck, so the slide after it is the fourth

---

## This is the fourth slide as written

- `section:nth-of-type(4)` colors this heading in the accent
- The PDF prints it as page 3, because the hidden slide leaves the file
- Before, the PDF and HTML marked the slide after this one, and the PNG marked none

---

## The last slide takes the other rule

- `section:last-of-type` colors this heading green in every export
- To style one particular slide anywhere, give it a class instead
- `<!-- @meta{class=hushed} -->` with `section.hushed` never depends on its place
