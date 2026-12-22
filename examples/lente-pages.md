---
size: portrait
pagination: true
---

<!-- @meta{layout=title, class=silent} -->

# Count the pages before you export.

`Lattice · Feature deck`

The Studio counts what the PDF will print, and says when a render can add more.

---

<!-- @meta{layout=cards-grid} -->

## Three things set the page count.

- Slides
  - Each shown slide prints at least one page.
- Panes
  - Two panes split into two pages on a tall deck.
- Hidden slides
  - A hidden slide stays in the deck and takes no page.

---

<!-- @meta{hide} -->

## Backup: the old count

The chip used to count written slides, so it said 4 where the PDF printed 5.

---

`Pipeline review · Q3`

## EMEA carried the quarter while APAC held flat.

<!-- @meta{layout=columns, class=ratio-35-65} -->
<!-- @meta{pane=list, title=Findings by region} -->

- EMEA closed three late deals
- APAC renewals slipped

<!-- @meta{pane=table, title=Pipeline by region} -->

| Region | Q2 | Q3 |
|---|---|---|
| EMEA | 4.1 | 5.3 |
| APAC | 2.8 | 2.8 |

---

## The count is a floor, and the chip says so.

- A slide too long for its page splits when it renders
- So the chip reads "5 pages, more if a slide overflows"
- Present steps through every slide and every pane
