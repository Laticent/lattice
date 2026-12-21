---
marp: true
palette: indaco
pagination: true
header: "Lattice · Accent finishes"
meta: "Accent finishes · spectrum / rule / eyebrow"
spectrum: duo
---

<!-- @meta{layout=title, class=silent} -->

`Finish axis · the accent sub-family`

# Accent finishes

Three baked-in details — the **spectrum** ribbon, the heading **rule**, and the **eyebrow** — are now first-class, selectable finishes. Pick one deck-wide or per slide; every value is palette-blind and defaults to today's render.

---

<!-- @meta{layout=content} -->

`Spectrum · style`

## One selection sets the gradient

The `spectrum:` key picks the gradient identity — the ribbon on the **brand bar**. The bar carries it; the in-content accents stay quiet.

- `on`
  - The default 3-stop rainbow ribbon (omit the key).
- `solid` / `duo` / `mono`
  - A single accent, a two-tone pair, or a quiet tint — this deck runs `duo`.
- `off`
  - Drops the section-edge bar entirely.

---

<!-- @meta{layout=code, class=trim-spectrum-mono} -->

`Spectrum · trim`

## The structure keeps its own style — quiet by default

`trim-spectrum:` sets the style. By default the code strip, table rails and rules stay a quiet accent-tint hairline. This slide runs `mono`: the strip below is a single-hue ramp.

```js
// trim-spectrum: quiet    gives a quiet accent-tint hairline (the default)
//                mono     gives a single-hue accent ramp (this slide)
//                rainbow  solid · duo — the theme's own fills, never the bar's
const styles = ['quiet', 'mono', 'rainbow', 'solid', 'duo'];
```

---

<!-- @meta{layout=content, class=spectrum-left} -->

`Spectrum · placement`

## Move the bar to any edge

The edge word on `spectrum:` places the section-edge ribbon on the top (default), left, right, or bottom — this slide runs it on the **left**. Placement touches only the bar; the structural accents stay put.

---

<!-- @meta{layout=content, class=spectrum-bottom} -->

`Spectrum · placement`

## A bottom rail reads as a baseline

The same edge word on the **bottom** edge. Use `spectrum: off` to drop the bar entirely while keeping the deck's other accents intact.

---

<!-- @meta{layout=content, class=heading-rule-accent} -->

`Heading rule · accent`

## The heading rule is its own finish

The `heading-rule:` key controls the underline beneath a heading: `full`, `short`, an `accent`-colored segment (this slide), or `none`. A short accent rule gives a masthead a signature without shouting.

- Restrained by default
  - `auto` keeps today's full hairline where it already draws.
- Opt into a signature
  - `short` and `accent` are the expressive moves; `none` is the clean slate.

---

<!-- @meta{layout=content, class=eyebrow-dot} -->

`Eyebrow · dot`

## The eyebrow gets a finish

The `eyebrow:` key decorates the mono-caps kicker. This slide leads with a `dot`; `bar`, `arrow`, and `underline` are the other marks — all in the accent color, all tasteful.

---

<!-- @meta{layout=content, class=eyebrow-arrow} -->

`Eyebrow · arrow`

## Same label, a leading chevron

An `arrow` eyebrow points into the title. Pick one treatment deck-wide so every kicker reads as one family — never a ransom note of mixed marks.

---

<!-- @meta{layout=cards-grid, class=card-spectrum-duo} -->

`Spectrum · cards`

## Opt a spectrum rail onto card surfaces

- Deck-wide or per slide
  - `card-spectrum: duo` rails every card. One slide opts in with `card-spectrum-duo`.
- Its own style
  - The rail never copies the bar; this slide pins `duo` to sit beside it.
- Off by default
  - No card gets a rail unless you ask — restraint over a stripe on everything.
- Palette-blind
  - The rail recolors with the palette and `dark` automatically.

---

<!-- @meta{layout=cards-grid, class=card-spectrum-solid} -->

`Spectrum · cards`

## The rail tunes independently of the bar

- Pin any variant
  - `card-spectrum: solid` here, while the bar stays `duo` — all variants are on-brand.
- Its own placement
  - `card-spectrum: top`, `right` or `bottom` moves the rail; `left` is the default.
- Independent axes
  - Style and placement each override per slide without touching the deck bar.
- Same restraint
  - One curated look per deck — the rail is a signature, not a stripe on everything.

---

<!-- @meta{layout=cards-grid, class=with-card-spectrum card-spectrum-top} -->

`Spectrum · cards`

## Rainbow rail, on top

- A pinned rainbow
  - `card-spectrum: rainbow` shows the full palette ribbon even when the bar is quieter.
- Moved to the top edge
  - `card-spectrum: rainbow top` runs the rail across the card's head.
- Boardroom-safe
  - Solid or two-tone fills — no rainbow-alpha hazard in the exported PDF.

---

<!-- @meta{layout=closing} -->

`Accent finishes`

## Deck-wide or per slide — palette-blind, export-safe

Set the feel once in front matter, override a single slide with a class, and every value recolors automatically with the palette.
