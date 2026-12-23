---
palette: indaco
size: 16:9
pagination: true
header: "Lattice · A view keeps its places"
style: |
  section:nth-of-type(4) h2 {
    color: var(--accent);
  }
  section:last-of-type h2 {
    color: var(--pass);
  }
lenses:
  board: { label: For the board, base: all, approved: "sha256v2:311d9d1ece77525f484aeef9e730229d5dacf9b41604d2673c5d4ea9debe580d" }
---

<!-- @meta{layout=title} -->

# A reader view keeps each slide's place.

`Lattice · Feature deck`

The board's view drops two slides, and the CSS still finds the slides it named.

---

<!-- @meta{lens=-board} -->

## The full deck has five slides; the board sees three

- This slide and the next stay home: the board view leaves them out
- The front matter's `style:` names the fourth slide and the last
- In the board's file the fourth slide is the second page
- A rule names a slide by its place in the deck as written

---

<!-- @meta{lens=-board} -->

## Backstage: the rehearsal plan

- Left out of the board view
- It keeps its place in the full deck, so the slide after it is the fourth

---

## This is the fourth slide as written

- `section:nth-of-type(4)` colors this heading in the accent
- The board's file shows it second, and the heading keeps its color
- Before, the board's export refused, because the rule found no fourth slide

---

## The last slide takes the other rule

- `section:last-of-type` colors this heading green in the full deck and in the view
- A rule that picks a slide by its neighbor, `section + section`, still refuses
- To style one particular slide anywhere, give it a class instead
