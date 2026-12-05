---
"@laticent/lattice": major
---

The theme contract now requires twelve category colors and both color ramps, and checks their contrast.

- **Breaking for a theme outside the repo:** a self-contained theme must now declare `--chart-cat9` to `--chart-cat12` and the two five-step ramps with their inks (`--seq-1` … `--seq-5`, `--on-seq-1` … `--on-seq-5`, `--div-1` … `--div-5`, `--on-div-1` … `--on-div-5`). The theme check reports each one a theme lacks as `token-missing`. Every shipped theme and every theme the Studio generates already declares them, and every engine read keeps its fallback, so an older theme still renders.
- **Two contrast rules, checked:** each strong category color (`--chart-catN`) stands 3:1 off the page and carries `--on-mark` at 4.5:1 (`contrast-strong`); `--cat-on-fill` reads at 4.5:1 on each pale category color, and each ramp step carries its ink at 4.5:1 (`contrast-ink`). The check runs on every pair a theme declares a token of; a composing theme's override is measured against the color it inherits when the host hands over the parent theme. A core color declared inside an at-rule is a `contrast-conditional` error, and one under another selector or in a nested rule a `contrast-scoped` error. A value the check cannot measure, such as a see-through color or `color-mix()`, is a `contrast-unmeasured` warning.
- **The theme checks read more of CSS.** The Studio's contrast meter and the theme check now measure `rgb()`, `hsl()`, named colors and in-gamut `oklch()`, not only hex, and read an escaped token name (`--chart-cat\31`) as the name a browser sees.

The Studio shows these findings on a hand-edited theme; an import is still refused only for what reaches off the device.

Spec: `spec/THEME-1.0.md` §4.1, §4.3 and §7, with new shared cases in `spec/conformance/theme/`. Design: `engineering/decisions/2026-11-27-token-system-1-0.md` §8.2 (T7).
