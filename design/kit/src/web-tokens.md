---
name: web-tokens
description: Use when putting design tokens into a web app: CSS custom properties, light and dark with color-scheme and light-dark(), the starter tokens.css, and no color literals in components.
---

# Web tokens: custom properties

The web adapter for `design-tokens`.

## The rules

- **Every token is a CSS custom property on `:root`.** Components read `var(--text-body)`, never a
  hex, `rgb()` or named color. Only the theme file holds values.
- **Light and dark are one declaration**: `--text-body: light-dark(#1C2B3D, #D6E0EB);`. Set
  `color-scheme` on `:root`: `light dark` follows the OS, `light` or `dark` pins it. No `.dark` class
  that rewrites every token, no second stylesheet.
- **A user toggle sets `color-scheme`**, not a class tree: `:root[data-theme="dark"] { color-scheme: dark }`.
  It declares nothing else. Never redeclare the tokens under `@media (prefers-color-scheme: dark)` or
  `[data-theme]`: `color-scheme` alone flips every `light-dark()`, so a second token set is a second
  copy to drift.
- **A fill and its ink travel together**: `background: var(--accent); color: var(--on-accent);`.
- **Theme by swapping one file.** A new palette redefines the color tokens; components do not change.
- **Gate it.** A lint rule or test that fails on a color literal in component CSS keeps the rule true.

## Start here

This kit ships `tokens.css`: the full color contract with the indaco palette (light and dark), the
fluid type roles (`web-type`), the spacing, radius and shadow tokens and the z-index planes
(`web-layout`). Copy it. To re-hue, give every color token its own light and dark value. The
`--brand-*` inputs reach only a few tokens: `--brand-accent` feeds light `--accent` (and through it
light `--on-accent-soft`) and light `--text-label`; `--brand-canvas` feeds `--bg-inverse` and dark
`--on-accent`; `--brand-bright` and `--brand-alt` feed nothing here. Changing them alone leaves the
canvas, the body text and the twelve categories as they were. Then re-check every text pair at 4.5:1
in both modes (`design-color`), the accent pairs first.

```css
@import "tokens.css";
.card { background: var(--bg-alt); color: var(--text-body); border: 1px solid var(--border); }
.button-primary { background: var(--accent); color: var(--on-accent); }
```

Sources: `design/theming.md`, `palettes/indaco/indaco.css`.
