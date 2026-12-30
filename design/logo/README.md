# Feybon brand mark — "Spectrum Cell"

A crystallographic **unit cell** (the structure) whose nodes are lit by the
brand **spectrum ribbon**, swept left→right and anchored by a single gold
core. The rule the whole mark obeys: **structure is ink, color is signal.**

- The **bonds** are navy ink — the cell's skeleton. They never carry color.
- The **nodes** carry the spectrum, in palette order (cool → warm), so the
  color reads as *Feybon's own `--spectrum`* rather than decoration.
- One **gold core** is the focal "atom" and the brand anchor.

## Files

| File | What | Use |
| --- | --- | --- |
| `feybon-mark.svg` | Full mark, **light+dark adaptive** (one file) | Anywhere ≥28px |
| `feybon-mark-min.svg` | Simplified mark (diamond + 5 nodes), adaptive | Favicon / app icon, ≤24px |
| `feybon-lockup.svg` | Mark + wordmark, dark text | On light surfaces |
| `feybon-lockup-dark.svg` | Mark + wordmark, light text | On dark surfaces |
| `generate.py` | Source of truth — regenerates all four | `python3 generate.py` |

Web copies live in `docs/public/` (`favicon.svg`, `feybon-mark*.svg`,
`feybon-lockup*.svg`). The browser-tab favicon is `favicon.svg`, which follows the
visitor's system. The symbol in the site's header, menu and footers is
`docs/src/components/site/BrandMark.tsx`, drawn inline so that it follows the site's own
light or dark setting. (The former PNG logo
— a 512² raster downscaled to a ~30px header logo, ~20× the bytes of the vector
and unable to palette — was retired.)

## Palette (brand axis)

| Token | Hex | Role |
| --- | --- | --- |
| Indaco navy | `#003D66` | bonds (light) |
| Bright navy | `#4FA8DA` | bonds (dark) |
| Gold | `#C8A040` / ring `#7A5A10` | core |
| Spectrum | `#5B86B8 #7B72C0 #A8628A #C45D5D #D08C42 #B8A032` | nodes (cuoio ribbon) |
| Halo | cream `#FAF7F2` / dark `#15110D` | node separation, flips with scheme |

## Rules

- **Clear space:** keep padding of at least one node-diameter on all sides.
- **Minimum size:** full mark to ~28px; below that use `feybon-mark-min.svg`.
- **Dark mode:** the SVGs handle it via `@media (prefers-color-scheme: dark)` —
  bonds brighten, halos darken. Don't hand-recolour; ship the adaptive file.
- **Symbol beside the name:** the middle of the symbol sits on the middle of the
  capital F, not on the tail of the y. It stands as far above the F as below the
  baseline (62 units tall where the F is 49), and two outer dots of space part them.
- **Name:** an outline of Fraunces 600, letter-spacing −1, so it looks the same
  without the font. `source/outline-wordmark.py` draws it.
- **Don't:** recolour the nodes off-spectrum, put color on the bonds, squish
  the aspect ratio, or add effects (shadows/gradients on the nodes).

Regenerate after any change: `python3 design/logo/generate.py`.
