# Gotchas — Fonts and emoji

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## A rendered PDF shows serif/fallback type, not the design fonts

- **Symptom:** A committed deck PDF (e.g. `examples/sketch.pdf`) opens
  with serif headings and a plain sans body — none of the design's
  Playfair/Outfit, or under `sketch` none of the Caveat/Shantell hand
  type. It looks the same no matter where you open the PDF.
- **Cause:** Fonts are embedded into a PDF **at render time**, never
  fetched when viewed. The engine loads its faces from a Google-Fonts
  `<link>`/`@import`, which needs the network. A render with no network
  — a local render offline — silently embeds a system
  fallback instead. In the **cloud sandbox** specifically the network is
  present but a **TLS-intercepting (MITM) proxy** sits in front of CDNs,
  so the webfont fetch fails the certificate check and falls back the
  same way — i.e. "the sandbox has network" does not mean CDN webfonts
  resolve. The page-count tests don't catch it (font
  swaps don't change slide count), so the broken PDF ships green. The
  trap: "open it on a networked device and the fonts resolve" is FALSE
  — a fallback-font PDF is fallback forever.
- **Fix:** `lattice.js` base64-injects the self-hosted woff2 in
  `assets/fonts/` (Caveat, Shantell Sans, Outfit) as an inline
  `@font-face` block that wins over the `@import`, and waits on
  `document.fonts` before `page.pdf()`. So the repo's own renders embed
  the real type offline. `assets/` is excluded from the npm tarball, so
  the shipped bin still uses Google fonts for end users.
- **Coverage:** the whole engine stack is self-hosted — Playfair Display
  (incl. italics), Outfit, JetBrains Mono, Caveat, Shantell Sans — so a
  network-less render embeds every face. To add a weight/family, drop its woff2
  into `assets/fonts/`, add a row to `SELF_HOSTED_FACES`, **and** vendor it for
  the web-export path too (`docs/src/playground/font-embed.js` + its `./fonts/`).
  The `fonts:check` gate (`tools/check-fonts.js`, run by `build:check` and
  pre-commit) enforces that the `@import` demand and both offline supplies stay
  in lockstep — half-update one and the build fails.
- **Verify the right way:** check the *rendered pixels* (rasterize a
  page), not `pdffonts`/`get_fonts()` — a subset-embedded face often
  reports an empty name and reads as "missing" when it's actually there.

## Studio PDF/PPTX export shows fallback type on some slides

- **Symptom:** A deck exported from the docs-site Studio (Share →
  PDF or PowerPoint) renders *most* type correctly but a face drops to a
  system fallback on a subset of slides — classically, a `finish: sketch`
  deck keeps its Caveat headings but the Shantell Sans **body** goes clean
  Outfit. The live preview looks right; only the exported file is wrong.
  This is the **web-export** twin of the offline-font fallback gotcha
  above ("A rendered PDF shows serif/fallback type") — same symptom,
  different render path and fix.
- **Cause:** The image exporters (`docs/src/components/studio/export/deck-
  export.js`) rasterize every slide through `html-to-image`, including
  off-screen ones they force-visible mid-loop. Marp's template lazy-loads
  each web-font face only when the *active* slide needs it, and the export
  awaited `document.fonts.ready` **once**, up front — before those
  off-screen slides requested their faces. A face first needed by an
  off-screen slide hadn't finished loading from Google Fonts when its slide
  rasterized, so that slide baked in a fallback. Headings survived only
  because a bookend slide was active at export time. Letting
  `html-to-image` chase the cross-origin Google-Fonts `@import` itself is
  also unreliable (its `cssRules` read is CORS-blocked).
- **Fix:** `docs/src/playground/font-embed.js` vendors every engine text
  face (latin subset, in `docs/src/playground/fonts/`), builds **one**
  data-URI `@font-face` sheet, and hands it to every `html-to-image` call
  as `fontEmbedCSS` — so each rasterized slide is self-contained, no
  network, no race. It also injects the faces into the preview doc and
  awaits them so the cloned nodes lay out with real metrics. The module is
  lazy-`import()`ed (its `.woff2` imports aren't Node-loadable, which would
  break the export module's unit tests). Covers PDF + PPTX (shared
  rasterizer); the vector `Print` path renders through the browser's own
  engine and was never affected.
