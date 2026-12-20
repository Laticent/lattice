---
marp: true
palette: indaco
pagination: true
header: "Lattice · divider"
---

<!-- @meta{title, class=silent} -->

# divider

`Anchor · Divider · Prose`

Section boundary slide. Dark canvas with a single heading.

---

<!-- @meta{divider, class=silent, footer=Default · divider} -->

`divider · Section 03`

## A divider gives the deck a place to breathe.


---

<!-- @meta{divider, class=silent numbered, footer="numbered · divider numbered — Masthead — the running section number over a hairline, top-left."} -->

`divider numbered`

## The stamp counts this divider for you.


---

<!-- @meta{divider, class=light, footer="light · divider light — Bright canvas, sentence-length heading; still a section start."} -->

`divider light`

## The light divider opens its section on the bright canvas.


---

<!-- @meta{divider, class=qr, footer="qr · divider qr — The payload bullet becomes a code."} -->

`divider qr`

## The payload bullet becomes a scannable code.

- https://laticent.io/components/divider
- Scan for the divider's docs `caption`


---

<!-- @meta{cards-grid, class=three claim-hero, footer=Anti-patterns · divider} -->

## When NOT to reach for divider.

- More than five per deck
  - Each divider is a hard context switch. Too many dilutes the signal and slows the audience. Group related content under fewer sections instead.
- Section title that doesn't earn a section
  - If the next few slides aren't one unit, don't use a divider at all: every divider, light or dark, opens a section that the rail, the agenda and the numbers count. Put the heading on a content slide instead.
- Header or footer overrides
  - Don't blank them with an empty `header=""` or `footer=""` in the record. A divider keeps the deck's header and footer; drop one with `no-header` / `no-footer`, or all with `silent`.

---

<!-- @meta{closing, class=silent index} -->

## See also.

`Related components`

- `title` — opens the deck — same dark-bookend chrome
- `closing` — closes the deck — completes the bookend trio
