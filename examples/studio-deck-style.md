---
palette: indaco
size: 16:9
pagination: true
header: "Lattice · Deck style in the Studio"
style: |
  section h2 {
    letter-spacing: -0.01em;
  }
  section:nth-of-type(4) h2 {
    color: var(--accent);
  }
  section:last-of-type h2 {
    color: var(--pass);
  }
---

<!-- @meta{layout=title} -->

# The Studio shows your deck's style.

`Lattice · Feature deck`

The front matter's `style:` now looks the same in the Studio as in the export.

---

## This deck's `style:` sets three things

- Tighter heading tracking on every slide
- A heading color for the fourth slide as written
- A heading color for the last slide

---

<!-- @meta{hide} -->

## Backstage: the rehearsal plan

- Hidden from Present and from every export
- It keeps its place, so the next slide is still the fourth

---

## This is the fourth slide as written

- `section:nth-of-type(4)` colors this heading in the palette's accent
- The Studio preview, Present and every export pick the same slide
- A lens that leaves slides out keeps this look on this slide

---

## The last slide takes the other rule

- `section:last-of-type` colors this heading green
- An HTML `<style>` tag inside a slide still does nothing in the Studio
- Put deck CSS in the front matter's `style:`, where every surface reads it
