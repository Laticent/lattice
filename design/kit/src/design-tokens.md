---
name: design-tokens
description: Use when setting up or extending a web app's design tokens: role-based names, palette-blind components, light and dark through light-dark(), color-vision palettes, and the starter tokens.css.
---

# Tokens: roles, not values

<!-- kit:counterexamples --gray-700 --blue --dark-bg --blue-500 -->

## The rules

- **Name the role, never the value.** `--text-body`, not `--gray-700`; `--accent`, not `--blue`. A name
  that says a hue or a mode (`--dark-bg`, `--blue-500`) is wrong the day the palette changes.
- **Components are palette-blind.** Component CSS reads only `var(--token)`. No hex, `rgb()` or
  named color in a component file. Only a theme file holds values.
- **A theme supplies every token.** A missing token falls through to nothing, which makes gaps
  obvious. Ship a contract (the list below) and test every theme against it.
- **Light and dark are one token.** Write `--text-body: light-dark(#1C2B3D, #D6E0EB)` and set
  `color-scheme` on the root (`light`, `dark`, or `light dark` to follow the OS). No `.dark` class
  surgery, no second stylesheet.
- **Every fill has a paired ink.** Text on `--accent` uses `--on-accent`, never `#fff`: a pale accent
  in dark mode turns white text invisible. Text on `--accent-soft` uses `--on-accent-soft`.
- **Text and decoration are different tokens.** `--text-muted` is quiet text and still clears 4.5:1.
  `--muted-mark` is for rules, hairlines and grid lines: the 3:1 graphical floor, never for text.
- **Color-vision palettes swap the categorical hues only.** Surfaces, ink and signals keep their
  contrast guarantee, so any screen works under any palette with no edits.
- **Status has its own tokens.** `--pass`, `--fail`, `--warn` and their `-bg` alpha tints, so a badge's
  ground follows the surface it sits on.

## The role contract

| Role | Tokens |
|---|---|
| Surfaces | `--bg` canvas · `--bg-alt` card, alternate row · `--surface-inverse` dark panel · `--border` hairline |
| Ink | `--text-heading` · `--text-body` · `--text-secondary` · `--text-muted` · `--text-label` · `--text-display` (on dark) |
| Decoration | `--muted-mark` |
| Accent | `--accent` · `--on-accent` · `--accent-soft` · `--on-accent-soft` · `--accent-soft-body` |
| Signals | `--pass` · `--fail` · `--warn` · `--pass-bg` · `--fail-bg` · `--warn-bg` |
| Categories | `--cat-N-fill` · `--cat-N-mark` · `--cat-N-ink` · `--cat-on-fill` · `--cat-on-mark` (see `design-color`) |

## Starter

This kit ships `tokens.css`: the full role contract with the indaco palette's values, light and
dark. Copy it, re-hue the `--brand-*` and `--scheme-dark-*` inputs, and re-check contrast.

Lattice ships four color-vision palettes, as named variants of one palette: deuteranopia and
protanopia (red-green), tritanopia (blue-yellow) and achromatopsia (separates series by lightness
alone). Even so, color is never the only signal: pair hue with a label, shape or position.

Sources: `design/theming.md`, `lib/base/base.tokens.css`, `themes/indaco/indaco.css`,
`engineering/decisions/2026-06-11-universal-token-system.md`.
