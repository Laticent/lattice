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

- **CLI PDF:** the backdrop is a **photo layer** on the export face (`.feybon-exporting`). For a 1280×720 Nimbus
  slide it is one 320×179 px image at 24 ppi with smoothing on, not a native PDF shading.
- **Picture PPTX:** one JPEG per slide of the screen face, photographed in headless Chromium, which dithers.
- **Engine CSS cannot test the page's `<html>`:** the preview packer reads `:root` as the slide, so a
  `:root[data-feybon-live-media]` rule matched nothing in the Studio. A live-only rule needs a mark that the runtime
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

The original rings were in Feybon Studio, Firefox, presenting with Stage, full screen.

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
on the screen (under 2×, not the lite tier), not on the browser. Feybon Studio Desktop on Windows draws with the same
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

## 8. A baked glow: what it costs, measured properly (2026-12-21, corrected)

**Correction.** An earlier version of this section said an ordered-dither palette PNG of the glow was 16-27 KB. That
was wrong: Python's palette conversion collapsed the picture to 5 colors, wiping out the glow, and the converted file was
never checked. The numbers below come from lib/runtime/glow-bake.mjs (moves to lib/core when the export paths use it) and lastra's own palette writer, decoded and checked.

The kernel (lib/runtime/glow-bake.mjs) bakes the glow as **one ink at a dithered
opacity**: all four blooms are the accent, so the glow is the accent at ~40 opacities, a transparent palette PNG. The
vignette is a second picture of the same shape in the heading ink. Transparent, like the CSS layers, so the slide's own
paint underneath (the canvas, the 1 px spectrum line on top) still shows. An opaque first version covered that line.

| Picture (1920×1080, Nimbus) | Size | Bake time (Node) |
|---|---|---|
| Glow, 2×2 ordered dither, palette + transparency | **57 KB** | 80-160 ms |
| Vignette, same | **19 KB** | 35-120 ms |
| (8×8 dither instead) | 161 KB glow | — |
| (random dither, RGB) | 1,320 KB | — |

