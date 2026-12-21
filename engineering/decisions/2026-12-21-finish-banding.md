---
status: in-progress
summary: >
  Why the Nimbus finish bands on a laptop in Present and not on an iPad, and what a cheap CSS fix can and cannot do.
  A faint glow that fades to nothing spans about 30 of 256 levels, so a screen path that does not dither paints flat
  steps 25-90 px wide (1080p-4K). Chromium's software renderer dithers on its own, so no headless render shows it; the
  owner's laptop path is unmeasured. oklab interpolation is a no-op for a one-color fade; eased stops do not narrow the
  steps and change the 2× look; a grain or ordered-dither LAYER cannot help on a non-dithering path, because each layer
  is blended into an 8-bit target after the glow is already rounded. Nothing shipped. Next step: one look on the
  owner's laptop at a test page, to learn where the steps come from before choosing a fix.
---

# Finish banding on 1× screens

## 1. The symptom

A deck with `finish: nimbus` shows contour rings in its glows on the owner's laptop in Present, full screen. The iPad
looks smooth.

## 2. Why

Nimbus's wash is four radial glows of `--field-accent` at 9-15% fading to `transparent`. Over the canvas that is a
change of about 30 levels in the strongest channel across 600-1,100 px. An 8-bit path that does not dither shows one
flat step per level. Step width, from the steepest channel's slope (headless Chromium, `indaco`, lines through the
glows, Present-like `transform: scale` to the viewport):

| Render | Step width, median | p90 |
|---|---|---|
| 1920×1080, 1×, light / dark | 16-41 px / 23-52 px | up to 124 / 155 px |
| 3840×2160, 1×, light / dark | 33-69 px / 31-89 px | up to 207 / 155 px |

Chromium's software renderer (this sandbox, and a lite device) dithers gradients: its flat runs are 1 px, so no
headless screenshot shows the bands. A 2× screen with a 10-bit or dithered pipeline (the iPad) hides them too. Where the
owner's steps come from is **UNVERIFIED**: GPU raster without gradient dithering, color management after the raster,
or a 6-bit panel. Each calls for a different fix.

## 3. What was tried, screen only

| Try | Result |
|---|---|
| oklab / oklch interpolation | Pixel-identical to today: one color fading to transparent interpolates the same in any space (premultiplied alpha). A no-op. |
| Eased (smoothstep) stops | Step width unchanged; removes only the rim at the glow's edge. Changes 6.4 M pixels of the 2× render by up to 6 levels, so the iPad look moves. Rejected. |
| Grain / ordered-dither layer over the wash (`--fin-dither`, a 2×2 pattern of the heading ink, 0.13% a step) | Drew only on a live 1× screen (verified in the Studio preview at 1× and 2×); exports byte-identical; no measurable paint cost. **But it cannot dither** on a non-dithering path: the raster blends each background layer into an 8-bit target in turn, so the glow is already rounded when the pattern lands, `round(round(g) + d)`. Sub-level offsets on an integer round to a fixed pattern, the same inside every band, so the band edges stay. Modeled ripple: 0.27 of today if the stack blended in float, **1.03** with per-layer 8-bit blending (checker review). Withdrawn before commit. |
| Nacre's existing grain (2-tone checker, 1.8%) | Same limit, plus a visible texture. It can only mask steps perceptually, by being strong enough to see. |

