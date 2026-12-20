---
palette: indaco
size: 16:9
pagination: true
header: "Lattice · Reader views"
lenses:
  board: { label: For the board, base: all, approved: "sha256v2:90ed1e0f72cebf7e7046d57c528fc46920335c3a6e880be62951a7ea02877e04" }
---

<!-- @meta{layout=title} -->

# Send the board only its slides.

`Lattice · Feature deck`

One approved view leaves as its own file, and the other slides stay home.

---

## A view in the Studio hides slides; a sent file must leave them out

- In the Studio and the player, a view hides slides the reader skips
- A file you send still holds every hidden slide
- `--lens board` writes a file with only the view's slides in it
- The view must be approved, and unchanged since

---

<!-- @meta{lens=-board, class=dark, carry} -->

## Backstage: the rehearsal plan

- Who presents which section, and in what order
- The two numbers we still need to confirm
- This slide stays out of the board's file

---

<!-- @meta{lens=-board} -->

## Backstage: questions we expect

- Why the second quarter dipped
- What the hiring pause saves
- This slide stays out of the board's file too

---

<!-- @meta{layout=kpi} -->

## Where the quarter landed against plan.

1. $26M
   - Revenue
   - target $24M, ahead of plan
2. 44%
   - Gross margin
   - target 42%
3. 118%
   - Net revenue retention
   - up from 112%

---

## This dark canvas came from a slide the board never sees

- A `carry` setting on a left-out slide still reaches the slides after it
- So this slide reads the same in the full deck and in the board's file
- A link definition a kept slide uses is kept the same way
- Speaker notes and say lines stay home unless you ask for them

<!-- @note{Mention that the CLI refuses a view whose CSS selects slides by position.} -->

---

<!-- @meta{layout=closing} -->

## Approve the view, then send it.

`lattice deck.md board.pdf --lens board`
