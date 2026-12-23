---
name: design-color
description: Use when picking colors or checking contrast: the WCAG floors per token tier, paired inks on fills, categorical data colors in fill, mark and ink tiers, and color-blind-safe charts.
---

# Color and contrast

## The floors

| What | Against | Floor |
|---|---|---|
| Any text token (`--text-*`, `--on-*`) | the surface it sits on | 4.5:1 (WCAG AA), in light AND dark |
| Text on the bold accent (`--on-accent` on `--accent`) | — | 4.5:1 like any text, more where the palette allows; no faded tier of it carries text |
| A graphical mark that carries meaning (`--muted-mark`, `--cat-N-edge`) | `--bg` | 3:1 (WCAG 1.4.11) |
| Decoration (borders, hairlines) | — | exempt; it must not carry meaning |

Check each pair on its **worst** surface: a card's text against `--bg-alt`, not only `--bg`.

## The rules

- **Never muted on muted.** Quiet text goes on a full-contrast surface.
- **A soft fill is a wash, not a surface step.** `--accent-soft` may match `--bg` and `--bg-alt`
  (in the indaco starter it measures 1.14:1 or less against both, in light and dark), so a soft element
  can vanish. Give it a `--border` hairline (3:1 on
  `--bg-alt` in both modes) or use the bold `--accent`.
- **Never derive text by opacity.** A 70% tier of a curated ink spends the margin the curation bought.
  Make hierarchy with size and weight.
- **A fill carries its paired ink.** `--accent` → `--on-accent`; `--cat-N-pale` → `--on-cat-pale`.
- **Color is never the only signal.** Pair a hue with a label, icon shape, position or pattern.

## Categorical data colors

Each category has three tiers that flip with the mode:

- **Pale** `--cat-N-pale`: the area behind a category. Pale in light mode, a jewel tone in dark.
  Low contrast against `--bg` on purpose.
- **Edge** `--cat-N-edge`: the stroke, line, dot or wedge. Deep in light, pale in dark. At least 3:1
  against `--bg`, and never equal to its fill.
- **Text** `--cat-N-text`: the hue as small text. 4.5:1 against `--bg` and `--bg-alt`.

Text on a fill uses `--on-cat-pale` (4.5:1 or more). Re-hue a palette by copying a shipped block and
re-checking all three layers in both modes; do not hand-derive tiers. For color-blind viewers ship a
palette that re-maps only the categorical hues (see `design-tokens`).

Sources: `design/theming.md`, `lib/palette/contract.js`, `engineering/decisions/2026-08-11-on-dark-ink-tiers.md`.