- **Verify the right way:** rasterize a body slide of an exported sketch
  deck and read the pixels — `pdffonts` is useless here (the export is an
  *image* PDF; text is baked into PNGs, not embedded as PDF fonts).
- **Note:** This is docs-export-scoped. The published engine and its
  Google-Fonts `@import` are unchanged; npm consumers load from Google.

## Studio / playground LIVE PREVIEW shows hand-body decks in a system sans

- **Symptom:** A `finish: sketch` deck in the docs-site live preview shows
  hand-drawn *headings* but a clean-sans *body* (and clean eyebrows, pills,
  bullets) — it looks like "only headings are styled." It is the same
  fallback-asymmetry as the export, but visible on screen, before any export.
- **Cause:** The preview renders each slide into an `srcdoc` iframe whose
  `<style>` is `frame-CSS + theme-CSS` concatenated. The engine's Google-Fonts
  `@import` rides at the top of the theme CSS, but once it's concatenated
  **after** the frame rules it is no longer the first rule in the sheet — and
  **CSS silently ignores an `@import` that isn't first.** So the iframe
  registers *none* of its own webfonts; it renders only the faces the **parent
  docs page** already loaded into the shared same-origin font cache
  (Playfair/Outfit/JetBrains, from `styles/landing.css`). The docs UI never
  loads Caveat/Shantell, so the sketch faces are simply absent in the iframe —
  headings fall to the system hand font in the `--sketch-font-display` stack
  (`'Bradley Hand', cursive`) and so still *look* hand, while body falls to
  `system-ui, sans-serif` and looks clean. The split is a fallback artifact, not
  a missing CSS rule: the token re-pointing (`--font-body` → Shantell) is
  correct and reaches every element; the font just wasn't loaded.
- **Diagnosis tip:** In the iframe, `document.fonts` will list KaTeX faces but
  **not** Caveat/Shantell/Outfit/Playfair, and `document.fonts.load("16px
  'Shantell Sans'")` resolves to `0 face(s)` — proof the face isn't registered.
  `document.fonts.check(...)` is a trap here: it returns `true` for an
  unregistered family (it reports the system fallback as "ready").
- **Fix:** Register the vendored faces in the iframe directly. The preview host
  passes a `@font-face` block (built from `previewFontFaceCss()`, referencing the
  bundled woff2 by URL) through `data.previewFontCss` into `writeFrame`'s srcdoc;
  `single-slide-render.ts` (hero / restyle / field-card islands / specimens)
  lazy-imports the same builder.
  The faces are now genuinely present in the iframe regardless of the inert
  `@import` or what the parent loaded.

## Color emoji is a hosted font now; an old install note still applies to the Marp paths

- **Symptom:** Emoji look different from machine to machine, or (on a bare host with no emoji font) render as monochrome glyphs or tofu boxes (▯).
- **Cause:** The owned paths emit emoji as plain unicode text, unlike the marp-core surfaces, which rewrite them to twemoji `<img>`
  (see "Marp Core wraps emoji in `<img class="emoji">`" in `marp.md`). Until 2026-10-26 the engine relied on an INSTALLED color emoji font.
  Noto Color Emoji now ships in `dist/lattice.css` as 11 unicode-range woff2 slices and leads every emoji fallback, so the owned
  paths draw it from our own bytes and no installed font is needed (`engineering/pipeline.md` §4a3).
- **Still true:** a host whose browser ignores `@font-face` for emoji presentation sequences uses its platform emoji font, and
  PowerPoint/LibreOffice draw an emoji typed into an editable file with the machine's own font. The marp-core surfaces never see our slices.
- **How much a file carries** is the author's choice: `font-embedding: exact-emoji` (default), `used-emoji`, `full-emoji`, `system-emoji`
  (`lib/core/font-policy.js`). `system-emoji` is the old behavior, in every format: a `.html` lets the viewer draw, and a PDF or picture export draws with the machine's own emoji font (a machine with none draws boxes).