If the owner's path is the GPU raster, the dither has to happen inside the gradient's own draw (the browser's job), or
the glow has to arrive as pixels already dithered: an image, which the finish rules ban (`url()` is an exfil surface,
finish-generate.js). Neither is a light CSS change. A fix that changes the 2× look is ruled out by the owner.

## 4. What exports paint today (unchanged; findings)

- **CLI PDF:** the backdrop is a **photo layer** on the export face (`.lattice-exporting`). For a 1280×720 Nimbus
  slide it is one 320×179 px image at 24 ppi with smoothing on, not a native PDF shading.
- **Picture PPTX:** one JPEG per slide of the screen face, photographed in headless Chromium, which dithers.
- **Engine CSS cannot test the page's `<html>`:** the preview packer reads `:root` as the slide, so a
  `:root[data-lattice-live-media]` rule matched nothing in the Studio. A live-only rule needs a mark that the runtime
  puts inside the slide.

## 5. Census: what else can band

Faint full-bleed fades to transparent, the same risk as Nimbus:

| Where | What | Risk |
|---|---|---|
| Finishes: halo, gallery (`spotlight` 9-10%), atrium, loom (`corner-glow` 13-14%), meridian (`duotone` 10%) | one-color fade over most of the slide | high, same as Nimbus |
| Finish edges: halo, nimbus vignette (heading 7-8%) | rim fade | medium |
| Treatments: `tint-corner`, `tint-vignette`, `tint-duotone` (base.treatments.css, accent 6-12%) | one-color fade, full bleed | high |
| Strata's hairline, ledger's fold, atrium/strata marks | small or hard-edged | low |
| Textures (grid, dots, lines, rings) | hard 1 px stops | none |
| Nacre loader (docs/src/styles/nacre-loader.css) | eased blobs, a 2-tone 1.8% checker already | medium |
| Landing hero skeleton, lite Nacre | a slow mid-contrast sweep | low |
| Image placeholders (base.media.css) | 50-85% accent glows, high contrast | low |

## 6. The owner's test (2026-12-21)

The ring-test page (four Nimbus glows, full screen, three versions flipped in place) on the owner's laptop: Windows 10,
**Firefox**, 1920×1080 at 125% (device pixel ratio 1.25), 8-bit sRGB, no HDR. Owner: "3 looks best in light and
dark mode". Version 3 is the same glow computed exactly and error-diffused into the picture's own pixels; version 1 is
the browser's CSS gradient. So **the browser does not smooth the fade on that machine**, and a glow that arrives already
smoothed fixes it. Screenshots could not show this: the chat delivers them as WebP, and WebP alone took a smooth
render's step ripple from 0.06 to 0.34-0.38 levels, the same as every one of the owner's screenshots.

The original rings were in Lattice Studio, Firefox, presenting with Stage, full screen.

The owner's `about:support` (Firefox 160, Windows 10 1703) traces the whole pipeline:

| Step | What the machine reports | Can it add or remove steps? |
|---|---|---|
| Drawing the CSS glow | WebRender on the GPU: NVIDIA Quadro M1200 through Direct3D 11 / ANGLE (the Intel HD 630 is idle) | **Yes: the suspect** |
| Compositing | WebRender Layer Compositor (DirectComposition); no hardware stretching | No: copies pixels |
| Color management | the display profile is plain sRGB IEC 61966-2.1, so the correction is identity | No |
| Output | 1920×1080 @ 60 Hz, SDR, `RGB_FULL_G22_NONE_P709` (8-bit sRGB), DPR 1.25 | No: 8 bits in, 8 bits out |
| Panel | not reported (it could be 6-bit with dithering) | ruled out by the test below |

Version 3's fine dither crosses every step after the drawing and reaches the eye intact, and the owner sees it as
smooth. So compositing, color management, output and panel carry 8-bit pixels faithfully. The steps in version 1 are
made **before** that, when Firefox's WebRender draws the CSS gradient into 8-bit pixels without dithering. A glow that
arrives as finished, dithered pixels bypasses that one step, in any browser. **Chrome on the same laptop shows the same behavior** (owner, 2026-12-21): version 1 rings, version 3 is best. So
it is not a Firefox quirk: neither browser's GPU drawing smooths a faint fade here, and a device-aware fix should key
on the screen (under 2×, not the lite tier), not on the browser. Lattice Studio Desktop on Windows draws with the same
Chromium engine (WebView2), so it is expected to ring too (not checked).
The machine also has what a painter needs:
WebGL 2 with float textures, and accelerated Canvas 2D.

Cost of painting it ourselves, measured on the test page's plain-JS painter (headless Chromium, software): 250 ms at
1536×864 @1.25, 280 ms at 1080p, 1.4 s at 4K per full repaint. Too slow as written; a GPU (WebGL) fragment painter with
an ordered or blue-noise dither would be a few milliseconds (estimate, not measured).

**A GPU painter, prototyped** (`.scratch/banding/gl.html`, not committed): one WebGL fragment shader draws the four
blooms with a per-pixel triangular dither. Measured in this sandbox, where WebGL runs on SwiftShader, a CPU emulation
of a GPU (the worst case): **45 ms per paint at 1080p, 137 ms at 4K**. On a real GPU the same shader is a fraction of
a millisecond to a few milliseconds (estimate, unmeasured). A software GL renderer is therefore a reason to keep the
CSS glow, like the lite tier. The paint runs once per slide shown (and on a resize or a mode change), never per frame;
a painted slide is a static bitmap after that, about 8 MB at 1080p and 33 MB at 4K, so only the shown and next slides
should hold one.

## 7. Exports and the player carry the steps too (measured 2026-12-21)

Flat runs along a line through Nimbus's lower glow, dark, in this repo's own CLI exports (a flat run is a ring; a
smooth glow has runs of 1-2 px):

| Output | How the glow is stored | Flat run, at 1080p | Bytes for the glow |
|---|---|---|---|
| Live Studio / Stage | CSS, drawn by the viewer's browser | 25-40 px on a non-smoothing browser | 0 |
| HTML player | the same CSS, in the viewer's browser; the player ships no runtime | same as live | 0 |
| CLI PNG | headless Chromium dithers while it photographs | 0-1 px (smooth) | part of a 1.19 MB slide |
| CLI PDF | a 320×180 photo layer, already stepped (9 px runs) | **54 px** once a viewer stretches it | 11 KB |
| PPTX / ODP picture (Calco) | JPEG; JPEG erases the dither | **24 px** | ~90 KB per slide (4K) |
| Studio exports (Images, PDF, PowerPoint) | photographed in the user's own browser | not measured | — |

What a smoothed glow would cost, measured on the four Nimbus blooms alone:

| Encoding | 1920×1080 | 2560×1440 |
|---|---|---|
| Stepped, PNG | 99 KB | 142 KB |
| **Smoothed, PNG** | **1,320 KB** | **2,316 KB** |
| Smoothed, WebP lossless | 1,051 KB | 1,866 KB |
| Smoothed, JPEG q85 | 35 KB, but the dither is gone (24 px runs) | 60 KB, same |

A smoothed 2560 image shown at 1920 keeps its smoothing (2 px runs), but a small image stretched up loses it, which is
why the PDF's 320 px photo rings. So a smooth glow in a file costs about a megabyte per distinct backdrop: that is the
size win at stake. A live painter costs no file bytes; the player would carry its code, estimated at 2-3 KB (not
measured).

## 8. The fix that keeps the size: an ordered dither in a palette PNG (measured 2026-12-21)

Random dither compresses terribly. An **ordered** (8×8 Bayer) dither does not: it repeats, and the dithered Nimbus glow
uses only 86 (dark) to 124 (light) distinct colors, so it fits a 256-color palette exactly. The four blooms alone:

| Encoding | dark 1920×1080 | dark 2560×1440 | light 2560×1440 |
|---|---|---|---|
| Ordered dither, RGB PNG | 396 KB | 617 KB | 643 KB |
| **Ordered dither, palette PNG** | **18 KB** | **27 KB** | **16 KB** |
| Ordered dither, WebP lossless | 310 KB | 512 KB | 668 KB |

The smoothing survives a viewer's scaling: flat runs of 1 px as stored, 2 px at 0.75× and at 1.5×. That compares with
today's 11 KB stepped PDF photo (54 px rings) and ~90 KB per-slide JPEG in PPTX/ODP (24 px rings).

So one mechanism can serve every surface (HARD RULE #1): bake each distinct backdrop as an ordered-dither palette
PNG, generated from the deck's own tokens (palette-blind) and stored once per deck. It goes into the live Studio,
Stage, the HTML player, PDF, PPTX, ODP and PNG alike. To prove before merge, through the real pipelines: the PDF composer
keeps it lossless and indexed; Calco writes it as a PNG background shared across slides; generating it in the page
(lib/core/canvas-encode.mjs `encodePng`) is fast enough; the 2× look is unchanged; and the `url()` rule's exfil reason
does not apply to a `data:` image the engine made. It is an export change, so dark and light renders go to the
owner before any merge.

## 7. Next

One look on the owner's laptop, in Present, full screen, at a test page with four strips:

- the glow as it is today;
- the glow with a strong, visible grain;
- the same ramp as a pre-dithered image;
- a ramp twice as long.

Which strips band tells us where the steps come from. That decides among leaving it to the browser, a pre-dithered
image tile (which needs an exception to the no-`url()` rule), or nothing.
