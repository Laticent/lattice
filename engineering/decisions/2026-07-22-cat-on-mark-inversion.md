---
status: shipped
summary: Fixed the categorical corner-tag contrast failure (decision/roadmap/compare-prose deep tags) in 11 of 14 hue palettes, where --cat-on-mark was set to var(--text-heading) — inverted (near-black on the saturated light-mode mark, white on the pale dark-mode mark), rendering ~1.3–2.5:1 against a 4.5 AA bar. Chose the theme-source re-curation over a layout-level tag-background deepen: --cat-on-mark is now light-dark(#FFFFFF, near-black) everywhere, and the 8 chromatic themes' too-light light-mode marks were darkened minimally (hue+chroma-locked OKLCH, max ΔL ~6.5%, ≤0.7° drift) so white clears AA; carbone keeps its vivid marks with a near-black tag ink; onyx/concrete/a11y fixed by the flip alone. Locked by a new --cat-on-mark arm of checkCatContrast. Trade-off: ~33 more categorical-mark CVD collapses, landing entirely in the 8 darkened brand palettes whose marks are hue-only and already CVD-collapse by design (the colorblind-safe path is the a11y-* palettes, not darkened); a ~2% densification of a non-gating diagnostic, semantic signals byte-identical.
---

# `--cat-on-mark` inversion: fix categorical corner-tag contrast at the palette source

**Status:** shipped (#1172). **Area:** theming / accessibility.

## Symptom

The categorical corner tag — `decision` / `roadmap` / `compare-prose` deep tags (the
"THE PICK" pill, the roadmap quarter pills) — renders `--fs-meta`-bold text
(`--cat-on-mark`) on a `--cat-N-mark` background (via `--decision-accent-deep` /
`--phase-accent`, both `= var(--cat-N-mark)`). This is normal-size text → WCAG AA
**4.5:1**. Sampled on the rendered surface, 11 of 14 hue palettes were at **~1.3–2.5:1**.

## Root cause

`--cat-on-mark` was `var(--text-heading)` in the 11 broken palettes. `--text-heading` is
`light-dark(near-black, near-white)` — so on the **light** canvas it puts near-black on the
**saturated** mark, and on the **dark** canvas white on the **pale** mark: both **inverted**.
The three correct palettes (indaco, cuoio, carta) hardcode `light-dark(#FFFFFF, <near-black>)`.

## Why it wasn't a one-line flip

Even *corrected* to `light-dark(#FFFFFF, …)`, white on the **light-mode** mark only reached
**~3.5:1** for 8 chromatic palettes — their marks are curated as *borders* (WCAG 1.4.11 graphical,
3:1 vs canvas), not text backgrounds, so several hues are too light for white at 4.5. carbone
(flat-dark, vivid marks) fared worse (1.6:1). onyx/concrete cleared white/black once flipped.

## Options weighed

1. **Layout fix — deepen only the tag background** (a `--cN-deep` = mark→black). Lowest blast
   radius (3 layouts, marks untouched, zero CVD impact). Restores the latent `--cN-dark` intent.
2. **Re-curate the marks at the palette source** so white clears 4.5 directly. Higher blast radius
   (marks drive kanban stripes, gantt borders, roadmap accents), but keeps "themes are the source
   of truth."
3. **Enlarge the tag text** to the large-text 3:1 bar. Weaker bar, typography/layout churn.

**Chosen: option 2** (owner call — palettes as source of truth), executed with discipline to protect
identity:

- `--cat-on-mark` → `light-dark(#FFFFFF, <palette text-heading near-black>)` in all 11 broken palettes
  (white clears the saturated/dark light-mode mark; the near-black clears the pale dark-mode mark
  at 8–14:1). This alone fixes onyx/concrete (grayscale/low-chroma marks) — and, since the a11y
  palettes `@import 'a11y-base'` which `@import 'onyx'` and forces `color-scheme: light`, they inherit
  onyx's corrected `--cat-on-mark` → white on their dark-gray marks (≥5.49:1) too.
- 8 chromatic themes: **darken only the too-light light-mode marks**, minimally, hue+chroma-locked
  in OKLCH (**max ΔL ~6.5%, ≤0.7° hue drift**) until white clears 4.55. This also *raises*
  mark-vs-canvas edge and fill≠mark collapse — both improve. ~5 of 12 marks per palette change.
- carbone: keep the vivid marks; set `--cat-on-mark` to a near-black (`#0A0A0A`), clearing them at
  5.0–10:1. Darkening carbone's marks would need ~28% ΔL and destroy the palette's vivid identity.

## Trade-off (accepted, documented)

Darkening the 8 chromatic themes' marks adds **~33 categorical-mark CVD collapses** (`cvd-audit`
1470→1503). Be precise about *where* they land and why it's tolerable — the trio (Munger) rightly caught
an earlier draft that hand-waved "texture carries it":

- The 8 darkened palettes are **brand** palettes and declare **zero** `--cat-N-texture` tokens. Their only
  categorical channel is mark hue, and 12 hues already exceed the ~6–8 distinguishable under dichromacy —
  so those marks were **CVD-collapsing by design before this change** (25–31 collapses/theme). The
  `--cat-N-texture` mitigation lives in the dedicated `a11y-*` palettes (and onyx/concrete) — which are the
  colorblind-safe path and were **not** darkened (flip-only).
- So the +33 is a ~2% densification of an *already-failing*, **non-gating** (`--strict`-opt-in) diagnostic,
  on palettes that were never CVD-distinct by mark hue in the first place. It is not a new regression on a
  colorblind-safe surface, and the **semantic** pass/warn/fail signals are byte-identical.

The genuinely lower-CVD-cost path was Option 1 (deepen only the tag background, marks untouched → zero CVD
delta). It was passed over for the theme-source re-curation (owner call, "themes are source of truth"); the
mark identity is preserved either way (ΔL ≤6.5%, hue-locked), and the only incremental cost of this path is
the CVD densification above.

## Gate

`checkCatContrast` (`tools/check-ownership.js`, run in `build:check`) gained a `--cat-on-mark`
vs `--cat-N-mark` ≥ 4.5:1 arm (n=1..12, both modes, fails-closed) — proven to catch a reverted
inversion. a11y palettes stay outside `checkCatContrast`'s sanctioned scope (grayscale/texture),
but were verified to clear via the onyx inheritance.

## Verified

Numerically (all 14 hue palettes clear AA both modes), on the rendered surface (decision tags sampled
4.55–12.63:1 across every fix category incl. a11y), and visually (decision / roadmap / gantt / kanban
in ardesia + carbone — tags legible, marks stay rich, carbone's vivid identity intact).

The re-curation targets 4.55 (a hair over the 4.5 bar) for the darkened set; the true *global* tag-on-mark
floor across all 14 hue palettes is **4.53** (indaco and carta, light mode) — both pre-existing, already-correct
palettes this change does not touch.
