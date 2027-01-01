---
marp: true
palette: indaco
size: hd
pagination: true
header: "Feybon · custom logo"
logo: sample:logo-acme-mark.svg
---

<!-- @meta{layout=title, class=silent} -->

# Custom Logo

`Feybon · Discreet brand mark in one line of front matter`

The logo in its own colors, on a small tile in the top-right corner. It reads on light and dark slides without a second file.

---

<!-- @meta{layout=divider, class=light} -->

`How it works`

## The tile fits the logo.

Feybon looks at the logo's colors once. It picks a light or a deep tile, whichever the logo stands out from, in the deck's own palette.

---

<!-- @meta{layout=content} -->

## How it lands in the DOM.

A build-stage rewriter injects an `img` element with class `deck-logo` as the first child of every selected section — same shape Marp uses for `header` and `footer`. CSS positions it absolutely top-right, and the tile is its own background. A real DOM element rather than a `::before` pseudo is what lets the logo compose with `::before`-based chrome like the SVG-mark backgrounds.

```yaml
logo: sample:logo-acme-mark.svg bottom-center accent   # the file, then optional words: placement tile color size scope
```

Build-time only. The directive does not render in the marp-vscode preview pane because the extension does not run the engine's plugins.

---

<!-- @meta{layout=compare-prose} -->

## When to use which style.

- On its tile · default
  - The logo's own colors, on a ground from the deck's palette. Best for almost every logo, and for colors that carry meaning: government insignia, university crests.
- Bare
  - No tile: a faint gray watermark that turns light on dark slides. Best when the logo should be present but quiet. A color word such as `accent` paints it from the palette instead.

---

<!-- @meta{layout=content, class=tint-corner at-tl tint-edge at-right} -->

## Layered gradient background, logo on top.

`tint-corner at-tl` adds a top-left radial glow; `tint-edge at-right` adds a right-edge linear wash; both compose into the section's `background-image` slot. The logo's tile sits on top, and looks the same on every slide of the deck.

---

<!-- @meta{layout=content, class=mark-orbit} -->

## SVG-mark background and logo coexist.

`mark-orbit` draws its concentric-ring accent through `section::before`. Earlier iterations of this feature put the logo on `::before` too — and the two collided. The current implementation injects the logo as a real `img` element, so it sits on a different render layer. Every treatment — `tint-*` or `mark-*` — composes with the logo.

---

<!-- @meta{layout=closing} -->

`Feybon · custom logo`

## One line of front matter. One CSS rule. Every palette.
