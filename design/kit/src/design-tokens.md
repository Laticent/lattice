---
name: design-tokens
description: Use when setting up or extending a design system's tokens on any medium: role-based names, palette-blind components, light and dark as one token, paired inks, and color-vision palettes.
---

# Tokens: roles, not values

<!-- kit:counterexamples --gray-700 --blue --dark-bg --blue-500 -->

## The rules

- **Name the role, never the value.** `--text-body`, not `--gray-700`; `--accent`, not `--blue`. A name
  that says a hue or a mode (`--dark-bg`, `--blue-500`) is wrong the day the palette changes.
- **Components are palette-blind.** A component reads only roles. Only a theme holds values, so a new
  palette, dark mode or a color-vision palette needs no component edits.
- **A theme supplies every token.** Ship the contract below and test every theme against it.
- **Light and dark are one token with two values**, not two tokens. The medium picks the value
  (on the web, `light-dark()`: see `web-tokens`).
- **Every fill has a paired ink.** Text on `--accent` uses `--on-accent`, never a fixed white: a pale
  accent in dark mode turns white text invisible. Text on `--accent-soft` uses `--on-accent-soft`.
- **Text and decoration are different tokens.** `--text-muted` is quiet text and still clears 4.5:1.
  `--muted-mark` is for rules, hairlines and grid lines: the 3:1 graphical floor, never for text.
- **Color-vision palettes swap the categorical hues only.** Surfaces, ink and signals keep their
  contrast guarantee. Even so, color is never the only signal.
- **Status has its own tokens.** `--pass`, `--fail`, `--warn` and their `-bg` tints.
- **Size, space and depth are tokens too**: type roles (`design-type`), a spacing scale and named
  depth planes (`design-space`).

## The role contract

| Role | Tokens |
|---|---|
| Surfaces | `--bg` canvas · `--bg-alt` card, alternate row · `--surface-inverse` dark panel · `--border` hairline |
| Ink | `--text-heading` · `--text-body` · `--text-secondary` · `--text-muted` · `--text-label` · `--text-display` (on dark) |
| Decoration | `--muted-mark` |
| Accent | `--accent` · `--on-accent` · `--accent-soft` · `--on-accent-soft` · `--accent-soft-body` |
| Signals | `--pass` · `--fail` · `--warn` · `--pass-bg` · `--fail-bg` · `--warn-bg` |
| Categories | `--cat-N-fill` · `--cat-N-mark` · `--cat-N-ink` · `--cat-on-fill` · `--cat-on-mark` (see `design-color`) |

Lattice ships four color-vision palettes as variants of one palette: deuteranopia and protanopia
(red-green), tritanopia (blue-yellow) and achromatopsia (separates series by lightness alone).

Sources: `design/theming.md`, `lib/base/base.tokens.css`, `themes/indaco/indaco.css`,
`engineering/decisions/2026-06-11-universal-token-system.md`.
