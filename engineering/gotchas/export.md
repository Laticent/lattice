# Gotchas — Export (PDF, PPTX, the HTML player)

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## An html-to-image capture in Chromium fills the whole slide with the spectrum ribbon's rainbow

- **Symptom:** A capture of a live slide (the Studio map's posters) shows a left-to-right rainbow over the whole slide in
  Chromium, where the slide has a solid background and a thin ribbon on top. WebKit captures the same slide correctly.
  Overriding `borderImageSource: 'none'` in html-to-image's `style` option changes nothing.
- **Cause:** Chromium lists `-webkit-border-image` among a node's computed properties. Its value is the shorthand alias
  with the slice's `fill` implied, and html-to-image copies every listed property onto the clone, so the ribbon's
  gradient border image paints the middle of the box too. WebKit's clone path copies `cssText` instead. The export
  never meets it: `withCaptureFixups` writes the live (offscreen) node, whose computed alias then reads `none` as well.
- **Mitigation (retired 2026-12-11):** the map's posters overrode `webkitBorderImage: 'none'` and repainted the ribbon as
  a strip (`export/capture-ribbon.js`). They now draw through the shared slide camera (`lib/core/slide-camera.mjs`),
  which copies no style, and the workaround was removed with that change. An html-to-image capture that styles a clone
  would still need both.
- **Triggered by:** the poster capture's right-slide e2e (`docs/e2e/studio-map-posters.spec.ts`), which samples each
  poster's pixels; the first capture draft passed only an existence check.
- **Removable when:** removed: no Studio capture styles an html-to-image clone any more (the posters moved to the camera).
- **Commits:** the poster tier (#3045); retired by the chart-poster fix (`fix/studio-chart-posters`, 2026-12-11).

## A stylesheet rebuilt from Chrome's `cssText` draws differently from the one it came from

- **Symptom:** CSS read back through the CSSOM (`rule.cssText` for every rule) and used again draws a different slide:
  backgrounds, borders or paddings go missing. Rebuilding the layout gallery's sheet this way lost every slide's paper.
- **Cause:** Chrome serializes a shorthand whose value holds a `var()` (a pending substitution) as its longhands with
  empty values, `background-image: ;` or `border-top-color: ;`, when other declarations in the rule set some of the same
  longhands. Re-parsed, those are invalid and dropped. Measured on 2026-12-12: the Studio frame's engine sheet (5,763
  rules) serializes 314 empty declarations, and 29 rules change in a round trip, the slide's own section rule among them.
- **Mitigation:** read a `<style>` by its `textContent`, never by its rules, and a `blob:` sheet by its source, as
  `lib/core/slide-camera.mjs` `pageSource` and `readLinkedSources` do; cut a subset from the source text, as `slideCss`
  does. The Studio's live frames link the engine sheet as a `blob:`, so their captures carry the source since 2026-12-12.
  Before that, the slide map's posters (which shoot those frames) drew most layout-gallery slides on black, while chart
  slides kept their color; exports were unaffected, since they shoot capture frames whose sheet is inline. The camera fetches the
  blob with its own page's `fetch`: the Studio frame's CSP `connect-src 'self'` never matches a `blob:`, so the frame is refused even its own blob.
  A linked sheet the camera cannot read as source (not a `blob:`, revoked, or edited so its rule count no longer matches
  the source's) still falls back to its rules' text.
- **Triggered by:** the slide camera's per-slide sheet (`sheet: 'slide'`), whose first cut was built from the CSSOM and
  failed `test/integration/export/slide-camera-slide-sheet.test.js` on every gallery slide. Guarded by
  `test/integration/export/slide-camera-linked-source.test.js`: a `blob:` sheet whose `var()` shorthand only the source
  keeps, an edited sheet, and a Studio-shaped frame that may not fetch its own blob; and by
  `docs/e2e/studio-map-posters.spec.ts` "layout posters keep their slide's paper", in light, where a black poster moves
  every cell (in dark it moves none, so dark has no arm).
- **Removable when:** Chrome serializes pending-substitution shorthands losslessly.

## A Studio PowerPoint export from WebKit has no pictures and says "PowerPoint ready."

- **Symptom:** In WebKit (the engine behind Safari), the Studio's PowerPoint export, and every other capture in
  `deck-export.js` (the image set, the chart PNG, the PDF fallback lanes, the editable Office lane), produces slide
  pictures with the text and none of the photos, and no warning. Chromium and Firefox keep the photos. A 300x300
  picture survives; a 640x360 one does not.
- **Cause:** html-to-image draws the slide as an SVG `<foreignObject>` loaded into an `<img>`, with every picture
  inside as a base64 `data:` URL, and calls `drawImage` once. WebKit decodes any nested picture over about 100,000
  pixels only after the FIRST draw of the SVG, so that one draw is blank where the pictures go. No event and no
  `img.decode()` says when the decode is done, and waiting before the first draw changes nothing. WebKit does keep
  the decode: the same `data:` URL drawn at its natural size in one SVG draws at once in the next. A scaled-down draw
  does not fill that cache.
- **Fix:** every capture in `deck-export.js` draws through `settledCanvas`
  (`docs/src/components/studio/export/settled-canvas.js`). On an engine a one-time probe shows decodes late, it warms
  each large picture alone (its own SVG, drawn at natural size into a 1x1 canvas) until a pixel comes back opaque,
  draws the slide, then re-checks each picture and redraws if the cache dropped one; bounded at 5 s a slide, and a
  picture that never arrives raises the "could not load every image" toast. Other engines take html-to-image's
  `toCanvas` unchanged. Do not "simplify" this into comparing picture boxes on the drawn slide: a logo inside a
  photo's box passed that test with the photo still missing, and a `data:` SVG logo stalled every slide 5 s.
- **Triggered by:** `docs/e2e/library-images-export.spec.ts` on `webkit-tablet` (photo share 0 before the fix).
  Playwright's WebKit is not Safari; real Safari on macOS and iOS is unverified.
- **Removable when:** WebKit decodes an SVG image's nested pictures before its `load` event, or the export stops
  drawing slides through an SVG image.

## The first Studio export from WebKit draws a symbol in the wrong font, and the second draws it right

- **Symptom:** In WebKit, the first export after opening the Studio draws a character the main font lacks (`σ`, `→`) from
  a system font, on the first slide that has one. A second export of the same deck draws it from Feybon Symbols, like the
  live slide. Chromium and Firefox are right both times.
- **Cause:** WebKit asks for a fallback font when it lays the text out. While the main fonts are still loading, that
  happens before the slide's SVG is "loaded", and `img.decode()` waits for it. Once they are cached, layout comes after,
  so `decode()` resolves 5 to 19 ms before the fallback font is there. Nothing says when it arrives.
- **Fix:** `awaitFonts` in `docs/src/components/studio/export/settled-canvas.js` loads a one-pixel SVG that asks for the
  slide's own fonts, after the slide and before the draw. WebKit serves these requests in order, so it finishes last,
  however slow the fonts are. Loading them BEFORE the slide does not work: WebKit does not keep a slow font.
- **Triggered by:** `docs/e2e/studio-export-first-draw.spec.ts` on `webkit-tablet`. Playwright's WebKit is not Safari;
  real Safari is unverified.
- **Removable when:** WebKit's `img.decode()` waits for every font inside an SVG image.

## A Studio export stops while its tab is in the background

- **Symptom:** Switch tabs just after starting the page's first export and nothing more happens until you come back. In
  WebKit, any slide with a large picture stops it again. No message says so. Checked in Chromium with the page's frames
  taken away, not with a real hidden tab.
- **Cause:** `loadImage` in `settled-canvas.js` waited for an animation frame after each decode, and a background tab gets
  none. The one-time probe that asks whether the engine is WebKit uses it, in every engine.
- **Fix:** it no longer asks for one. Anything an export waits for must come from a timer, a message or a promise.
- **Triggered by:** `docs/e2e/studio-export-first-draw.spec.ts`, which takes the page's frames away.

## A Studio export from WebKit cuts a card's shadow short, or draws it as a gray block

- **Symptom:** In WebKit (Safari, every iPhone browser), a Studio PDF, image set, PowerPoint or LibreOffice export draws
  the image layout's lifted card with its shadow starting about halfway along the bottom edge, and a `@image` frame
  (`mat`, `device`, `float`, a clip's bezel) with a hard gray block down its right side. Chromium and Firefox draw them
  whole, and so does the live preview in WebKit.
- **Cause:** the slide camera (`lib/core/slide-camera.mjs`) draws the slide's SVG on a canvas scaled with
  `ctx.scale(2, 2)` for a 2x shot. Under that scale WebKit draws a box-shadow with a NEGATIVE spread wrong
  (`0.6cqi 0.8cqi 0 -0.1cqi`, or the bezel's `0 1em 1.6em -1.1em`): a small box loses its shadow, a large one keeps only
  the right part. A shadow with no spread draws whole, and so does the same SVG at 1x. Scaling by the destination size,
  by the `<img>`'s size, by an SVG `viewBox` or by a CSS transform fails the same way. CSS `zoom` on the inner wrapper
  draws the shadow whole but lays the slide out again at the larger size, which moved Chromium's text by about a pixel
  (2% of pixels off against its own screenshot, from 0.02%).
- **Fix:** the camera asks the engine for the picture AT the canvas's size, `createImageBitmap(img, { resizeWidth,
  resizeHeight })`, and draws that 1:1; its text is pixel-identical to the scaled draw. Chromium cannot take that path (an
  ImageBitmap of a foreignObject SVG taints the canvas) and has no defect, so a one-time probe (`scaledDrawDropsShadow`:
  a 120 x 60 SVG with one negative-spread shadow, drawn scaled, then through the bitmap) picks the path. Measured on a
  Studio export: Chromium and Firefox pixel-identical before and after; WebKit's mean pixels off against Chromium fell from
  2.5% to 1.8%. Keep the probe at least 80 x 40: at 20 x 10 WebKit loses the shadow on BOTH paths and the probe answers no.
- **Triggered by:** `docs/e2e/camera-webkit-shadow.spec.ts` on `webkit-tablet` (the shadow started 52% along the card
  before the fix, 2% after). In Mobile Safari on the iPhone and iPad simulators (PR 3241, dispatch 43811508778, a
  temporary probe) the probe answered yes, the fixed camera's shadow started 1.8% along the card, and the old path drew
  none of the bottom edge. Safari on a Mac and a physical device are unverified. The e2e spec is not in
  `test:e2e:smoke`, so per-PR CI does not run it; the nightly `studio-e2e-nightly.yml` runs the whole suite.
- **Removable when:** WebKit draws a negative-spread box-shadow inside a foreignObject SVG under a scaled canvas.

## Chromium PDF output of CSS `mask-image` renders inconsistently across viewers

- **Symptom:** A `::before` with `mask: url("data:image/svg+xml,…") center / contain no-repeat` renders correctly in the browser AND in the owned engine's headless-Chromium PDF render, but the resulting PDF, when opened in Apple PDFKit (macOS Preview, iOS), Skia (Chrome's built-in PDF viewer), or PDFium (Edge / VS Code), sometimes drops the mask entirely — the `::before` rectangle appears as a solid tinted block the size of its bounding box, filled with the paint color, with no shape clipping. Failure is viewer-specific and shape-specific: identical CSS, one mask drops on one viewer and renders fine on another, or the same mask drops only on certain `::before` sizes.
- **Cause:** Chromium emits masks in the vector PDF stream using a combination of soft-mask groups and clip paths that the spec permits but that not every PDF reader implements identically. Apple PDFKit is the strictest — it ignores constructs that Skia/PDFium accept, falling back to the unmasked source rectangle. Has held across multiple Chromium versions; not a regression.
- **Mitigation:**
  - **Cropped `::before` bbox.** Size the `::before` to the shapes' bounding box, not the full slide. When the mask drops, the failure surfaces as a small tinted patch (degradation) rather than a slide-spanning panel of paint (slide-breaking artifact). This is what the orbit-pattern refactor in the treatments library does for the 8 mask-based marks.
  - **Box-shadow stack.** For marks whose geometry is "one shape repeated at evenly-spaced offsets" (e.g. `mark-ticks` — 5 ticks down the right margin), drop the mask entirely and paint via one `::before` plus N `box-shadow` copies. `border-radius` on the `::before` propagates to the shadows, so rounded shapes work (`mark-pills`).
  - **Stacked radial gradients.** For marks whose geometry is "many small shapes scattered across multiple corners" (e.g. `mark-seeds` — 12 ellipses across all four corners), drop the mask and paint N stacked `radial-gradient(...)` values on a full-slide `::before`. Gradients are native rendering primitives with no mask to drop.
- **Triggered by:** Any `::before` (or `::after`) carrying `mask` / `mask-image` that the author opens in a PDF viewer. The browser preview never reveals this failure mode; only the rendered PDF does. The catalog rebuild on the treatments-rename branch was the forcing function.
- **Removable when:** Apple PDFKit gains parity with Skia/PDFium for the soft-mask constructs Chromium emits. No timeline.
- **Commits:** This branch (treatments rename; the cropped-bbox + box-shadow + gradient-slot escape hatches). See `engineering/treatments.md` → "Mark rendering" for the rendering-mechanism breakdown.

## SVG images in the exported PDF partially render or vanish in iOS Quartz viewers

- **Symptom:** A slide whose photo is an **SVG file** (`![bg](photo.svg)` or an inline `![](photo.svg)`) renders perfectly in poppler (CI rasterization, desktop viewers) but breaks in iOS Safari's built-in PDF viewer and other Quartz-based viewers: the image draws only partially (a top band) or the photo column is dropped entirely, showing bare canvas. Other SVG placements on the same device can draw fine — the failure is construct-specific (clipped/cropped placements), not SVG-wholesale. First observed on-device reviewing the full-coverage gallery (#690).
- **Cause:** Chromium prints an SVG `<img>`/`background-image` into the vector PDF as shading patterns and transparency groups; the clipped/cover placements emit combinations Quartz mishandles (the same viewer-strictness family as the `mask-image` gotcha above). Poppler renders them correctly, which is why single-renderer verification never caught it.
- **Mitigation:** Since #690 landed, **Feybon rasterizes SVG `<img>`/`background-image` references at export time by default** — each unique SVG becomes a 2× PNG twin (a plain image XObject, the universally supported construct) swapped into the loaded page before `page.pdf()`. Inline `<svg>` (Mermaid, charts, logo marks) stays vector. Opt out with `--keep-vector-images` if you need the vector construct and control the viewers. For decks rendered by other paths (marp-cli), prefer raster assets (`.jpg`/`.png` twins), as the baseline gallery does (#681).
- **Triggered by:** Any deck embedding `.svg` images, opened on an iPhone/iPad or macOS Preview — which is exactly where a shared `/gallery.pdf` link gets opened first.
- **Removable when:** Quartz gains parity with poppler/Skia for Chromium's SVG-image print constructs. No timeline; treat SVG-in-PDF as a portability hazard.
- **Commits:** The pdf-export-portability branch (#690); the deck-side raster twins landed in #681.

## A blurred `box-shadow` renders as an opaque gray block in Apple PDFKit and Quartz PDF viewers

- **Symptom:** Any `box-shadow` with a blur radius — or `filter: drop-shadow()` —
  looks correct in Chrome and in every local rasterization, but in **Apple PDFKit
  and Quartz viewers** (iOS Files/Preview, macOS Preview, the iOS share sheet, some
  Android apps) it paints a **solid gray rectangle** filling the shadow's footprint
  instead of a soft gradient. Seen twice, at both ends of the size range: the
  state-token disc showed a gray square around each small disc, and the focus
  `pop`/`blur` lift showed a hard gray box behind a whole card.
- **Cause:** Chromium `printToPDF` exports a blurred shadow as a transparency-group /
  soft-mask (SMask) image sized to the element's expanded box. Viewers with
  incomplete transparency-group support paint that image's *bounds* opaque instead of
  applying its alpha — the same soft-compositing weakness that makes PDFKit drop SVG
  `mask-image` (see the mask gotcha above). Spread-only shadows (`0 0 0 Npx`, no blur
  radius) export as plain vector strokes and are safe; **only the blur triggers it.**
- **Every local check passes, which is the trap.** The browser, PNG rasterizations of
  the emulator PDF (`tools/rasterize-for-review.sh`), MuPDF/PyMuPDF, and poppler all
  composite the group correctly — so the sandbox raster hides the bug. **Verify any
  shadow-bearing export on a real Apple/mobile viewer** (HARD RULE #23: a local
  raster is not that surface).
- **Fix / don't reintroduce:** keep chrome **vector-only** — solid fills and
  hard-edged shapes. For depth use a darker zero-blur *spread* ring
  (`box-shadow: 0 0 0 1.6px <darker>`) or a zero-blur *offset* shadow
  (`box-shadow: Xcqi Ycqi 0 <color>`), both of which are solid vector fills. Keep the
  color **opaque** — mix toward `--bg`, not `transparent` — to avoid alpha
  compositing as well. The state disc (`lib/base/base.tokens.css` plus its three checkbox
  consumers) is deliberately blur-free for this reason, and so was blur's focus lift
  (`--focus-lift`, removed on 2026-10-27), an opaque hard offset rather than a soft
  elevation shadow.
- **Caught:** twice — the checkbox redesign (discs showed a gray square in the iOS PDF
  viewer while every local raster looked clean) and the focus lift (a hard gray box
  behind the focused card on iPhone, correct in the poppler sandbox raster).

## A JSON data block inside a `<script>` comes back with `&amp;` in every string

- **Symptom:** An inline data block (the manifest envelope, the baked-narration
  blocks) parses, but every caption containing `&` reads `&amp;` — and a `<` in
  deck text either survives or breaks the block in two.
- **Cause:** the content of a `<script>` element is **raw text**. The HTML parser
  does not decode character references there, so HTML-escaping the payload
  (`escapeText`, `&amp;`/`&lt;`/`&gt;`) puts the *literal* entity into the JSON
  string — `JSON.parse` returns `&amp;` because that is genuinely what is there.
- **Fix:** escape in the JSON layer, not the HTML layer:
  `JSON.stringify(payload).replace(/</g, '\\u003c')` (a literal backslash-u escape).
  The parser then never sees a
  `<` (so neither `</script` nor the `<!--` that flips it into script-data-escaped
  state can appear), and `JSON.parse` decodes it back to the real character.
  `lib/export/player-core.mjs` › `inertJson` (used by `narrationPayload`).

## The exported player has no front matter to read

- **Symptom:** A player-side feature written as "read the deck's `pace:` / `lang:`
  / any front-matter key at runtime" silently gets nothing.
- **Cause:** `assemblePlayer` strips every `<script>` that is not the manifest
  envelope, so the `application/feybon-front-matter` block the render emits never
  reaches the shipped file. A standalone artifact also has no workspace preset to
  fall back on.
- **Fix:** resolve it at ASSEMBLY and bake the value in
  (`lib/export/player-core.mjs`, `const paceName = frontMatterPace(source)`), or
  put it in the envelope, which does survive.

## A slide-level color-scheme pin has to be re-emitted for the exported player

- **Symptom:** A deck authored dark (`color-mode: dark`, or any `_class: dark`
  slide) opens correctly in the exported `.html` player — and goes blank the moment
  the viewer flips the player's light toggle. Title / divider / closing lose their
  words entirely; body slides just look "wrong but readable." Dark mode looks fine,
  which is what makes it easy to misread as a light-mode styling bug.
- **Cause:** the player cannot ship `light-dark()` (it does not exist before
  WebKit 17.5), so `themeDualMode` collapses every pair to its light arm and
  re-emits the dark values as a flat `:root[data-lp-scheme=dark]` block. That is a
  faithful emulation of a *document-level* scheme only. Feybon also pins the scheme
  per SLIDE — `section.dark`, `.light`, `.color-light`, `.print` set `color-scheme`
  on the section, which is what `light-dark()` actually resolves against — and
  collapsing the function away erased those pins. A `.dark` slide then took the
  viewer's light tokens while still painting `--text-display`, a constant `#FFFFFF`
  with no light-dark() pair for anything to rewrite: white ink on a white canvas.
  It read fine in dark only by luck — the page behind it was dark too.
- **Fix:** the dark block re-states each pin — `.dark` sections carry the dark
  literals in *both* player schemes, `.light`/`.color-light` are restored to the
  light literals when the player is dark, and `.print` is excluded from the blanket
  rule so its own `--print-*` band survives (it was previously overridden in dark
  mode too, printing `#111111` ink on a `#001D33` canvas). `.color-system` /
  `.color-inherited` are deliberately left unpinned: both defer, which in a
  standalone player IS the toggle. `lib/export/player-core.mjs` › `themeDualMode`.
- **The general shape:** anything that replaces `light-dark()` with static CSS has
  to answer *which element's* `color-scheme` each token was resolving against, not
  just "light or dark".
- **The same trap catches an EMBEDDER, with no flattening involved.** A page that
  hosts slides inside its own chrome — a review harness, a docs-site preview, a
  published prototype — usually sets `:root { color-scheme: light dark }` so its
  chrome follows the reader's device. Every palette token inside the slides then
  resolves through the READER's preference, because `light-dark()` reads
  `color-scheme` and knows nothing about a control the page is offering. Measured
  on a chart-finish prototype: the same page with the same "light" control gave a
  `rgb(255,255,255)` canvas to a light-preference viewer and `rgb(0,0,0)` to a dark
  one, so onyx rendered black on a phone in dark mode and white on a laptop. Only
  the LIGHT direction is exposed — the engine already pins `color-scheme: dark` on
  `section.dark`, so the dark direction happens to be correct. **An embedder that
  offers a light/dark control must pin `color-scheme` on the slide from that
  control**, not rely on the class alone.

## A token flattened for the player took the print band's value

- **Symptom:** In an exported `.html` player, one token family is wrong in dark
  mode — and wrong in a specific direction: near-white or near-gray where the palette
  says a color. `examples/accent-on-accent.md` slide 5 shipped its headline, eyebrow,
  watermark and counter chip as `#ECECEC` on the cream accent rail — **1.24:1**, on the
  deck whose subject is on-accent contrast (13.0:1 in the reference render). On a
  chart deck the whole categorical ramp went gray in dark mode.
- **Cause:** `themeDualMode` flattens each dark value's `var()` chain to a literal, so
  the player never depends on a custom property resolving to another custom property
  (fatal on an older in-app WebKit). The map it flattened against was built by scanning
  the WHOLE stylesheet, last declaration wins — but the last declaration of a token is
  often a COMPONENT-scoped one. `section.print{--bg-inverse: var(--print-bg-inverse)}`
  is the last `--bg-inverse` in the bundle, so `--on-accent: light-dark(#F0EDE6,
  var(--bg-inverse))` flattened its dark arm to the print band's `#ECECEC`, and the
  whole `--on-accent-*` family followed. Same mechanism gave `--state-pass-hue` the print
  band's gray and every `--chart-cat-N-hue` a grayscale value in dark mode.
- **Fix:** the map is scoped to `:root`-subject blocks (`rootScopedDecls`), the same
  scoping the derived-token closure beside it already had, and both now read ONE map.
  A layout-scoped declaration is simply absent, so the chain stops and the `var()`
  ships intact — a missed flatten, never a wrong color. `lib/export/player-core.mjs`.
- **The general shape:** a flattener answers "what does this resolve to ON THE ELEMENT
  I am writing to". Scanning a whole sheet for the last declaration answers a different
  question, and the two agree only until some layout declares the same token.

## Chart fills took one scheme while the page took the other

- **Symptom:** In an exported `.html` player, gantt bars / state-chart nodes / kanban cards
  paint with the DARK fills while the slide canvas, labels, axes, badges and legend dots
  beside them are all correctly light. Reported from a real iPad; not reproducible in a
  headless browser with default settings, which is what made it look like a palette bug.
- **Cause:** the player's contract is that nothing it ships depends on the `light-dark()`
  CSS function — `themeDualMode` collapses every pair to a light base plus a block keyed on
  the `data-lp-scheme` attribute. That contract had a hole the width of an attribute:
  `themeDualMode` only ever read `<style>` BLOCKS, and two chart layouts write their
  gradient stops as an inline `style` ATTRIBUTE
  (`lib/plugins/chart-family/chart-family.dispatch.js`,
  the state chart's browser pass, now `lib/plugins/chart-family/kinds/state-chart/state-chart.layout.js`). Those shipped verbatim — 22
  of them in `examples/data-viz-gallery.md` — so the fill was decided by the element's
  `color-scheme` and the page by `data-lp-scheme`. The two agree only because the player's
  script writes an inline `color-scheme` onto `<html>`; wherever that coupling does not hold
  (a script that never ran, a host that re-parents the SVG, an engine that resolves
  `light-dark()` inside a never-rendered `<defs>` subtree against the OS) they diverge. And
  on a pre-17.5 WebKit the declaration is invalid outright, so the fills fall back to black.
- **Reproduce it anywhere:** load the player, `data-lp-scheme=light`, OS dark, then
  `document.documentElement.style.removeProperty('color-scheme')` — the page stays light and
  the gradient stops resolve dark. That is the whole bug, without an iPad.
- **Fix:** `hoistInlineLightDark` (`lib/export/player-core.mjs`) collapses each inline
  attribute to its LIGHT arm and returns the dark arms as scoped rules marked `!important`
  (nothing else outranks an inline style), under the same scheme scopes the token block uses.
  The arms stay ON the element deliberately — their inner `var()`s (`--chart-fill-top-l`,
  `--fill-hue`) are declared on `.chart-frame`, so lifting the whole expression to a `:root`
  token makes it invalid at computed-value time and every gradient renders BLACK. An
  integration test now fails on ANY `light-dark()` anywhere in a shipped player, not only in
  an attribute — a count over the whole file, because each of this contract's three holes was
  invisible to a gate written for the previous one.
- **The general shape:** an export that rewrites CSS has to answer for every place CSS can
  hide. A `<style>` sweep misses attributes, and the miss is invisible until the one signal
  that was silently holding it together stops holding.

## A player's dark toggle moved every color except the ones written in a real property

- **Symptom:** In an exported `.html` player, tapping the light/dark toggle re-themes the
  deck — canvas, ink, chart fills — but a handful of surfaces never move: kanban cards keep
  their light drop-shadow and hairline on a near-black slide, the progress fill and its
  percentage chip stay pale, the state-chart nodes and index disc keep their light gradient,
  and the spectrum ribbon on a `title` / `closing` bookend keeps the light ramp. Nothing
  looks broken; it looks like those layouts simply were not themed for dark.
- **Cause:** `themeDualMode` rebuilds the dark side of the player from CUSTOM-PROPERTY
  declarations only — it scans for `--x: …light-dark(…)` and re-emits those under the scheme
  scopes, which is complete for `:root` TOKENS (a token declared anywhere else is the next
  entry's). The base beside it is the whole sheet with every pair collapsed to its LIGHT arm.
  A pair written straight into a real property (`box-shadow`, `background`,
  `background-image`, `border`, `fill`) is in neither set: the base keeps the light arm and
  nothing anywhere restores the dark one. 18 such declarations across 14 rules in
  `dist/feybon.css`. The kanban card is the clearest case — its four-layer elevation recipe
  uses DIFFERENT layers per canvas (a contact shadow in light, an inset top rim in dark, the
  inapplicable layer resolving to `transparent`), so the light-only export ships a card with
  the shadow that does not read on near-black and without the rim that does.
- **Reproduce it anywhere:** export `examples/kanban-chart-redesign.md` with `--player`, open
  it, read `getComputedStyle(document.querySelector('.kanban-card')).boxShadow`, click
  `#lp-mode`, read it again — byte-identical. The reference is the same deck with
  `color-mode: dark` in front matter, which shares none of the four layers.
- **Fix:** `hoistRuleLightDark` (`lib/export/player-core.mjs`) leaves the declaration in its
  own rule and moves only its VALUE, through a private custom property:
  `.kanban-card{box-shadow:var(--lp-ld-7-0,<light>)}` in the base, plus
  `:root[data-lp-scheme=dark] .kanban-card{--lp-ld-7-0:<dark>}` in the dual-mode block, under
  the same scheme scopes the token block uses.
- **Do NOT re-emit the rule itself under the scheme scope.** That is the obvious shape and it
  is wrong: the copy gains SPECIFICITY as well as a scheme condition, so every rule that
  legitimately beat the original by less than the prefix is worth now loses to it, in dark
  mode only. Measured on the first deck tried — `section.kanban.keyline .kanban-card
  {box-shadow:none}` (0,3,1) is what makes a keyline card flat, and the scoped copy of the
  base card's shadow (0,4,1) outranked it, so every keyline card came back elevated. There is
  no prefix small enough to be safe in general; any positive delta jumps SOME rule. Wrapping the
  scope in `:where()` would cost zero specificity and would work on a current engine — the
  engine sheet uses `:where()` freely — but the dual-mode block holds to the same
  pre-selector-list vocabulary as its sibling rules on purpose: an engine that cannot PARSE
  `:where()` drops the whole rule, and a dropped rule here is silently un-themed dark mode (see
  the `:is()`/`:not(a,b)` note in `themeDualMode`). Nothing else declares
  `--lp-ld-*`, so the indirection's own specificity is uncontested and the cascade for the
  real property is untouched.
- **The general shape:** when a transform has to make one declaration conditional, move its
  VALUE, not its RULE. Re-scoping a selector changes who wins, everywhere that selector
  applied — a much larger blast radius than the one declaration you meant to change.

## A player's dark mode kept a layout's own token light — heatmap values at 2.1:1

- **Symptom:** In a dark `--player` export, the heatmap's darkest-ramp cells print near-black
  values on a mid-blue fill, visibly fainter than every other label on the slide. The same
  slide in the PDF, the Studio preview or a `color-mode: dark` HTML render reads fine. Measured
  on a 3×3 indaco heatmap: steps 4 and 5 at 2.38:1 and 2.09:1 in the player, 4.65:1 after the
  fix. The same hole froze 66 component-token declarations light in all, among them the chart-frame `--chart-cat-N-hue`
  set, the flowchart and state-chart fills, hub-spoke, quadrant labels and the callout inks.
- **Cause:** `themeDualMode` hoists every custom-property `light-dark()` pair onto a flat
  `:root[data-lp-scheme=dark]` block. That is right for a palette token on `:root` and wrong for
  one declared on a layout selector: `section.heatmap{--heatmap-pole:light-dark(…)}` keeps
  its LIGHT arm on the section in the base, and an element's own declaration beats the dark
  value it would inherit from `:root`. So the pole stayed the light-canvas hue, while the
  per-step INK (a `:root` token) switched to its dark-canvas value, solved against a much
  lighter fill. The docblock had called this shape hypothetical; 66 declarations shipped it.
- **Fix:** `hoistRuleLightDark` now takes a custom-property pair too when no arm of its
  selector is `:root`, and routes it the way it routes a real property: the value moves
  through a `--lp-ld-*` indirection in its own rule, and the scheme scopes swap it on that
  element. A pair it cannot re-scope (a selector naming `:root` or `html`, a rule inside
  `@starting-style`) keeps its `light-dark()` and falls back to the flat `:root` block, as
  before. A token rule that matches nothing in the deck gets no dark copies at all, which is
  what keeps the fix from costing a chart-free player bytes; a selector the static DOM cannot
  answer (`:hover`, a Guide or step hook) is kept on doubt.
- **How to catch the next one:** `npm run contrast:player` reads the REAL exported player in
  both schemes. A static contrast tool reads the source, where the pair is correct.

## An exported player quietly dropped every `X :is(…)` rule the deck renders

- **Symptom:** A rule the PDF honors does nothing in the exported `.html` player. On a
  `split-panel watermark` slide the running header and footer paint the CANVAS's muted ink
  while sitting on the accent rail — 1.45:1 on `examples/gallery-jargon.md` p14 after the
  toggle, invisible — even though `section.split-panel.watermark :is(header, footer) {color:
  var(--on-accent)}` is right there in `dist/feybon.css` and the PDF obeys it. The same
  silence covers the `code`/`pre` chip inside a section and the list styling on `cards-grid`,
  `cards-stack` and `closing`.
- **Cause:** `minifyCss` tightened whitespace on BOTH sides of every `:`. To the left of a
  colon that opens a PSEUDO, that whitespace is a descendant combinator — so
  `section.split-panel.watermark :is(header, footer)` minified to
  `section.split-panel.watermark:is(header, footer)`, a compound asking for a section that is
  also a header. Still valid CSS, still parses, matches nothing. 59 rules in the bundle were
  re-meant this way. The CSS prune then removed them as unused — correctly, because by then
  they genuinely matched nothing — so the shipped file carried no trace of the rule at all,
  and the surface fell through to whatever generic rule was left.
- **Reproduce it anywhere:**
  `node -e "import('./lib/export/player-core.mjs').then(({minifyCss})=>console.log(minifyCss('.a :is(b){c:1}')))"`
  — the space is the whole bug.
- **Fix:** `:` now tightens on the RIGHT everywhere, and on the left only where a declaration's
  property name proves it is a declaration (the token immediately after a `{` or `;`). The
  selector side keeps its space. What it costs is nothing authored CSS here writes.
- **The general shape:** a minifier's contract is that meaning is preserved, and whitespace in
  a selector IS meaning. A transform that is "obviously safe" on declarations is not
  automatically safe on the other half of the grammar it runs over — and this one failed
  silently in both directions, because the output parsed and the prune then made the evidence
  disappear.

## A baked diagram label went dark-on-dark after the player's toggle

- **Symptom:** In an exported `.html` player, an EDGE label ("a case fails", "yes"/"no")
  is fine as exported and near-invisible after the viewer taps the light/dark toggle —
  around **1.1:1**. Node and container labels on the same diagram are fine.
- **Cause:** the label's halo. `foreignObjectToText` rewrites a Mermaid label into native
  `<text>` plus a `<rect>` carrying the label's HTML background, and that rect was written
  as a raw literal — the ONE paint in the bake that skipped the scheme-token matcher every
  other paint goes through. Mermaid paints an edge label's halo from the slide canvas, so
  it froze at the export scheme while the ink above it kept following
  `.label tspan:not(.lp-own-ink){fill:var(--text-heading)!important}`. Dark ink, dark halo.
- **Fix:** the halo is matched against the same follow-set (`followToken`), so it ships as
  `fill:var(--bg)` and moves with the toggle. When a halo matches NO token (an author's own
  background) the ink above it is frozen to its bake-time literal and marked `lp-own-ink`
  instead — frozen together. `lib/plugins/chart-family/shared/standalone-svg.js`.
- **The general shape:** in a document with a runtime theme toggle, "frozen" and
  "following" are both fine; a frozen surface under a following ink is not. Freezing on
  ambiguity is not the safe default here — it was measured as strictly worse than the bug.

## `--strip-notes` deleted a comment out of a code fence

- **Symptom:** A deck that DOCUMENTS the note syntax exports with `--strip-notes` and the
  recipient re-imports a deck whose ```markdown sample has lost a line — while the slide
  they can see still shows it. Source destruction, not a leak.
- **Cause:** `stripNotesFromSource` matched whole-body set membership with no notion of
  where a comment sits, so any `<!-- X -->` ANYWHERE in the source was removed when `X`
  was a note body somewhere else — including inside a fenced block or an inline span.
- **Fix:** the scrub is position-aware. It shares `maskCodeRegions` with the envelope
  audit (which already had to skip the same regions to avoid a false privacy alarm), and
  removes a comment only where a note can actually live. A comment inside a code region
  can never be the secret the strip exists to protect: the audience is reading it off the
  slide. `lib/authoring/notes-core.js`.

## `--strip-notes` could not remove a note that opens with a directive keyword

- **Symptom:** `<!-- color: we should discuss the palette -->` survives a `--strip-notes`
  export verbatim — in the envelope source AND on the section as `data-color` / `--color`.
- **Cause:** the engine's directive test accepts ANY value after `key:`, so this is
  consumed as the deck-scope `color` directive. It never reaches rendered HTML, so it
  never enters the note set, so the source scrub has nothing to match.
- **Fix (a report, not a scrub):** the envelope audit now reports a directive whose value
  reads as prose — checked only for the directives whose value domain is tight enough to
  tell (`color`, `backgroundColor`, `theme`, `size`, `lang`, `marp`, `paginate`); free-text
  ones like `header:` are indistinguishable from prose and are never reported. Scrubbing it
  instead would corrupt every deck using the ordinary `<!-- paginate: true -->` idiom, and
  would not close the leak anyway, because the engine bakes the value onto the section. Only
  the author can fix it, by rewording the note — which is what the warning asks for.
  `lib/authoring/notes-core.js` › `directiveShapedProse`; `design/skills/speaker-notes.md`.

## `--strip-notes` shipped the note anyway — in the `.pptx`, and in the raster PDF's sidecar

- **Symptom:** `feybon deck.md out.pptx --strip-notes` produces a file whose
  `ppt/notesSlides/*.xml` still carries the speaker text, where PowerPoint shows it to
  anyone who opens the file. Same flag, same deck, `--raster` or `--paper`: the
  `<out>.notes.txt` sidecar carries it too, and the run's own log line claims "3 slides
  with speaker notes" on the render that just stripped all three.
- **Cause:** the emulator materializes two arrays — `slideNotes` (as authored) and
  `materializedNotes` (all-null under `--strip-notes`) — and each writer picks one. Three
  call sites still read `slideNotes`. Coverage was per-path, so each export path had its
  own test and a path nobody thought about was simply untested.
- **Fix:** every writer takes `materializedNotes`. The durable guard is
  `test/integration/export/strip-notes-every-format.test.js`, which drives ONE deck to
  every row of the emulator's closed `OUT_FORMATS` table — and to the flag variants that
  select a different write path, since the sidecar leak was in `.pdf`, the same table row
  as the vector path that was already correct. Adding a format row without a case fails
  the suite by name.
- **When you write that test yourself, do not grep the PDF.** `embedNotesInPdf` writes the
  note as an annotation and pdf-lib deflates the object stream carrying it, so a raw byte
  scan of a definitely-leaking PDF returns ZERO hits. Inflate every `stream…endstream`
  first. The same suite carries a control render WITHOUT the flag for exactly this reason:
  a probe that cannot see the note when it IS there proves nothing when it is gone.

## The exported player told the recipient a deck HAD notes, after `--strip-notes` removed them

- **Symptom:** a `--player` export made with `--strip-notes` carries no note text, but
  pressing `n` in Present view still slides up a 65px sheet reading "No notes for this
  slide." The recipient learns the deck had notes — which is what the flag exists to prevent.
- **Cause:** `player-core.mjs` hid the notes BUTTON when the file carried no
  `aside.feybon-notes`, but left the panel in the layout and the `n` key handler live.
- **Fix:** `hasNotes` gates the button, the panel and the key together. Verified on a real
  browser, not a harness (HARD RULE #23): panel `display:none`, `n` inert, 0px.
  `lib/export/player-core.mjs`.
- **A second tell in the same class, found by review:** the `feybon-doc` envelope's `notes`
  field was `!STRIP_NOTES` — set from the FLAG, not from the artifact. It sits in plain base64
  at the bottom of the shared file, so a deck that never had a note said `true` and only a
  stripped one said `false`: a one-bit answer to "were there notes here?". It now reads the
  materialized array, so both cases say `false`. Two writers, both changed —
  `feybon.js` and `docs/src/components/studio/share-export.ts`.
- **A third tell in the same class, now closed (#1985).** Stripping used to remove the comment
  NODE from already-rendered HTML and leave the whitespace around it, so re-rendering the deck's
  own embedded source and diffing showed a one-byte-per-slide residue naming WHICH slides
  carried a note — computable from the shipped file alone. The fix is NOT whitespace surgery in
  `stripCommentNodes`: that sits on the render path for every deck, and already-rendered HTML
  cannot tell a block comment from an inline one, so consuming the trailing newline would join
  two words in `a<!-- n -->\nb`. Instead `--strip-notes` scrubs the SOURCE and renders that —
  removing the comment before markdown-it ever sees it, which is how `directives.js` has always
  kept a consumed directive from leaving a trace. Costs one extra engine render on this flag's
  path only. Both writers changed, so the two paths stay in step — `feybon.js`
  ("PASS 2") and the Studio's Webpage export, whose half of the measurement lives in
  `docs/src/components/studio/strip-notes-guard.ts` (loaded on demand from `share-export.ts`;
  it is off the studio route's eager bundle deliberately). Pinned by
  `test/integration/export/strip-notes-no-fingerprint.test.js`, which exports the fixture and a
  committed note-free twin and compares the rendered section bytes.
- **A whole-line cut is not enough on its own, and the review of the fix found both halves.**
  (1) Taking only the note's line leaves the author's blank lines on BOTH sides, so a note
  between two blanks leaves a `\n\n\n` run in the embedded source. That was measured on 16 of
  the 23 decks this repo ships with notes, and it is a CHEAPER tell than the one #1985 closed —
  `grep -c` on the shipped file, no re-render needed. So a note between two blank lines takes one
  of them with it. (2) A comment line is an HTML BLOCK, so deleting it moves the deck: measured
  on the real CLI, `Some text` / `<!-- note -->` / `---` exported 3 slides where the author wrote
  2 (`Some text\n---` is a setext H2), and the `.vtt` bound the author's front-matter caption for
  slide 2 onto the phantom; separately, two paragraphs merged into one with a `<br>`. So a note
  between two lines of TEXT is replaced by a blank line, keeping the boundary. All three cases
  converge on `text\n\ntext`, which is why no shape is left that says a note was here.
- **And the export is fail-closed on fidelity.** Pass 2 renders a different markdown document,
  and no comment in this file can prove markdown-it will agree. So both paths compare the two
  renders ignoring whitespace — whitespace being exactly what pass 2 exists to drop. There are
  TWO candidate cuts and the right one is deck-dependent: a note above a `---` needs a blank line
  left in its place, a note indented inside a list item needs the line simply gone (a blank there
  turns a tight list loose). So both are rendered and the matching one is kept — and the SOURCE
  that ships is the one that was rendered, which review found was not true of the first cut: the
  envelope was scrubbed on an unguarded path, so a fallback shipped authored slides beside a
  restructured source and the "verbatim source for lossless re-import" re-imported as a different
  deck. If neither cut matches (a note at column 0 between two list items, where the comment is
  what splits them), the SLIDES ship as written and the warning says the embedded source will
  differ — because on such a deck no removal preserves the boundary. All 23 shipped noted decks
  take the first cut.
- **The two paths share the CANDIDATE LIST, not just the idea of one.** They are separate
  implementations in separate runtimes — a CJS CLI and a browser TS module — and the first port
  of the measurement to the Studio was a hand-written copy with nothing holding the two together,
  which is the mechanism that produced the divergence in the first place. The one piece they must
  agree on is the ordered candidates, so it is `notesCore.SCRUB_BOUNDARIES` and both read it
  from there. `test/unit/authoring/notes-core.test.js` fails if either caller writes the literal
  out again; `docs/src/components/studio/strip-notes-guard.test.ts` pins the three outcomes
  (preserve wins, drop wins, neither does) — without it, narrowing the loop back to one cut left
  every gate in the tree green, the strip-notes e2e included, because that spec asserts only that
  the note text is gone and that is true on all three.
- **`--strip-say` (then `--strip-captions`) carried the same tell for one release, and closing it merged the two
  passes (#2003).** The #1985 fix was note-only: `stripSayFromSource` (then `stripCaptionsFromSource`) stayed a span-only
  replace and nothing re-rendered from it, so the caption comment's line was left behind as an
  empty one AND the authored render still went through `stripCommentNodes`. Measured on a
  three-slide deck — one caption, one note, one neither — exported with both flags and diffed
  against a re-render of its own envelope source: the captioned slide differed from its
  neighbors by one byte, and the note channel was clean. `--strip-say` alone had it too.
  The fix gives the caption strip the same line-aware cut (both now go through one
  `removeCommentSpans` in `notes-core.js`, so the channels cannot drift apart again) and makes
  pass 2 render the composed source the export actually ships — under ONE measured cut for both
  channels, since they scrub one document. Two separately measured cuts would each describe a
  document nothing renders. Pinned by the caption arms of
  `test/integration/export/strip-notes-no-fingerprint.test.js`, against a committed
  caption-free twin.
- **"The two comment classes are disjoint, so the order is free" is HALF a truth, and the half
  it misses reintroduced the fingerprint.** Chaining the strips — scrub notes, then scrub
  captions — is what shipped first. Disjoint BODIES is real (a `say:` body is never a note
  body) and it is not the whole interaction: once both cuts became line-aware the two channels
  meet through BLANK-LINE ACCOUNTING. The first scrub takes a line and, under `preserve`, may
  leave an empty one, so the second reads neighbors the author never wrote. Measured by an
  independent checker: 350 of 13,122 (source × cut) pairs come out differently depending which
  scrub runs first, and a note comment sitting directly above a caption comment shipped a 1-byte
  residue against the deck written with neither. The fix is `stripChannelsFromSource` — ONE pass
  with a combined predicate, so every comment is judged against the source's own neighbors and
  there is no order left to get wrong. `notes-core.test.js` pins the divergence as a guard: if
  chaining ever stops being order-dependent, that test says so rather than passing quietly. (It
  pinned one hand-picked shape until #2039 made that shape converge; it searches a corpus now —
  see two bullets down.)
- **That residue is now closed, and it was never the tie-break's to close (#2039).** It was
  recorded here as "two whole-line comments at the END of the input leave one blank under
  `preserve`, and `drop` reproduces the counterfactual" — which reads as a `preserve`/`drop`
  question and is why it sat unfixed. It is not one. End-of-file counts as blank on the RIGHT,
  but it is the file *ending*, not a line that can be taken, so `prevBlank && nextBlank`'s "one
  of the two blanks goes too" consumed **nothing** and the blank ABOVE the trailing comment
  survived. The two-comment shape only made that visible: with ONE comment that already has a
  blank line above it, `A\n\n<!-- n -->\n` came out `A\n\n` under **both** cuts, because the
  boundary argument is not consulted on that branch at all. No choice of tie-break reaches it.
  At end of input the WHOLE trailing run of blank lines comes off, from either side — there is no
  block below for any of it to be separating, so every variant lands on `text\n`. That is more
  than the counterfactual strictly requires, and it is the anti-fingerprint answer: 1318 of the
  1325 markdown files here end with a single newline, so a trailing blank is itself the anomaly.
  `removeCommentSpans` in `lib/authoring/notes-core.js`.
- **"End of input" is not "the comment's newline is the last byte", and getting that wrong put
  the residue straight back.** The first cut keyed on `nl2 === -1`. A file ending with a BLANK
  LINE after the comment still has a newline to find, so the ordinary blank-below branch fired,
  took the blank below and left the one above — same residue, one keystroke away, on
  `examples/kaizen-craftsmanship.md`, which ships. The test is whether the REMAINDER is all
  whitespace. **And the whitespace class is `[ \t\r\n]`, not `\s`:** `\s` also matches U+00A0,
  U+3000, U+FEFF and the vertical tab, none of which markdown reads as a blank line, so a deck
  ending in a non-breaking-space paragraph lost a whole `<p>`. Worse, the differential fuzz that
  cleared the change used `/\s+/` as its comparator — **the bug and the check shared a character
  class**, so the oracle reported "no content change" on the exact input that changed content.
  When a fuzz oracle normalizes, it must not normalize using the thing under test.
- **A `measured` flag that skips its own no-op path turns a privacy warning into noise.**
  `attachmentCut` reports whether the boundary it used was measured, and inherits that from pass
  2 — but pass 2's early return for "this deck has nothing either flag removes" set the boundary
  without recording that the question was settled. So `--embed-source --strip-notes` on a deck
  with **no comments at all** told the author to move a comment out of a list. Nothing covered
  the flag's no-op path, so 8001 unit tests and the whole export tier stayed green over it. A
  warning that fires when nothing is wrong is how a privacy flag's real warnings stop being read.
- **The measurement that found it is the repo's own twin fixture, and the reason it hid for two
  releases is that the guard compares RENDERS.** `test/fixtures/strip-notes-deck-no-notes.md` is
  committed precisely as the deck "a person would have written with nothing to say", so it IS
  the counterfactual — and the scrubbed source missed it by exactly one byte, under both cuts.
  `strip-notes-no-fingerprint.test.js` could not see that: it compares rendered sections, and a
  trailing blank line renders identically. Neither did the `\n\n\n` probe, since one blank is not
  a run. **When the artifact is the bytes, assert on the bytes** — the byte comparison against
  both twins now lives in `test/unit/authoring/notes-core.test.js`. Verified end to end on the
  real CLI, not the kernel: `--embed-source --strip-notes` on the fixture attached 204 bytes
  ending `Closing.\n\n` before and 203 bytes byte-identical to the twin after.
- **Closing it made the `#2003` chaining guard stop measuring, exactly as that guard predicted —
  and then did it twice more.** Its comment said "if this shape stops diverging, this test is no
  longer measuring anything", and the end-of-input fix is what made the two orders agree on it.
  The replacement went quiet when the rule was widened to cover a blank line *after* the comment;
  its replacement went quiet again when the whole trailing run started coming off. Three literals
  died inside one change, each still passing as an assertion while measuring nothing — which is
  the argument for the guard being a **search over a corpus** that reports its own silence.
  **This page deliberately does not name the surviving shape.** A fourth attempt to do so was
  already stale by the time it was written: the shape moved from end-of-file to mid-deck, and a
  reader trusting this sentence would have been checking a literal that converges. The current one
  lives in `test/unit/authoring/notes-core.test.js`, next to the search that finds it, which is
  the only place that cannot go stale without going red. The count is in the test for the same
  reason; a bigger number from a throwaway sweep is a figure nobody can re-derive.
- **The natural way to tidy the FRONT-MATTER half's leftovers is an exponential regex, and the
  input that proves it is not the one you would guess.** (A different residue from the one above:
  this is the blank tail a removed `say:` block leaves in the rebuilt front matter, not the
  comment cut's end-of-input case.) Dropping what a removed `say:` block leaves behind reads
  as one regex over the rejoined body — `/(?:[ \t]*(?:\r\n|\r|\n))*$/` — and CodeQL failed the
  PR that shipped it. It has two backtracking behaviors. Polynomial on a long run of spaces with
  no newline (10k 163 ms, 20k 627 ms, 40k 2.5 s, 80k 10 s) is the one you find by reaching for a
  big string. The one that matters is EXPONENTIAL on repetitions of `\r\n`: the alternation is
  ambiguous — `\r\n` matches either as its own branch or as `\r` then `\n` on the next turn of
  the outer `*` — so a failing tail forces a 2^n search. 20 pairs 100 ms, 22 pairs 400 ms, 24
  pairs 1.6 s, i.e. **48 characters for a second and a half**; a hostile deck needs no size at
  all. **Do not over-generalize this to every tail regex, though — the ambiguity is the cause,
  not the `*` over a tail.** `/(?:[ \t]*\r?\n)+$/` was rejected once on this page's authority and
  the reasoning was wrong: `\r?\n` has one parse per segment, so it is not exponential (0.01 ms
  where the alternation form takes 5.9 s). It is merely QUADRATIC — 78 ms at 5k CRLF pairs, 36 s
  at 100k — which is still reason enough not to ship it, but the reason is the polynomial arm,
  not the exponential one. `trimTrailingBlankLines` uses a backward index scan instead (3.6 ms at
  100k, 15 ms at a million), which is the same answer as `stripSayFrontMatter`'s line array.
  A regression test written against the SPACES shape passes at any realistic size while the
  exponential bug is live, which is why the arm in `notes-core.test.js` uses `\r\n`. The fix is
  not a cleverer regex: `stripSayFrontMatter` trims the line ARRAY it already has, which is
  linear on both (100k `\r\n` pairs in 99 ms). Same hazard class as the comment matcher's own
  quadratic note at the top of that file — this file has now produced it twice.
- **A scrub that rewrites front matter must scope the rewrite to the block it removed.** The
  first cut of the front-matter half normalized the rebuilt body's tail unconditionally, on the
  belief that `FRONT_MATTER_BLOCK`'s close fence always carries the last body line's terminator
  so `body` can never end with one. It can: the close group is a single `\r?\n---`, so an
  author's BLANK LINE before the fence leaves that newline inside `body`. A deck with **no
  `say:` key at all** then came back a byte shorter — `palettes/palette-audit.md`, shipped
  here, was the measured case — and a deck with an EMPTY front matter lost the whole fence.
  Neither changes the render, so the fidelity guard cannot see either, and the envelope's
  "verbatim source for lossless re-import" quietly was not. A source with no top-level
  `say:` key now returns byte-identical from an early return, pinned across all 1306 `.md`
  files in the tree.
- **Front matter is part of the caption strip, and therefore part of pass 2's input.**
  `--strip-say` also drops the top-level `say:` map, so pass 2 renders a deck with
  different front matter. That is intended — it is why the map's text cannot survive in the
  envelope — and the fidelity guard covers it: the map is not a directive, so the rendered
  sections are unchanged and the two passes agree. A future front-matter key that DOES affect
  the render would show up as a guard fallback, not as a silent difference.

## The PDF's embedded source was scrubbed under a cut measured on a different document

- **Symptom:** none yet, on any deck in this tree — which is the point of the entry. `feybon
  deck.md out.pdf --embed-source --strip-notes` attaches Markdown cut under a boundary that was
  chosen by rendering something else, so on the deck where the two disagree the attachment either
  re-imports restructured or keeps the one-byte residue the flag exists to remove, and nothing
  reports it.
- **Cause:** two documents, one measurement. `strippedSlidesOrAuthored` measures the cut against
  `rawMd` — the source AFTER the Mermaid pre-render and the auto-glossary append — because that
  is what pass 2 renders and what the player envelope ships. `--embed-source` attaches `md`, the
  deck as the author wrote it, so the artifact round-trips to an editable deck rather than to
  machine-expanded output. That difference is deliberate and correct; applying `scrubBoundary` to
  `md` anyway was not. The fidelity guard never saw the attached document.
- **Fix:** `notesCore.measureScrubBoundary` in `lib/authoring/notes-core.js`, three steps
  cheapest-first, because the expensive one is reached by no deck here. (`attachmentCut()` in
  `feybon.js` is now just the call site that supplies the two documents and injects the
  scrub and the render — the decision moved into the kernel so its branches could be asserted
  against synthetic documents, which needs no deck whose pre-render moves a comment's own
  neighbors. No such deck was ever found.) (1) `md === rawMd` — the measurement is *of* this
  document. (2) The two cuts produce the same bytes on `md`, so the choice cannot change what
  ships; two string scrubs, no render. **This covers every pre-processed file in the tree** — 45
  markdown files carry a comment and get pre-processed (42 decks, the rest prose docs that are
  never exported), and on none of them does the cut choice change the bytes. The exposure was
  structural, not live. Count the fence the way CommonMark does (`/^ {0,3}```{3,} *mermaid/m`): a
  bare substring match reports 51, because it also counts files that merely *document* the fence
  in a code sample and never trigger the pre-render. (3) Only otherwise, render `md` and each cut of it and keep the one that
  reproduces it; fail-closed, with the same block-boundary warning pass 2 gives, worded for the
  attachment. The only file in the tree that reaches step 3 is the fixture added to exercise it.
- **The general shape:** a measurement is about the document it was taken on. When one export
  writes the same source into two artifacts and pre-processing sits between them, "we already
  measured this" is a claim about the *other* file.

## A `tier:` / `galleryAuthored:` pragma shipped as the speaker note in every format

- **Symptom:** an exemplar deck exports and its presenter-notes field reads
  `"tier: short\n\ntier: standard\n\ntier: full…"`. A slide whose author never wrote a note
  ships one anyway, made of internal build markers — and where the author DID write a note,
  the pragma is prepended to it.
- **Cause:** the engine consumes only its own KNOWN directives; every other `key: value`
  comment survives into the rendered section, and `noteBodiesFromHtml` lifts any surviving
  comment as a speaker note. Feybon's own pragmas are not Marpit's, so the
  `MAGIC_COMMENT_MATCHERS` exclusion set — copied verbatim from Marpit and locked there by a
  parity test — never covered them.
- **Fix:** a separate `FEYBON_PRAGMA_MATCHERS` set beside it, covering `tier:`,
  `galleryAuthored:` and the comment form of the `color-mode:` register. Every matcher is
  VALUE-CONSTRAINED where a prose reading is possible (`tier:` takes only the three tier
  names), because over-stripping is the expensive failure: it eats a real note silently and
  the author has no way to tell what ate it. `lib/authoring/notes-core.js` ›
  `isFeybonPragma`.

## A Studio PDF drew a pill over the end of its caption

- **Symptom:** in a Studio PDF export (not the CLI's), an inline pill after a caption draws
  over the caption's last letters: kpi slide 4 of `examples/studio-present.md`, the `OPS` /
  `GAP` pills over "…CHROME", "…QUARTER", "…HEAD", light and dark alike. The live preview and
  the CLI PDF are right.
- **Cause:** the shared writer (`lib/core/pdf-compose`) draws text as vectors where the LIVE
  page measured it, and photographs everything else. The Studio's camera is html-to-image,
  which re-lays the slide out in an SVG image after copying computed styles, and its copier
  sets every `font-size` to `floor(px) - 0.1`: a 14.976px caption is photographed at 13.9px,
  ends about 13px early, and a pill placed by the text flow moves left with it. The vector
  caption stays put, so the photo's pill lands on it. Exact font sizes do not fix it: the
  clone then WRAPS the caption, because a content-sized box is serialized a hair narrower than
  its content, which is why html-to-image shrinks in the first place.
- **Status (2026-10-25):** the Studio's picture is now taken by the shared slide camera (`lib/core/slide-camera.mjs`), which
  does not copy styles or floor font sizes, so this drift no longer occurs; the chip fix below stays as a camera-independent guard.
- **Fix:** `read-slide.mjs` › `chipOf`: a box placed by the text flow (inline-level, or a flex
  / grid item beside its parent's own text) whose content is only text the PDF draws gets its
  fill and border drawn as vectors at its live box, and `hideDrawn` takes both out of the
  photo. No camera's text metrics can move what the photo no longer carries. Anything the
  chip test refuses (a shadow, a wrap, a cover, an undrawn word, a link underline) stays in the photo, counted
  as `chip-<why>`. `test/integration/export/pdf-inline-chip.test.js` checks the photo, since
  the CLI's camera never drifted and its page alone cannot tell the designs apart.

## A 4K deck's PDF changes bytes from run to run when the machine is busy

- **Symptom:** two CLI renders of one commit differ, by a few dozen bytes and a few thousand
  pixels on one or a handful of pages, different pages each run. `tools/pixel-check.js diff`
  reports a DIFF on `examples/system-design-foundations` (234 pages, `size: 4K`) with no code
  change. Nothing is visible: every differing pixel matches within 5% color tolerance (one
  pixel of 18,194 on the worst page measured). Seen only on 4K decks, and only under CPU load:
  three concurrent renders of `gallery-jargon` (58 pages, 4K) gave three different PDFs, while
  three of `split-envelope` (52 pages, portrait) were byte-identical.
- **Cause:** the PDF writer photographs what it does not draw as vectors (pipeline.md § 4a0),
  and caps a photo at 2560 px on the long edge. On a 4K slide the CLI's camera
  (`feybon.js`, the `__feybonPdfPhoto` binding) gets there by setting Chrome's
  `deviceScaleFactor` to 0.667 and taking a screenshot. A screenshot at that fractional scale
  is not deterministic when the machine is busy: content streams, fonts and vectors are
  identical across runs, and only the page's photo XObject differs, in the anti-aliasing of
  small separately painted pieces (a callout's mono label, a dashed rule, mask-drawn marks).
  Waiting two animation frames after the scale change did not fix it (four distinct outputs in
  six renders); waiting 150 ms only made it rarer (three in six).
- **What pins it, measured (six renders, three at a time, all byte-identical):** take the photo
  at `deviceScaleFactor` 1 instead. Kept at 3840 px, that costs +10% to +18% render time and
  +73% to +83% file size (system-design-foundations 11.7 MB → 20.3 MB). Downsampled to 2560 px
  in the page (`createImageBitmap` with `resizeQuality: 'high'`, the 1x photo taken with the fast
  PNG encoder) it keeps today's file size and costs +63% to +73% render time (gallery-jargon
  18.1 s → 31.4 s, system-design-foundations 80 s → 130.5 s). Either changes the bytes of every
  4K export, and the owner chose neither (2026-10-06, PR #2563): the drift is invisible, and the
  cost lands on every 4K export to fix what only a pixel gate sees. So run a pixel gate on a 4K
  deck on an idle machine, and read a 4K DIFF whose pixels all vanish at `compare -fuzz 5%` as
  this, not as a regression.

## A Studio export saves as a UUID (`76f752a8-….html`) in Firefox

**Symptom** — An export lands named like `76f752a8-f837-4922-a860-7cda2b89453a.html`: the
right extension, a UUID for a name. The owner hit it on an **iPhone 15 Pro in Firefox for
iOS**, for every format. Desktop Firefox shows the same shape whenever a browser drops the
`download` hint, and its PDF viewer titled the Print panel's 2-up/4-up/handout tab
`… - <uuid>` and saved it as `document.pdf`.

**Cause** — A `blob:` URL ends in a UUID, and the exports named the file only through the
anchor's `download` attribute. Two separate paths lose it:

- **Firefox (and Chrome, Edge, …) on iOS.** Every iOS browser is Safari's engine, and the
  non-Safari ones save a page's download with their own script. Firefox for iOS's
  `DownloadHelper.js` (mozilla-mobile/firefox-ios) intercepts the click and, for a `blob:`
  URL, takes the name from a `Content-Disposition` header or else
  `url.split("/").pop()` — the UUID. Its click handler passes `event.target.download`, but
  the function never reads that argument. **No page-side name survives this path**: a
  `File`-backed URL did not help on the owner's iPhone.
- **Desktop Firefox, whenever the hint is dropped.** Measured in a plain Firefox 142 writing
  to its own download folder: hint dropped + `Blob` URL → `tmueBFT2.pptx`; hint dropped +
  `File` URL → the File's name. Its PDF viewer reads the same name for the tab title and Save.

**Mitigation** — Every save goes through `docs/src/components/studio/download.js`:

- It builds the URL from a `File` named like the download (`namedFileUrl`), keeps the
  `download` attribute, and revokes the URL a minute later rather than in the click's tick.
- On an iPhone or iPad — **every iOS browser, Safari included** (the owner's call: one native
  iOS save) — it loads `download-ios.js`, which clicks no link: it raises one
  "<name> is ready · Save" toast, and the tap opens the share sheet with the named `File`
  (files only — a `title` becomes a second "text" item in Save to Files); "Save to Files" keeps
  the name. Two taps, because iOS opens the sheet only inside a tap and an export finishes
  seconds after its tap — the same shape iOS Print uses. The Share sheet skips its own
  "ready." toast there, and retires the Save toast when the author changes format or closes it.
- The toaster sets `pointer-events: auto`: a Radix modal sets `pointer-events: none` on
  `<body>`, so a toast over the Share sheet showed and ignored every tap.
- A phone panel answers to the keyboard (`--kb` lift, `--vvh` height) only while a text field
  in it has focus (`panel.tsx`). Before, a visual viewport that shrank with nothing focused
  shrank and lifted the Share sheet to half height over the Studio after a Webpage export on
  the owner's iPhone. The e2e spec fakes that report with nothing focused and requires a
  full-height sheet.
- `download-ios.js` raises its toast through `notify.ts`'s `NOTIFY_ACTION_EVENT`, never by
  importing `notify`: a lazy chunk that imports `notify` splits it into a first-paint chunk of
  its own (measured +1,239 B gz on the Studio, +460 B on the Playground).
- `download.test.ts` pins both paths against real iOS user agents, and two censuses fail if
  any other file under `docs/src` names a download or makes a `blob:` URL outside the known
  Worker/CSS sites. The bug lived in five hand-rolled copies of the anchor click.

**Triggered by** — Share → any export; Library and workspace-backup downloads; the Print
panel's Download button and its 2-up / 4-up / Notes tab.

**Removable when** — never by default: the share sheet is the deliberate iOS save, not only a
workaround. The `File` naming costs nothing. `docs/e2e/export-filenames.spec.ts` drives both
paths on Chromium, Firefox and WebKit (iPhone 15 Pro, Safari / Firefox / Chrome user agents).

**Commits** — the commit that added this entry.

## A Studio export numbered every step, agenda line and tag `0`

- **Symptom:** in a Studio image export (PDF, PowerPoint, LibreOffice, Images), every number
  a slide draws with a CSS counter reads `0` or `00`: timeline discs, agenda and step numbers,
  card tags, and lettered milestones (`MILESTONE 0` where the slide says `MILESTONE A`). The
  live preview and every CLI export are right. On `examples/gallery-jargon.md`, 15 of 56 pages.
- **Cause:** html-to-image copies a node's computed style by walking the property names the
  browser LISTS for it, and Chrome's list of 384 leaves out `counter-reset`,
  `counter-increment` and `counter-set`. Its clone carried `content: counter(x)` with no
  counter ever reset or incremented, so each one read 0. It was never `content` being copied
  as a string.
- **Fix:** `lib/core/capture-style-properties.mjs` › `captureStyleProperties` passes
  html-to-image the browser's list plus the three counter properties, as
  `includeStyleProperties`, on every capture: the Studio's (`deck-export.js` › `captureOptions`),
  the Calco demo's (`/libraries/calco/`), and the composed PDF's html-to-image camera (`pdf-compose/compose.mjs`).
  html-to-image keeps the list from its FIRST call for the whole page, so every capture must
  pass the same one: route a new capture through that helper, never a bare `toPng`/`toCanvas`.
  Native list markers (`<ol start="3">`) are unaffected, measured.
- **Engines:** the fix holds outside Chromium. On 2026-10-07 the built Studio exported
  `examples/card-tags.md` in Firefox 142 and WebKit 26 (Playwright, the driver in
  `tools/bench-pdf-export.mjs`): the PDF and the picture `.pptx` draw the corner tags 1–4,
  `STEP 01`–`04` and an `agenda progress-2` list as 01, →, 03, 04, and the editable `.odp`
  carries the same shapes as Chromium's. WebKit does not need a separate code path.

## A Studio slide picture comes out shifted, framed or on a gray background

- **Symptom:** a PNG, PowerPoint or PDF photo from the Studio shows the slide inset a few pixels with a soft shadow, or on a
  light gray field, and the CLI's picture of the same slide does not.
- **Cause:** the slide camera (`lib/core/slide-camera.mjs`) clones the slide's ancestors so it inherits the deck's tokens, and
  the Studio's capture frame wraps slides in preview chrome (the slide frame: margin, shadow, background). A native screenshot
  of the slide never carried that chrome.
- **Fix:** every ancestor wrapper carries `__lc-wrap`, and `ISOLATE` strips its box (margin, padding, background, shadow,
  transform, size) with `!important` while leaving what inherits. A new kind of host chrome that survives that list is the
  place to look; add the property to `ISOLATE`.

## The build fails with `Expected ";" but found …` after a comment in `player-core.mjs`

- **Symptom:** `npm run build` stops at the player-core bundle with esbuild's `Expected ";" but found "<word>"`, pointing
  into the player's runtime script.
- **Cause:** the runtime script in `lib/export/player-core.mjs` is one template literal. A backtick in a `//` comment inside
  it (writing `` `name` `` as code) ends the literal there.
- **Fix:** write names in those comments without backticks. `${` inside the script has the same effect.

## The packed player golden differs between the CLI and the Studio host

- **Symptom:** `test/integration/export/player-host-parity.test.js` gives two different byte counts, one for each host,
  right after a change to `lib/export/player-core.mjs`.
- **Cause:** the Studio host reads the generated player-core bundle, which only `npm run build` refreshes. A stale bundle
  packs the old player.
- **Fix:** run `npm run build`, then the test. Both hosts then agree, and the value to bless is that one.

## The player's menu radio dot sits 1px off the Studio's in the parity check

- **Symptom:** `docs/e2e/control-parity.spec.ts` shows a ring of differing pixels around a menu row's dot.
- **Cause:** Radix's `ItemIndicator` wraps the dot's svg in an inline span, so the line box sets where the dot lands.
  An svg placed straight in `.lx-ctl-indicator` sits 1px higher.
- **Fix:** keep the player's dot inside an inner `<span>`, as `lensMenu` in `player-core.mjs` draws it.
