---
theme: indaco
size: 16:9
pagination: true
header: "Lattice · Reader views"
lenses:
  board: { label: For the board, base: all }
---

<style>
section:nth-of-type(5) ul::after { content: "Internal draft · numbers unaudited"; display: block; padding-top: 1em; color: var(--text-muted); font-style: italic; }
</style>

<!-- @meta{layout=title} -->

# Approve a view with its style differences shown.

`Lattice · Feature deck`

A sent view drops slides. Check styles shows what that changes before you approve.

---

## A sent view drops slides, and CSS that counts slides counts again

- `section:nth-of-type(5)` means the fifth slide of whatever file it is in
- Leave two slides out and a different slide is fifth, or none is
- A mark can vanish and a hidden sentence can show (#2053)
- The text and markup of every kept slide stay the same, so only a browser sees it

---

<!-- @meta{lens=-board} -->

## Backstage: the rehearsal plan

- Who presents which section, and in what order
- This slide stays out of the board's file

---

<!-- @meta{lens=-board} -->

## Backstage: questions we expect

- Why the second quarter dipped
- This slide stays out of the board's file too

---

## Where the quarter landed against plan

- Revenue $26M against a $24M target
- Gross margin 44% against 42%
- The deck's style block marks the fifth slide as an internal draft
- Drop the two backstage slides and this one is third, so the mark no longer finds it

---

## Check styles lists each difference before you approve

- Open the view in the Lenses panel and choose Check styles
- Each slide that looks different once the others are dropped is listed, with what changed
- Approve records exactly those differences in the view's `styles:`
- `--lens board` then exports when it finds exactly those, and refuses any other

---

## Select a slide by a class, and the difference goes

- Put a class on the slide: `<!-- @meta{class=draft} -->`
- Write the rule for it: `section.draft h2::after { … }`
- The class travels with the slide into every view
- Check styles then finds nothing, and Approve records nothing

---

## Approve what you were shown, and send it

- Check styles, preview, then approve
- An edit after the check clears it, so you check again
- `lattice deck.md board.pdf --lens board` writes the file