- **Removable when:** never for the Office case; it is how those apps work.
- **See:** `engineering/decisions/2026-10-26-fonts-policy.md`; `engineering/decisions/2026-06-10-marp-replacement-proposal.md` (the twemoji-drop decision).

## Flex-centered caps read high in JetBrains Mono (and `text-box-trim` can't fix it here)

- **Symptom:** A pill/badge laid out as `display:inline-flex; align-items:center; line-height:1` in **JetBrains Mono** looks like its text sits slightly HIGH — more empty space below the glyphs than above — even though the box is centered. Adding `text-box-trim:trim-both; text-box-edge:cap alphabetic` (the spec-correct fix) changes nothing in the rendered PDF.
- **Cause:** `align-items:center` centers the line BOX, but a font's baseline sits asymmetrically inside it — the descender space below the baseline is reserved even for caps/digits that never use it. The magnitude is **font-specific**: JetBrains Mono seats caps badly (caps land ~7px high, mixed-case ~15px high, in a 60px test pill), while the body sans Outfit lands caps ~1px off — imperceptible. `text-box-trim` would trim the box to the cap/baseline edges and fix it for any font, but it shipped unprefixed only in **Chrome 133** (Feb 2025); the puppeteer-cached Chromium that lattice renders with is **131**, where the property is silently ignored (a `text-box-trim` pill is pixel-identical to one without).
- **Mitigation:** Don't center small caps labels in JetBrains Mono. The universal pill uses the **body sans** (`--pill-font: var(--font-body)`), whose metrics center caps correctly with plain symmetric padding — no optical nudge, no `text-box-trim`. This was the fix for the pill family; it also suits a pill better (a status chip is a label, not code). Measured by rasterising caps pills in both fonts and comparing the ink-gap above vs below. If you must center caps in mono somewhere, either accept the ~7px lean or wait for `text-box-trim`.
- **Triggered by:** Any small flex-centered caps label set in JetBrains Mono.
- **Removable when:** The render Chromium reaches ≥133 — then `text-box-trim:trim-both; text-box-edge:cap alphabetic` becomes the general, font-agnostic fix. **Met (2026-12-12):** the render Chrome is 158 (Puppeteer 25). Picture-callout labels and numbers now use `text-box: trim-both cap alphabetic` (`lib/base/base.media.css`, PR #4053): measured on `examples/callout-marks.md`, words (Outfit, Inter) went from up to 2.7px off center to within 0.7px, and digits from about 1.5px high to 0.3px in Outfit and to about 0.7px in Newsreader. The universal pill can move to it next; a browser without `text-box` (Firefox today) keeps line-box centering.
- **Commits:** The universal-pill branch.

## A preview's layout jumps once, shortly after it appears

- **Symptom:** A slide in the Studio filmstrip, the Playground, the Present stage
  or a landing-page island paints, and then — a few hundred milliseconds later,
  while you are already reading it — the text re-flows. Columns change width, a
  heading re-wraps, a line appears or disappears. Nothing warns: no `⚠ OVERFLOW`,
  no red ring, no "Content clipped" tag, and a screenshot of either moment looks
  perfectly fine.
- **Cause:** Every engine `@font-face` carries `font-display: swap`
  (`tools/build-css.js`). A preview document therefore lays out once against the
  FALLBACK face's metrics, paints that, and re-solves when the real face arrives.
  The slide box is pinned to its `@size`, so nothing overflows and no fit or
  overflow channel has anything to report — the geometry simply changes underneath
  the reader. Measured on `/playground/?view=edit` with a `list` + `cards-grid`
  deck: two layouts, at 197ms and 517ms, the worst text run moving 330.3px
  horizontally and 50.7px vertically.
- **Mitigation:** Fixed for the FIRST reveal of a document in all three preview
  builders, and the fix is a gate rather than a per-component workaround. (First
  reveal, not every render: a patch or restyle into an already-settled document that
  brings in a face it has not loaded can still swap — narrower by construction, since
  the slide is already on screen and the author is the one who changed it.)
  `lib/core/preview-font-gate.mjs`
  publishes `window.__latticeFontsReady` inside the document, and each builder's
  EXISTING reveal (`.lattice{visibility:hidden}` in `deck-preview.js`,
  `#latt-stage` in `stage-window.js`, the parent-side opacity fade in
  `single-slide-render.ts`) waits for it. **A new preview surface owes the same
  gate** — inject the agent in `<head>` and hang the reveal off it.
- **Three traps if you touch this.** (1) The agent goes in `<head>`, not at the end
  of `<body>`: `.lattice` parses long before an end-of-body script runs, so a
  parent that POLLS for the gate reads `undefined`, concludes "no gate" and reveals
  early — measured as a correctly-wired fix that did nothing. (2) Measuring it
  needs `serviceWorkers: 'block'`; the docs site is a PWA and a
  service-worker-served font never reaches a Playwright route handler, so the
  fonts-blocked control silently does nothing and the run reports "clean". (3) Any
  consumer that waited a FIXED BEAT for the reveal is now racing the gate, and every
  element computes to hidden before the reveal — so losing that race prints or captures
  a blank page. The desktop print path (`printHtmlDoc` in `PrintOptionsPanel.tsx`)
  waited 450ms and then called `print()`; it now waits on `window.__latticeFontsReady`
  (bounded), pinned by `print-ready.test.ts`. **Measured, and worth knowing before you
  hunt this:** the race does not currently bite, because the reveal lands before the
  frame's `load` event and the beat starts AT `load` — verified by driving the real
  Share → Print deck → Print with the wait removed and reading `.lattice` inside the
  print document at the `print()` call (`visible`, faces settled). With faces hung,
  `load` never fires and nothing prints at all. So this is a latent coupling closed,
  not a defect observed.
- **Triggered by:** Any preview document whose layout depends on text metrics —
  which is most of them. `matrix-grid` was the loudest (#2095 pinned
  `table-layout: fixed` at `wide` to mitigate it for that one component), not the
  only one.
- **Removable when:** Never, while faces load asynchronously. `font-display: block`
  would trade the shift for invisible text, which is worse.
- **See:** `lib/core/preview-font-gate.mjs`, `docs/e2e/preview-font-swap.spec.ts`,
  `engineering/jank.md`.

## A font fetched ahead of time is downloaded again by the preview frame

- **Symptom:** You warm a font into the cache from the page so the preview frame finds it later, and the frame's
  font request still goes to the network. DevTools shows two requests for the same `.woff2`.
- **Cause:** The browser reuses a cached response only for a request that matches it. A font load is always a CORS
  request (mode `cors`, credentials `same-origin`). A `<link rel="preload" as="font">` without `crossorigin` is a
  no-cors request, so the frame does not reuse it. The URL must also be the frame's own: `theme-fetch.ts` rewrites the
  sheet's `url(fonts/<file>.woff2)` to `<themeBase>fonts/<file>.woff2`, and the shell's own font URLs are a different
  address for the same files.
- **Mitigation:** Use a plain `fetch(<themeBase>fonts/<file>.woff2)` from the page and read the body to the end. That
  is what `docs/src/components/studio/studio-warm.ts` does after the first slide (#3076). Measured in Chromium against
  a production-like HTTP/2 server: every font request the frame made after the warm-up came from the disk cache, and
  the same edit before the warm-up went to the network. Check with the CDP `Network.responseReceived` event's
  `fromDiskCache`, or with `transferSize` 0 in the frame's own resource timing. The service worker hides this
  difference, so run the check with `serviceWorkers: 'block'`.
- **Triggered by:** Any warm-up, prefetch or preload aimed at a resource that a srcdoc preview frame loads later.
- **Removable when:** Never; this is how the HTTP cache matches requests.
- **See:** `docs/src/components/studio/studio-warm.ts`,
  `engineering/decisions/2026-09-26-studio-panel-lazy-loading.md` § Warming the fonts the first slide skipped.

## A one-slide capture fetches fonts its slide never draws

- **Symptom:** The chat's `render_slide` look of a title slide makes the slide camera fetch and inline 16 font files
  (765 KB, a 2.46 MB slide SVG), though the slide draws four faces. Under load, that inlining was the longest and most
  variable step of the look (p50 2.1 s, worst 5.9 s on `webkit-phone` at 4 workers).
- **Cause:** The look hands the camera only the faces its slide draws (`buildFamilyFontCss`, PR #3240). The camera
  then removes a page `@font-face` rule only when the host repeats its exact key (`withoutDuplicateFaces`: family,
  weight, style, stretch, range), and it keeps every face of a family named anywhere in a font stack
  (`familiesDrawnBy`). The capture frame declares each vendored face twice, once from the theme (`themes/fonts/`) and
  once from the preview sheet (`/_astro/`). So every other weight of each drawn family stayed in the sheet, twice, and
  was fetched and base64'd for a picture that never draws it. An export hands over the whole block, which repeats
  every key, so it never met this.
- **Fix:** The look passes `hostFamilies`, a test for "is this address a font file we ship"
  (`font-embed.js` › `isVendoredFontUrl`; `lib/core/slide-camera.mjs` › `withoutHostFamilies`). The camera removes a page
  rule whole when the host sheet carries its family and every address in the rule is vendored. It keeps a family the
  host does not carry (KaTeX, a family only a pseudo-element rule names), an author's own `@font-face` even under a
  vendored family's name, and, when the sheet has a `:first-line` or `:first-letter` rule, every face the by-key dedup
  keeps: the host's faces come from the slide's elements (pool-capture.ts › `facesOf`), and those two pseudo-elements
  can set a weight no element shows. No engine, theme or KaTeX CSS has such a rule. Exports leave the option unset
  (`pageFontSheet`). After the fix, the same title slide inlines 4 files (Caveat, which a pseudo-element rule names)
  and a 1.88 MB SVG.
- **Triggered by:** Any caller that hands the camera a subset of the faces, not the whole block.
- **See:** `docs/src/components/studio/export/deck-export.js` › `rasterizeSlidePreview`,
  `test/unit/core/slide-camera-faces.test.js`.

## On Playwright's Firefox under load, `document.fonts.ready` never settles on the exported webpage

- **Symptom:** A test opens a Share → Webpage export in the `gecko` project, under `--workers=4`, and awaits
  `document.fonts.ready`. About one load in 25 the promise never resolves and the test hangs at its timeout.
  `document.fonts.status` reads `loading`, yet every face in `document.fonts` reads `loaded` or `unloaded` and none
  reads `loading`.
- **Cause:** Firefox misses the end of the load. In the 4 stuck loads sampled with a `loadingdone` listener it never
  fired the event (the fifth, from a run without the listener, is not counted); in each of the 76 good loads sampled with
  the listener it fired, 61 to 914 ms after the `ready` promise was taken. The faces themselves load: both icon glyphs draw in Lattice Icons, and `document.fonts.check`
  is true for the heading and body faces. Forcing a style and layout flush (`document.body.offsetHeight`, then two
  frames) does not unstick it. Measured 2026-11-27 (#3463's fix session) with a per-frame sampler of the status, each
  face's status and every `ready` promise: Playwright's gecko build, 4 workers plus 3 CPU burners, stuck in 5 of 120
  loads, 3 of them for the full 30 s window. Stock Firefox 161 (BiDi, headless) on the same export and the same load:
  0 of 88. A reader is not affected: the exported page has no script that reads `document.fonts`, and what it draws is
  already in the right faces.
- **Mitigation:** A test asks for the face it is about and reads that face's status, without waiting on the whole set
  (`icon-font-studio.spec.ts` › `drawnInOurFace`, #3472). The Studio's own export still awaits `doc.fonts.ready` once,
  after loading each face (`docs/src/playground/font-embed.js` › `ensureFontsLoaded`). No run has seen that wait hang,
  so if a gecko export ever stalls before its download, look there first.
- **Triggered by:** Any wait on `document.fonts.ready` (or on `loadingdone`) in the `gecko` project under load.
- **Removable when:** Playwright's Firefox build settles the set as stock Firefox does. Re-run the sampler to check.
- **See:** #3472, `docs/e2e/icon-font-studio.spec.ts`.
