---
status: shipped
summary: The Studio live preview flashed a blank card while there was no slide to paint yet (cold boot, reload, the post-hydration gap while the ~505KB engine loads). We fill that "no slide yet" moment with a screen-only animated finish — Nacre — picked via the design-competition workflow and several rounds of user art direction, scored 9.3 against three pure-CSS alternatives (metaballs, oil-slick, @property-mesh). Nacre breaks the three ceilings that capped the others at ~7.5 — Performance (blur+hue-rotate are STATIC filters rasterized once; only transform:rotate animates, so the compositor spins cached bitmaps with no per-frame re-blur), fake iridescence (three co-present hues counter-rotate for spatially-varying nacre, not a global hue-swing), and dead spots (continuous rotation never stops). SHIPPED as an opt-in DeckPreview `loader` prop enabled only on the Studio's shared preview; palette-blind off the docs-root --accent/--bg tokens; screen→multiply blend flip keeps it visible on light grounds; prefers-reduced-motion freezes it. Preview-only — exported bytes unchanged. Verified in the real built Studio (dark+light indaco). TRACKED FOLLOW-UPS: iOS on-device perf sign-off (UNVERIFIED per HARD RULE #23 — the perf argument is reasoning about compositing, not a device measurement) and a pre-hydration instant-shell nacre variant for the returning-no-match blank. UPDATE 2026-10-19: the "rasterized once" performance claim was wrong (Chromium re-runs a moving layer's filter every frame) and stalled 4K desktops; Nacre now carries no filter, and the Underpainting's brushwork slides by transform on a runtime-added span instead of repainting.
---

# Nacre preview loader — a living "no slide yet" atmosphere for the Studio

**Date:** 2026-07-20 · **Status:** SHIPPED (live-preview integration). Instant-shell
integration + real-device perf sign-off are the tracked fast-follows below.

## Problem

The Studio live preview shows a **blank card** while there is no slide to paint yet —
cold boot, reload, the first render after hydration. The returning-visitor snapshot
replay (`docs/src/playground/snapshot-cache.js`, hardened 2026-07-20) covers users whose
last slide can be replayed pre-hydration, but the *genuinely empty* moments — a first-ever
visit, a returning user whose snapshot doesn't match, the post-hydration gap while the
~505KB engine bundle loads and renders — still flash blank. On a slow phone that gap is
seconds long. We wanted that unavoidable moment to be **beautiful and on-brand** instead of
dead space.

## What we chose

A **screen-only animated "finish"** in the preview pane. Finishes (`lib/base/base.finish.css`)
are deliberately static because they must export clean to PDF — but the preview pane never
exports, so it is free to animate. This is NOT a change to the finish system; it borrows the
finish *look* on a new screen-only surface.

The design was picked via the `design-competition` workflow (5 tracks) → the user narrowed to
a continuously-animated loader ("the moving finish IS the skeleton") → then several rounds of
art direction landed on **Nacre**, scored 9.3 against three alternatives (metaballs, oil-slick,
@property-mesh; see the scored artifact in the session).

## The technique — why Nacre beat the others

Three earlier pure-CSS approaches all capped at ~7.5, held back by the SAME three ceilings:

1. **Performance.** They animated *under* a live `filter: blur()` (and some `scale()`), which
   forces a full re-rasterization every frame — the one thing you can't afford while the page
   is hydrating.
2. **Fake iridescence.** A *global* `hue-rotate` swings every pixel's hue together — reads as
   "the color is changing," not nacre. Real iridescence is spatially varying.
3. **Dead spots.** `ease-in-out alternate` slows to a near-stop at each end — looks frozen in a
   2-second window.

**Nacre breaks all three at once.** Three layers, each a set of soft accent blobs, each carrying
a *different* hue (accent, +34°, −28° via a **static** `hue-rotate` filter), **counter-rotate**
at distinct, offset speeds (9s / 12s / 15s — their cycles realign only every 180s, far beyond any
load window, so the motion never visibly repeats):

- `blur` + `hue-rotate` are static filters → **rasterized once per layer**; only `transform:
  rotate` animates, so the compositor spins **cached bitmaps** with no per-frame re-blur and no
  scale. Cheap enough to run during hydration. (Performance 5 → 9.)
- Three co-present hues whose overlaps continuously remix → **genuine spatially-varying
  iridescence** (nacre), not a global swing. (Iridescence 6 → 9.)
- Continuous rotation **never stops** → always reads alive in the ~2s window. (No dead spot.)

Palette-blind: every color is `color-mix()` of the docs-root `--accent` / `--bg` tokens (set per
`html[data-palette][data-mode]` before first paint), so it auto-matches all palettes + dark/light.
Light mode flips the layer blend `screen → multiply` so the cloud darkens the bright sky instead of
washing out to white. `prefers-reduced-motion` freezes it to a calm static nacre.

## Integration

