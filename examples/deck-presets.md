---
marp: true
palette: indaco
pagination: true
header: "Lattice · Deck presets"
meta: "Deck presets · four looks"
---

<!-- @meta{layout=title} -->

`Classic · the default`

# Deck presets

One word in the front matter sets the backdrop, the alignment, the bar, the rules and the cards together. This is Classic, the house default: centered, no backdrop.

---

<!-- @meta{layout=content} -->

`Preset · what it sets`

## One word sets up to eleven settings

`preset:` picks a named look. Each setting it covers still works on its own, and a key you write wins over the preset.

- What a preset sets
  - The backdrop, heading alignment, brand bar and its edge, card rails, trim, heading rule, eyebrow, card lift and corners.
- What it never touches
  - The theme, color mode, header, footer, logo and language.

---

<!-- @meta{layout=title, class=finish-ledger headline-align-left eyebrow-stroke} -->

`Editorial · preset: editorial`

# A ruled page, set flush left

The ledger backdrop draws a rail down the left edge and faint rules behind the content. Headings align left.

---

<!-- @meta{layout=title, class=finish-strata headline-align-center eyebrow-dot} -->

`Brand-forward · preset: brand`

# The accent, everywhere

Centered, with corner marks over a faint grid. Set the theme accent to a client's color and the whole deck follows it.

---

<!-- @meta{layout=title, class=headline-align-left slide-corners-rounded} -->

`Minimal · preset: minimal`

# Nothing but the content

Flush left, no backdrop, no bar and no heading rule. Rounded slide corners on screen.

---

<!-- @meta{layout=content, class=finish-ledger headline-align-left heading-rule-short eyebrow-stroke trim-spectrum-mono card-lift-on} -->

`Editorial · a content slide`

## Line 3 runs at 94% before the peak even starts

Every other line has at least 15% headroom. Line 3 has six, and the Q4 forecast adds eleven.

- Overtime covers the first four weeks
  - After that the line is the constraint, not labor.

---

<!-- @meta{layout=cards-grid, class=three finish-strata headline-align-center spectrum-solid card-spectrum-solid trim-spectrum-solid heading-rule-accent eyebrow-dot card-lift-on} -->

`Brand-forward · a card slide`

## Three ways to buy back the headroom

- Pre-build
  - Run Line 3 on weekends and stock ahead.
- Re-route
  - Move two SKUs to Line 1.
- Extend
  - Add a second shift for six weeks.

---

<!-- @meta{layout=code} -->

`Preset · overrides`

## A key you write wins over the preset

```yaml
---
palette: indaco
preset: editorial
heading-rule: none      # everything from Editorial except the heading rule
---
```

The Studio shows each preset as a picture of one sample slide, counts your overrides as changes, and offers a Reset.

---

<!-- @meta{layout=content} -->

`Studio · basic and advanced`

## Basic first, Advanced one tap away

- Basic
  - Theme, preset, color mode, size, page numbers and logo in one short list. A slide shows canvas, type scale, clean slide and its note.
- Advanced
  - Every setting, grouped or listed. The "More…" drawers are gone; their rows sit under plain headings.
- Search
  - Always spans every setting, whichever view is open.

---

<!-- @meta{layout=closing} -->

`Deck presets`

## Pick a look, then change only what you need

Start from a preset, and every setting you change afterwards overrides it. Reset takes the deck back to the preset.