The picture's bytes are the same in light and dark; only the palette's color changes. At 1:1 the 2×2 dither puts the
banding within 0.02 levels of a perfect floating-point glow (stepped: 0.135 above it). The look, against today's CSS in
Chromium (16 px blocks): light mean 0.33 levels apart (max 1.3), dark mean 1.0 (max 2.3), the baked glow slightly darker
in dark (consistent with the browser premultiplying a transparent picture's colors when it decodes it). 1× and 2× give
the same numbers.

**Wired into the live screens (PR 1, #4437).** The runtime (lib/runtime/index.js `scheduleGlowBake`) bakes on a document
a person reads (`data-feybon-live-media`), not a lite one, on a screen under 2×, once the page is idle, for every
radial-glow finish (nimbus, halo, gallery, atrium, loom; meridian's straight glow is not baked). The colors come from two
registered color properties on the backdrop (`--fin-bake-accent`, `--fin-bake-ink`), so reading them changes nothing on the
page; a first version added a probe element to read them, which the runtime answered with another pass, forever (the
checker reproduced 255 probe insertions in 8 s; after the fix, five backdrops bake once and nothing follows). The pictures
sit in `--fin-wash-baked` / `--fin-edge-baked`, and a screen-only rule in base.finish.css swaps them into the wash and edge
slots, never on a section being exported, in print mode or `no-finish`, so print and every export keep the CSS glow. The
shared cache on the top window keeps finished pictures only (a frame torn down mid-bake once left a promise that never
settled); §9 replaces it with a store of blob URLs capped at 24 pictures. A bake yields between bands of rows. Measured: PDF and PNG exports byte-identical to
`main`, PPTX different only in its timestamp. The HTML player has no runtime and keeps the CSS glow until PR 2.

**Where the numbers live, and what that costs the Studio.** Each preset's `--fin-bake` spec is written by the build's
preset writer from lib/finishes/finish-bake-spec.js, which restates the glow numbers of finish-generate.js. They are not
shared from finish-generate.js because that file ships in the Studio's first load, which sits 0.3 KB under its ceiling:
sharing the numbers there cost 0.46 KB gzipped (CI measured the merged Studio at the ceiling). The unit test draws about
700 recipes both ways and fails on a 1-point drift. The cost: a finish made in the Studio's finish builder writes no
spec yet, so it keeps the CSS glow; PR 2 can add it without growing the first load. The bake code itself loads on demand;
the first-paint pass stays always loaded (Size, §9).

**Through the real export pipelines (prototype, not committed).** The bake ran in the CLI's export page from the PDF
writer's bundle:

| Output (6-slide Nimbus deck) | Today | With the bake | Smooth? |
|---|---|---|---|
| PDF | 97 KB, one 14 KB photo of the backdrop on every page | **549 KB**: the writer re-photographs the backdrop at 2560×1440 RGB, 88 KB on every page | partly: 24 px runs at 1080p against 45 today, because re-photographing stretches the 1920 px picture and smears the pattern |
| PPTX | 257 KB | **653 KB** | no: JPEG |

So baking alone is not enough. Each export path must carry the baked picture **as it is, once per deck**:
- **PDF writer** (lib/core/pdf-compose): embed a baked backdrop as a palette image with transparency (PDF `/Indexed` with
  an `/SMask`) shared by every page, instead of photographing it per page. Today's writer already repeats the same 14 KB
  photo on every page, so sharing it shrinks finish PDFs too.
- **Calco (PPTX/ODP)**: write the baked picture once as a PNG background shared across slides, not a JPEG of each slide.
- **The live runtime, Stage and the HTML player**: call `bakeGlows` (the player carries no runtime; its size budget decides).
- **Studio exports**: run the bake before the in-browser capture.

Expected size if each path stores the picture once: ~76 KB per distinct backdrop per deck.

## 9. Present still banded, and the swap flickered (2026-12-22)

**Owner report.** On the PR preview, in Present full screen on the Windows laptop, the rings were still there, and the
glow visibly shifted when the bake landed after the slide had rendered. An audience notices that.

**Why the rings survived.** Present scales the slide to the screen, so the browser redraws the picture rather than
copying it pixel for pixel. A redraw that is half a pixel off, or rescales at all, averages each 2×2 block, and the
average of the 2×2 ordered pattern is the undithered value: the screen rounds it back into the same steps. Modeled on
the Nimbus glow, the mean flat run after a half-pixel redraw is 75 px for the CSS glow, 75 px for the 2×2 bake and
2.5 px for random grain. The owner's ring-test version 3 looked smooth because that page showed the picture 1:1.

**The owner's test through the Present path** (ring test v3: the slide in an SVG `viewBox` scaled to the screen, the
pictures from the real kernel): fine random grain looks best; grain in 2 px blocks is acceptable. Measured on a
1920×1080 Nimbus glow:

| Dither | Picture | Bake | Mean flat run after a half-pixel redraw |
|---|---|---|---|
| 2×2 ordered | 52 KB | 66 ms | 66 px |
| Fine grain | 448 KB (425 KB with no grain where the glow is empty) | 248 ms | 6.5 px |
| 2 px grain | 230 KB | 166 ms | 6.6 px |

The pictures never leave the viewer's machine: no download, no deck or export grows. Their cost is the bake time and
memory, so fine grain is the default and 2 px grain the fallback (`chooseGrain`): a machine that asks to save data, or
would take longer than 1.5 s for the fine picture (one band timed, scaled by the measured 5.5× cost of compressing
grain), gets 2 px grain. A sharp screen (2× and up), the lite mode and a machine reporting 2 GB of memory or less keep
the CSS glow.

**SVG was considered.** A plain SVG gradient bands like CSS (same drawing code); a grain layer over it is added after the
screen has already rounded the glow, so it cannot help (§3); an SVG filter could dither inside the drawing, but filters
compute in 8-bit steps and the four Nimbus blooms must composite exactly (1 - Π(1 - aᵢ)) or the look shifts, which needs a
fragile chain of filter steps of unknown speed on an older GPU.

**No change on a visible slide.** lib/runtime/glow-apply.mjs (always loaded, small) now decides when a slide shows the
picture: a backdrop the runtime created in this pass (not painted yet) takes a ready, decoded picture at once, so a
slide is born with the grain; a backdrop already on screen keeps whatever it shows until an IntersectionObserver says it
left view. That holds for falling back to CSS too. The store sits on the top window (or the window that opened a Stage
popup), holds blob URLs made by that window with its own constructors (in Firefox, objects a removed frame made read as
dead objects), and caps at 24 pictures, least recently used first out. A picture is used in a document only after that document decoded it. Present
draws one slide at a time and processes each new slide in the same task as the swap, so in practice every slide after a
warm start shows the grain from its first paint. Proof: docs/e2e/finish-glow-bake-present.spec.ts records every frame
and fails if a visible backdrop's glow changes; warm and cold arms.

**Checker review (third pass), all fixed.** (1) A frame scrolled out of its parent's view looped at frame rate: the
IntersectionObserver measures against the top-level viewport while the visibility check used the frame's own, so each
"left view" re-ran a pass that watched it again. The observer's answer is now final. (2) The store's cap revoked blob URLs
still on visible slides and a light/dark flip re-baked the deck: keys carried the ink for finishes with no vignette and
the exact aspect (a tone slide's rail made a second key), times every sibling. Keys now carry only what draws the
picture (ink only with a vignette, aspect to one decimal), the store drops its least recently used picture and every pass
moves the pictures it meets to the back, and the cap is 24 (a deck's radial finishes in both modes). (3) Each document's
decoded images grew without bound: a document now keeps decoded only the pictures its slides show or ask for and the ones
it warms. (4) An edit of the slide being presented replaces its backdrop: on an in-place swap the replacement keeps what
the old one was holding. Not changed: the CLI's `.html` prune drops the `@media screen … [data-glow-baked]` swap rule,
harmless while nothing bakes there; PR 2 must keep it if the HTML player bakes.

**Found while proving it in WebKit (third engine).** (5) "Not painted yet" was "first met by a pass"; it is now measured:
a backdrop counts as painted from the first animation frame after a pass met it, because a frame's callbacks run right
before its paint. A two-frame rule let a picture land after the first paint; Firefox under load caught it (a recorded
CSS-to-grain change on a visible slide). (6) A page never heard about pictures another page drew: Present opened while
the preview was still drawing found them only on its next pass. The store now announces each new picture to every
listening page (a gone page answers false or throws a dead object, and is dropped), and a picture two pages race to
draw is kept once. Proof then: the Studio e2e passed 18 of 18 at three repeats under CPU load and failed with the apply
rule broken. It ran in Firefox and WebKit only, though it was reported as three engines: the desktop (Chromium) project
drops every `@webkit` title. Since (13) each arm has one copy per engine, and Chromium runs them too.

**Owner check on the preview (2026-12-22): slide 1 of a Present kept the CSS glow; later slides and slide 1 on return
showed the grain.** Present opens a fresh frame, which had not decoded the pictures yet when slide 1 was first drawn,
and the rule counted slide 1 as seen at its first animation frame though Present keeps the frame hidden until the slide
is ready. (7) A frame nobody can see now paints for no one: a slide counts as painted at the first animation frame in
which its page is visible (the tab, and in a frame the frame element and its ancestors, laid out and not transparent).
Slide 1 takes its picture during Present's hidden setup. Headless browsers decode fast enough that slide 1 was baked
either way there; the rule is pinned by a unit test that fails without it. (8) The owner asked whether this is as fast as
it can be: drawing a fine-grain picture took about 250 ms on the page's main thread, in idle-time bands that an older
laptop can feel while typing. The bake now draws in a worker started from its own file (the on-demand loader passes its
URL; `worker-src 'self'` allows it), from plain data (`bakeLayer`), and falls back to the page where no worker starts.
The e2e checks that the worker ran, in Chromium, Firefox and WebKit.

**Memory (owner question, 2026-12-22: "will this lead to memory issues on mobile or low-memory devices?").** Phones,
tablets and every screen at 2x or sharper bake nothing, nor does the lite tier. The compressed pictures sit once in the
shared store (about 0.4 MB a finish, capped at 24). What costs memory is the unpacked picture, about 8 MB at full HD,
two for a finish with a vignette; a page unpacks each once for all its slides, plus up to six ahead. Worst case before:
about 100 MB (a five-finish deck, the preview and Present both holding everything); typical: 16 to 32 MB. (9) A page
nobody sees now warms nothing, and a page the audience sees tells the hidden ones to let go (a hidden frame runs no
rendering, so nothing else would): the editor preview behind Present keeps only its own slide's picture, halving the
worst case. A page that becomes visible runs one pass to warm what it skipped (Present's next slides). (10) A machine
reporting 2 GB of memory or less keeps the CSS glow (`glowBakeAllowed`; Chromium reports it, Firefox and Safari do not,
where the lite tier is the guard).

**Size (2026-12-22).** The rules above put the whole of glow-apply.mjs in the always-loaded runtime, past the Studio's
engine payload ceiling once merged with `main`. (11) Only the first-paint pass stays in the runtime
(lib/runtime/glow-first-paint.mjs): it meets each new backdrop (the painted bookkeeping), shows a picture already
decoded in the page, and starts decoding one drawn but not decoded, showing it when ready if nothing has painted the
slide. Holding a visible slide, warming, pruning, the pages telling each other and the drawing load on demand with the
bake, and the loader reuses the runtime's own script URL. The docs preview runtime is 1.1 KB gzipped smaller than before
(gzip -9); against `main`, the Studio's engine load grows 1.3 KB (CI on the final head: 696.6 to 697.9 KB, 1.1 KB over
the reset soft target, 68 KB under its ceiling). The owner approved a 1 KB ceiling raise for it, then reset every size
budget instead (#4488: soft target at the measured size, ceiling 10% above); this PR carries no raise of its own. Three
cuts in between cost slide 1 of Present its grain in WebKit under CPU load, because Present shows its frame about 150 ms
after the slide exists, about as long as fetching the bake file takes there: a stub that counted any backdrop on a
visible page as seen; a pass that waited for idle before fetching the bake; and a stub that decoded early but left the
showing to the bake. Fetching the bake as the runtime boots gained nothing (in Present the slide arrives in the same
task). (12) The bake decodes and shows what is drawn at once, waits for idle only to draw, and starts no worker with
nothing to draw. (13) The checker caught that an edit in place could flip the slide on screen to its picture, and a
second review that the in-place hold never fired at all: the glow read the host's `data-feybon-swap` stamp after
Mermaid's pass had cleared it (since the hold was written). The runtime now passes the swap kind the observer read
first; a replacement that inherits a hold keeps it through every later pass until it leaves view (a picture can finish
decoding before its first frame); and a page holding decoded pictures runs the bake's pass even when no slide asks, so
they are let go. A Studio e2e types into the slide on screen while it holds its CSS glow and records every frame; with
the swap kind not passed it fails in Firefox and WebKit. Unit tests pin each rule in the runtime's real order and fail
with it undone; the Present e2e (warm, cold and an in-place edit, one copy per engine) passes 33 of 33 at three repeats
under CPU load in Chromium, Firefox and WebKit.

**A first visit (2026-12-27, #4590).** The lite tier's "bakes nothing" held only once a tier was saved: a first visit wrote
its slide before the tier was known, so a lite device baked anyway (measured: 351 MB against 291 MB, after a collection). The page now answers
before a frame loads the bake: `2026-11-12-device-capability-tiers.md` §3.3. The question covers a page's
first bake only. A page that has baked and then drops to Lite carries on as before, new palettes included: the pass that
draws also holds the glow of the slide on screen through an edit. Its next visit bakes nothing
if Lite was saved.

## 10. Next

The owner checks the grain build in Present and Stage on the laptop. PR 2 decides exports separately: grain in a PDF or
PowerPoint is real file size (about 0.4 MB per finish), so exports may keep the CSS glow or a flat canvas.