- **CSS:** `docs/src/styles/nacre-loader.css` (`.nacre-loader` + BEM parts).
- **Live preview:** `DeckPreview` gains an opt-in `loader` prop. When set, it mounts the nacre as a
  single stable child *behind* the imperatively-appended `iframe.live`; the engine appends the iframe
  after it, so the opaque slide paints on top and covers it. On the first successful paint the loader
  flips to `is-done` — a 0.5s opacity fade **and** `animation: none` to stop the GPU work the instant
  the slide takes over. Enabled only on the Studio's shared preview (`StudioShell.tsx`); landing /
  showcase hosts render a known static sample and opt out.

Verified in the real built Studio (headless Chromium, dark + light indaco): the loader renders with
the live tokens and the fade/freeze hand-off fires on first paint.

## Honest gaps (tracked)

- **iOS is UNVERIFIED (HARD RULE #23).** The perf argument (transform-only over cached bitmaps) is
  reasoning about how compositing works, not a measurement on a real iPhone during real hydration.
  Confirming it on-device — or finding it needs a tweak (e.g. a smaller blur radius) — is what earns
  the "Performance 10 / honest 9.5." Do this before calling it done for mobile.
- **Pre-hydration instant-shell — DONE (2026-07-21).** This React loader only exists *after*
  hydration, so it covers the post-hydration render gap. A returning user whose snapshot doesn't
  match used to still see a blank *pre-hydration* card — the exact blank-on-reload reported on the
  user's iPhone (dark mode → newcomer instant-shell is gated to indaco+light, and no matching
  snapshot → the shell stayed `display:none` = blank). The fast-follow is now shipped: `studio.astro`
  inlines the nacre (scoped `SHELL_NACRE_CSS` + an `<template id="ssr-nacre">`) and `REPLAY_JS` drops
  it into `#ssr-slidebox` as the **universal fallback** whenever neither the snapshot nor the newcomer
  path fires, then flips `data-ssr-shell="on"`. So every reload now paints *something* immediately —
  cached slide, welcome slide, or nacre — with zero dependence on the live preview or iOS timing, and
  it's torn down with the shell by `dismissSsrShell`. Palette-blind via the render-blocking
  `--accent`/`--bg` tokens. Verified in the production `dist` build under Playwright WebKit (iPhone 13,
  dark mode, returning user, no snapshot): blank → animating indaco-dark nacre card (359×202) → shell
  torn down after hydration. (The live-preview render bug on real iOS Safari remains separately
  UNVERIFIED per below — this fallback makes the *load window* never blank regardless.)

  > **Superseded within the same PR (2026-07-21).** The `<template id="ssr-nacre">` + `REPLAY_JS`
  > *conditional fallback* described here (nacre only "whenever neither the snapshot nor the newcomer
  > path fires") was retired by the **one-skeleton** pass: the per-visitor snapshot-replay and the
  > server-rendered welcome slide are gone, so `studio.astro` now inlines the Nacre skeleton
  > **unconditionally** (scoped `SHELL_NACRE_CSS` in a single 16:9 `#ssr-slidebox`, shown to *every*
  > visitor) — one surface, no `REPLAY_JS`, no `ssr-nacre` template branch. See
  > `engineering/decisions/2026-07-21-studio-preview-one-skeleton.md` (and the in-flow *reframe*,
  > `2026-07-21-studio-preview-reframe-in-place.md`).
- **Light-mode intensity** is a touch bold on some palettes; a blob-alpha trim is a cheap tuning pass.

## Update (2026-07-21) — brand the shell TITLE BAR (the loader stays plain nacre)

Owner feedback on a real-device reload: the shell **title bar** read grey/off-brand, and the shell should
honor the visitor's chosen palette. Scope is the topbar ONLY — the nacre remains the loading placeholder in
the slide box (a brand mark *on* the loader was tried and rejected as too heavy). Fix: (1) the topbar logo
is the real Lattice **"Spectrum Cell"** mark (inline SVG, bonds keyed to mode via `--mark-bond`/`--mark-halo`
on `#studio-ssr-shell`), matching the hydrated app's `LatticeMark` so nothing swaps at hand-off; (2) the
topbar is **theme-tinted** — `background: color-mix(var(--bg) 92%)`, `border: var(--border)`, title
`var(--text-heading)` — instead of hardcoded grey. Palette respect was already in place (the seed reads the
persisted palette + mode before first paint); this extends it to the topbar, which had been hardcoded.

## Update (2026-09-29) — the Underpainting, Nacre's variant for images

The owner asked for Nacre's house style wherever a slide's PICTURE is still loading, but
"distinctive for images … think painting being painted" (PR #2471, after an iPhone recording
showed an empty photo panel for ~3 s beside finished text). The **Underpainting** is that variant:
where Nacre is an iridescent cloud for "no slide yet", this is a canvas laid down in one broad brush
sweep (a sky wash, a horizon glow, a heavier ground, a faint linen weave) with dry-brush strokes in
Nacre's three tones (the accent, +34°, −28° via relative `oklch`, falling back to token mixes)
drifting across it. When the picture has decoded, the painting fades away over it.

It is ENGINE CSS, not docs CSS (`lib/base/base.modifiers.css`, `[data-lattice-painting]`), because
it paints inside the slide document; it reads the deck's own tokens rather than the docs-root ones.
The runtime sets the attribute only in a document that opted in as on-screen
(`<html data-lattice-live-media>`, set by the Studio slide, the Playground filmstrip and the Stage
window; `lib/core/image-painting.js`). The reveal gate alone was not enough: the Studio's export
capture frame and Print document carry it too, and a painting caught at capture would be exported. One honest difference from
Nacre's performance story: the brush layer must stay inside its element's box (a wider band trips
the slide's overflow probe through `scrollWidth`, whatever the clipping), so it moves by background
and mask position — a repaint of one small layer while a picture loads — not by transform.

> **Superseded (2026-10-19).** The brushwork now moves by transform, on a span the runtime adds
> so the band has a box of its own to be clipped by. See the next section.

## Update (2026-10-19) — the performance claim was wrong; both loaders are now compositor-only

**What the owner saw:** on a 4K desktop both loaders were sluggish and the Nacre gradients banded,
while a phone looked fine.

**Why.** The technique section above says `blur` + `hue-rotate` are static filters "rasterized
once per layer". In Chromium they are not: a layer's `filter` runs again on every frame the layer
moves, so Nacre ran three blurs per frame over three layers each 170% of the box per side (the
`inset: -35%` oversize). The cost scales with device pixels, and a 4K preview box has about 10x a
phone's. The Underpainting moved its brushwork by `background-position` and `mask-position`, which
repaints the whole painted element on every frame. The banding is 8-bit quantization: the cloud is
dark, low-contrast color, so each of its few dozen color steps is a few device pixels wide on a
phone (which also dithers) and many pixels wide on a large desktop panel. The blur also removed any
dithering the gradients had.

**What changed.**

- **Nacre carries no filter.** Each blob's softness lives in its own gradient (smoothstep-shaped
  stops), and each layer's hue offset is a fixed `--nacre-tone` from relative `oklch()` (+34°,
  −28°, the same offsets). A layer rasterizes once and the compositor only rotates it. The stops
  are tuned against paused frames of the old loader: mean brightness at 4K matches within 1.5/255
  in both modes (RMS difference ~5/255). A browser without relative colors keeps a `hue-rotate`
  filter on two layers and pays the old cost there only.
