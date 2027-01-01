---
marp: true
palette: indaco
pagination: true
header: Brand review
footer: Confidential
logo: feybon bottom-center accent-ink lg
---

<!-- @meta{layout=title} -->

# One line styles the logo

`logo: feybon bottom-center accent-ink lg` seats it, colors it and sizes it. The footer text yields to a bottom-center logo.

---

## Light slide

- The mark takes the blend on a light canvas
- The header and the page number stay where they were

---

<!-- @meta{class=dark} -->

## Dark slide

- The same word resolves against the dark palette
- No per-mode setting to tune

---

<!-- @meta{class=no-logo} -->

## This slide hides it

- `class=no-logo` removes the mark
- The footer text returns, because nothing sits in its band

---

<!-- @meta{class=logo-ink} -->

## One slide, another color

- `class=logo-ink` evicts the deck's color word on this slide only
- Placement and size stay the deck's

---

## Change a word to move the brand

- `top-left` hides the running header
- `bottom-right` hides the page number and the rail
- `title` shows the mark on the cover only

---

<!-- @meta{class=logo-brand} -->

## Original colors, nothing behind them

- `class=logo-brand` keeps the file's own colors
- No tile: a logo with a transparent background stays transparent over the slide

---

<!-- @meta{class=logo-tile} -->

## The tile, on one slide

- `class=logo-tile` puts the logo back on its tile, in its own colors
- It is what every slide gets when the line has no color word: `logo: feybon`
- `class=logo-bare` takes the tile away on one slide