- **Nacre has grain.** A 2 px black-and-white checker (`repeating-conic-gradient`) at 1.8% opacity
  sits over the ramps as dither (on pixels it breaks flat runs shorter than the old noise; banding on a real panel is unverified). It rasterizes once and never repaints. It was an SVG-noise tile until 2026-10-23: Chrome counted that image
  as the page's largest paint (`2026-10-23-startup-bake-off.md` E6), and a gradient is not a candidate. Both copies of the rule
  (`nacre-loader.css` and the shell in `studio.astro`) must stay image-free; `nacre-loader.test.ts` pins that.
- **The Underpainting's brushwork has its own box.** `lib/core/image-painting.js` appends one empty
  `<span class="lattice-paint-brush" aria-hidden="true">` to the painted element while the
  attribute is on, and removes it with the attribute. The span is the element's own size and
  clips; its `::before` is a band one tile (`64cqi`) wider that slides left by exactly one tile
  with `transform`. The element's `scrollWidth` never grows, so the overflow probe stays quiet
  (measured 0 in the real Studio). Paused at the same instant, the new frames are pixel-identical
  to the old ones (max difference 3/255). `lib/runtime/index.js` skips a mutation burst that only
  adds or removes the span, so it schedules no content pass.

**Measured** (headless Chromium in the cloud sandbox, which composites in software; read the
ratios, not the absolute numbers):

| Surface | Viewport | Before | After |
|---|---|---|---|
| Nacre, real Studio shell | 390 @3x | 23.4 fps | 60.2 fps |
| Nacre, real Studio shell | 820 @2x | 20.2 fps | 60.5 fps |
| Nacre, real Studio shell | 1440 @1x | 6.3 fps | 38.4 fps |
| Nacre, real Studio shell | 1920 @2x (4K) | 3.5 fps | 18.3 fps |
| Underpainting, real Studio, `image split` slide with an 8 s photo | 1440 @1x | 55.2 fps | 60.5 fps |
| Underpainting, real Studio, same | 1920 @2x (4K) | 34.7 fps | 58.7 fps |
| Underpainting, isolated full-height panel | 1920 @2x (4K) | 5.2 fps | 60.2 fps |

What is left of Nacre's 4K cost in this sandbox is compositing three `mix-blend-mode: screen`
layers with a software rasterizer (dropping the blend alone measured 6.9 → 12.2 fps in the
isolated page). The blend is the look, so it stays; a real GPU does that compositing cheaply.

**UNVERIFIED (HARD RULE #23):** frame rates on a real GPU-backed 4K desktop and on a real phone.
The sandbox has neither. What the numbers prove is the per-frame work removed, not the frame
rate the owner's machine will reach.

## Files

`docs/src/styles/nacre-loader.css`, `docs/src/components/DeckPreview.tsx`,
`docs/src/components/studio/StudioShell.tsx`, `docs/src/pages/studio.astro` (pre-hydration
instant-shell fallback).
