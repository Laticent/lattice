# Gotchas — The Studio and the Playground (docs-site app surfaces)

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## The preview `<iframe>` — trap catalog (read this first: surfaces × workarounds)

Every live preview is a **same-origin, un-sandboxed `srcdoc` iframe** — load-bearing
for export fidelity + the untrusted-content security boundary (why:
`engineering/decisions/2026-07-02-preview-iframe-vs-shadow-dom.md`). It charges a
recurring "tax": a class of **iOS-Safari / WebKit-only** bugs that **headless
Chromium — every CI gate — cannot reproduce** (it handles `foreignObject`, delivers
iframe touch, and re-resolves `cqi` under `zoom`; real iOS does none of these). So
"CI green" is NOT verification of preview behavior on a device (HARD RULE #23). This
is the index; each row names its detailed entry as `§ "…"`. Those entries are spread
across several topic files (this one, `browser-engine.md`, `docs-site.md`,
`feybon-internals.md`, `overflow.md`, `fonts.md`), so find one by grepping its
title: `grep -rn '<phrase>' engineering/gotchas/`. Every fragment of a `§` phrase is
a literal substring of the heading it names (`…` marks an elision between fragments),
so the grep hits — if you add a row, keep it that way rather than paraphrasing. A `§`
that FOLLOWS a document name points at a section of that document, not at an entry.

**The preview builders** (`SANCTIONED_PREVIEW_BUILDERS`, `tools/check-ownership.js`):
`deck-preview.js` (Playground + Studio filmstrip — scales each `<section>`),
`single-slide-render.ts` (Studio — scales the iframe ELEMENT), `presenter-window.js`
(Present + rehearsal stage).
Non-browser render paths (the emulator/PDF export, VS Code marp preview) have their
own traps, flagged where relevant.

**A. Scaling & layout — the fixed-1280×720-box tax**

| Trap | Surfaces | Workaround |
|---|---|---|
| Section collapses (`container-type:size` won't size from contents) → cqi/cqh layouts render tiny + jump | all scaled | `slideBox` pins `width/height` before FIT scales (§ "Playground math … renders tiny") |
| **`cqi`/`cqh` COLLAPSE under CSS `zoom` on iOS** (poster → fragment, text → one word/line) | any scaled | **NEVER `zoom` — keep `transform: scale()`** (§ "Preview slides collapse … CSS `zoom`"; decision doc `2026-07-02-preview-scale-zoom.md`, REJECTED) |
| `:root` cqi tokens don't relocate onto `section` on mobile WebKit → spacing collapses | engine playground | delegate CSS packing to marp-core (§ "collapses on mobile WebKit") |
| **A section-own `cq*` resolves against the ICB = the HOST VIEWPORT** → the slide's own padding/gaps track the preview pane, and the filmstrip and the Studio disagree about which slides overflow | filmstrip vs single-slide hosts | anchor to the slide: `calc(var(--_sec-1cqi, 1cqi) * N)` / `--_sec-1cqh` (§ "The Playground and the Studio disagree about which slides overflow"; gated by `checkSectionCqAnchoring`) |
| **A transform-scaled section makes `getBoundingClientRect()` disagree with `scrollHeight`** → measured overflow shrinks with the pane's scale | any scaled | the probe normalizes to layout px (rect ÷ offsetHeight); never compare a rect delta to a scroll dim raw (§ same entry) |
| Scaled `foreignObject` breaks CSS counters / cqi / mask (WebKit) → "00", overlaps, dropped marks | any `inlineSVG` path | render `inlineSVG:false` plain sections (§ "renders broken in mobile Safari/WebKit") |
| 4K decks render oversized / cropped | docs-site, VS Code | `GEOM` globals + fixed-box FIT scale (§ "4K decks oversized"; "HD size inside 4K slides") |
| **Pane-splitter drag over the preview** — the iframe swallows `pointermove` mid-drag, and every drag frame that resizes the iframe re-runs the FIT agent per section (a 60Hz reflow storm on large decks); a pane expanded from a 0-width collapse hits the FIT bail like the mobile-tab reveal | Playground + Studio (`ui/split.tsx`) | `setPointerCapture` on the handle (`lostpointercapture` = authoritative end-of-drag) + `[data-split-dragging] iframe { pointer-events: none }` belt; the parent calls `__feybonFitSuspend()` during drag and `__feybonFitResume()` (one fit) on release; expands re-fit via the proven reveal path + `onFrameLoad`; renders DEFER while the preview is collapsed (decision `2026-07-02-resizable-editor-preview-panes.md`) |

**B. Interaction — touch / tap / scroll (iOS Safari)**

| Trap | Surfaces | Workaround |
|---|---|---|
| iOS won't deliver a touch **INTO** a transform-scaled iframe | any scaled | **parent-hosted capture surface** + `elementsFromPoint` mapping (undo scale with math, not event delivery) — `debug-overlay.js`; decision `2026-07-01-debug-bounding-boxes.md` |
| `position:fixed` doesn't track an iframe's **internal** scroll on iOS → overlay strands | filmstrip | `position:absolute` at **document coordinates** (`getBoundingClientRect + scrollY`) so it scrolls with content |
| Tapping an in-slide external `<a href>` **navigates the frame → blank** (frame-blocked site) | filmstrip (Playground + Studio) | preview-only **link guard** (`linkGuardAgent`) opens `http(s)` taps in a real top-level tab (§ "Tapping an in-slide link blanks") |
| Preview won't scroll after opening a modal sheet on iOS | Playground | make preview-side sheets **non-modal** (§ "won't scroll after … settings sheet") |
| Focusing a **sub-16px text control auto-zooms the whole page** on iOS | any standalone page | global coarse-pointer ≥16px net in `landing.css` + per-CodeMirror-theme bump (§ "Tapping an input zooms the page on iOS") |

**C. Document / realm / content — the #22 boundary**

| Trap | Surfaces | Workaround |
|---|---|---|
| **Live iframe embeds (video playback, arbitrary HTML) are stripped from slide HTML** | all | `sanitizeSlideHtml` `FORBID_TAGS` (`iframe`/`object`/`embed`) + the DSL gate — **BY DESIGN** (HARD RULE #22). You can NEVER put a live embed inside a slide. **To play video anyway → mount the player in the PARENT, over the poster** (`docs/src/playground/video-overlay.js`, `createVideoOverlay`): the in-iframe link guard calls `window.__videoPlay(poster)`, the parent builds an **allow-listed** provider embed (`embedSrc` — nocookie URL from the parsed video id ONLY, never the raw href) and positions a real `<iframe>` player over the poster's mapped rect. Sidesteps #22 (player isn't slide HTML → never sanitized), the iOS scaled-iframe touch trap (player is unscaled parent DOM — works over the scaled filmstrip, no unscaled-Present surface needed), and nested-iframe (no embed inside the srcdoc). Export keeps the static poster. Same parent-hosted pattern as debug-overlay / chart-interact. |
| `@font-face` `@import` order in the srcdoc drops the vendored sketch faces | filmstrip hosts | register the vendored faces in the iframe directly (§ "shows hand-body decks in a system sans") |
| Reusing one iframe via `document.write` strands window state | any embedder | use `iframe.srcdoc` (a fresh browsing context per write) |
| A new preview builder that skips `sanitizeSlideHtml` | all | run it before injecting (gate: § "not a sanctioned preview builder") |

**D. Staleness / loading** — previews 404 the engine CSS/runtime, or serve a STALE
200 bundle: re-stage/rebuild (§§ "previews 404 on the engine"; "serves a STALE
engine bundle"). A committed golden mismatch → check staleness FIRST (§ that entry).

**The meta-lesson:** the sandbox's engine (headless Chromium) is precisely the one
engine that can't surface most of the above. Drive the **real** surface on the
**real** device; when iOS can't be reached from here, say so and mark it UNVERIFIED —
never turn "passed in headless" into "works on iOS."

## Playground/specimen previews 404 on the engine CSS + runtime

- **Symptom:** On the *deployed* docs site (laticent.github.io/feybon),
  every live preview — the Playground page and every component-page
  specimen — fails with a red status like `theme feybon (404)`. The
  rendered page references `…/playground/themes/feybon.css` and
  `…/playground/feybon-runtime.js` (UNVERSIONED), and both 404. Yet the
  deploy succeeded and the build artifact *does* contain the assets, under
  `playground/v/<hash>/themes/…`. Works fine in `astro dev` locally.
- **Cause:** `docs/src/playground/asset-version.mjs` discovers the staged
  `v/<hash>/` dir to build cache-busted URLs. It derived the lookup path
  from `import.meta.url`. Astro/Vite **bundles** that module for the
  production SSR build and relocates it, so the `import.meta.url`-relative
  path no longer points at `docs/src/playground/`. `readdirSync` throws,
  the `catch` swallows it, `assetVersion()` returns `''`, and `assetBase()`
  falls back to the bare `playground/` prefix. But sync only ever writes
  the *versioned* tree (`sync-playground-assets.mjs`), so the unversioned
  fallback URLs point at files that don't exist → 404. `astro dev` doesn't
  bundle frontmatter modules, so `import.meta.url` stays correct there —
  the failure is build-only, which is why it never showed up locally.
- **Fix:** Anchor the lookup to the **project root** via `process.cwd()`
  (the `docs/` dir under both `astro build` and `astro dev`, and any
  `docs/`-scoped npm script), which survives bundling. The
  `import.meta.url` path is kept as a belt-and-braces fallback. Verify by
  inspecting built HTML: `grep themeBase dist/components/<bucket>/<name>/index.html`
  must show `playground/v/<hash>/themes/`, not the bare `playground/themes/`.
  `assetBase()` now also **throws during a production build** (`import.meta.env.PROD`)
  when no hash resolves — so a future regression fails the deploy loudly instead
  of silently emitting the unversioned 404 URLs. `astro dev` and bare Node
  imports still degrade to the unversioned base.
- **Removable when:** Never silently — if the cache-bust scheme is replaced
  by a generated importable version constant (Vite would inline it, no fs
  read), this whole class of path-resolution failure goes away.
- **Commit:** `fix(docs): resolve the playground asset-version dir from the
  project root, not import.meta.url`.

## Playground preview serves a STALE engine bundle (a 200, not a 404)

- **Symptom:** In `astro dev`, after you rebuild the engine (`npm run build`
  at the repo root, or any edit under `lib/`), the Playground/Studio preview
  renders with the **old** engine: front matter shows up as visible text,
  `finishes:` / deck-class directives don't apply, and `window.FeybonPlayground`
  is missing newer API. Nothing 404s — the network tab is all 200s — so it
  looks like *your* code is broken, and you can burn an hour bisecting source
  that's actually correct.
- **Cause:** The preview loads the engine from a **content-hashed** copy at
  `docs/public/playground/v/<hash>/feybon-playground.js`, staged by
  `sync-playground-assets.mjs` (`npm run sync:playground`, which `npm run dev`
  runs as a `predev` step). When you start the server via the **bin directly**
  (`./node_modules/.bin/astro dev` — the documented workaround for
  `astro: not found`), that predev step is skipped, and rebuilding the engine
  afterward updates `dist/` but **not** the staged `v/<hash>/` copy. The page
  keeps serving the previously-staged bundle: a valid file (200), just stale.
  This is the sibling of "Playground/specimen previews 404…" above — that one
  is the *deploy-time, unversioned-URL* failure; this is the *dev-time,
  stale-versioned-copy* failure.
- **Mitigation:** After rebuilding anything under `lib/` (or running
  `npm run build`), re-stage before reloading: `node
  docs/scripts/sync-playground-assets.mjs` (or `cd docs && npm run
  sync:playground`). **Confirm stale-bundle vs real code-bug** without
  bisecting source: re-stage, hard-reload, and see if the symptom clears — if
  it does, it was the served copy, not your code. In-browser, the preview's
  `window.FeybonPlayground.render(md, 'indaco')` reflects the *loaded* bundle,
  so its output changing only after a re-stage is the tell. (Don't reach for
  `lib/engine/index.js` as a Node oracle — it's the EXPERIMENTAL P1 core, not a
  shipping render path; see HARD RULE 1's three paths.)
- **Triggered by:** Editing the engine, then previewing via the directly-invoked
  `astro dev` bin (which skips `predev` sync). `npm run dev` would have re-synced.
- **Removable when:** Never, while the preview loads a content-hashed staged
  copy rather than importing `dist/` live — the staging step is the contract.



- **Symptom:** An agent concludes a web-UI change (the Studio, the Playground,
  landing) is "unverifiable in this headless environment" and hands off to a
  desktop session for the visual check. **This is wrong** — the sandbox can
  build, run, and screenshot the Astro site.
- **Cause:** False assumption. The sandbox has Node, the puppeteer-cached
  Chromium (used for the owned engine's PDF rendering), and can serve `astro dev` on
  localhost. The visual loop is: serve → `npm run look -- <url>` →
  view the PNG with the Read tool (renders inline) or `SendUserFile`.
- **Mitigation:** Documented as a first-class loop in
  `engineering/development/docs-site.md` § "Previewing the docs site (Astro) +
  screenshots" and summarized in `CLAUDE.md` § "You CAN see the web app".
  The reusable tool is `npm run look` (`engineering/visual-review.md`).
- **Triggered by:** Any change to `docs/src/**` you want to eyeball.
- **Removable when:** Never — this is the standing capability, not a
  workaround.

## The editor|preview divider snaps to the middle a moment after the page loads

- **Symptom:** you drag the Studio's divider, reload, and the divider appears where
  you left it — then jumps to roughly the middle, then jumps back. Reads as the
  pre-paint placeholder not knowing where the splitter was.
- **Why (and why the obvious reading is wrong):** the placeholder knows exactly. It
  reads the persisted split in `studio.astro`'s pre-paint seed and draws it correctly.
  It is the APP that was late. `StudioShell` rendered its panels at a hardcoded
  46/54, and `useResizableSplit` applied the saved layout in an effect deferred by a
  double `requestAnimationFrame` — frames that queue behind the ~505KB engine fetch.
  Measured at 1440x900 with the split at editor 25%: the shell had the divider at
  360.75px from t=320ms, the app mounted at 662/777 at t=1467ms, the shell was
  dismissed at t=2896ms, and the saved layout landed at t=3317ms. So the corrected
  paint arrived ~400ms AFTER the correct placeholder was taken away.
- **Fix (shipped):** the saved layout is read during the first render and handed to
  `react-resizable-panels` as the group's `defaultLayout`, so it initializes at the
  remembered widths and the default share is never laid out. The consumer declares its
  `clientOnlyPanelIds` because the only runtime source of the real ids — the mounted
  group — is one mount too late. Pinned by the `@smoke` case in
  `docs/e2e/studio-instant-shell.spec.ts` that asserts the pane's whole width log is
  one entry.
- **Do NOT copy that seed to a splitter on a page that server-renders.**
  `getPanelStyles` reads `defaultLayout` during RENDER, so on a hydrated island it is a
  style mismatch React 19 refuses to patch ("this won't be patched up"): the DOM keeps
  the server's `flex-basis` forever and the pane stops measuring the share it reports.
  The give-away is `aria-valuenow` staying right while the pixels go wrong. The
  Playground (`client:load`) therefore restores post-mount and only the Studio
  (`client:only`) is seeded.
- **The Playground's version of the same disease, and its different cure:** that
  island server-renders, so before hydration its panes carry no `flex-grow` and an
  inline `flex-basis:45` — unitless, therefore invalid, therefore dropped. The panes
  size to CONTENT and leave the row empty (measured: 123px + 300px = 29% of the row,
  for ~1s on a reload). Because the inline value is invalid and the inline grow is
  absent, a STYLESHEET can own that window — which is what the 2026-07-19 migration
  note wrongly assumed was impossible when it retired the old CSS-var seed. The seed
  is back (`playground.astro` + the `--pg-split-a/b` rules in `playground.css`), and
  that, not `defaultLayout`, is how you give a hydrated splitter a correct first paint.

## The Playground's preview pane is empty for seconds after a reload

- **Symptom:** reload the Playground and the preview half is a blank void until the
  engine finishes loading, then a slide appears. The Studio never does this.
- **Why:** the Playground DOES have a pre-paint snapshot replay (`.pg-ssr-shell`,
  gated on `data-pg-shell="on"`), and it was dead. Its gate compared the cached
  snapshot's `srcHash` against `fp(feybon-docs-pg-source)` — the visitor's DRAFT,
  which is only written once they type in the editor. Anyone who just picks
  layouts has no draft, so the comparison was the snapshot's real hash against the
  hash of the empty string. Measured: every other clause (`v`, palette, mode, html,
  css) passed and this one failed `96ae8e9b` vs `1505`.
- **How to tell:** watch `document.documentElement.getAttribute('data-pg-shell')`
  across a reload. If it is never `"on"`, the replay was rejected — evaluate the gate's
  clauses one at a time rather than guessing which.
- **The trap that hid it:** every existing test waited for the LIVE filmstrip, which
  arrives either way. A silent pre-paint mechanism needs a test that asserts the
  MECHANISM ran, not that the content eventually appeared.
- **Fix (shipped):** with no draft, the identity of what will render is
  `feybon-docs-pg-inserted-hash` — which the same seed already uses for its `pristine`
  test. Pinned by "a reload replays the cached slide before the engine renders".
- **Triggered by:** #1553.

- **The general rule:** the shell and the app share boot state through the same
  storage, so they agree at rest; they disagree in the FIRST SECOND whenever one
  reads before paint and the other corrects after it. If you add shared boot state,
  make the app read it at render, not in an effect.
- **Triggered by:** `engineering/decisions/2026-08-10-shell-app-boot-state-sharing.md`.

## The Playground's cached slide jumps when the live preview takes over

- **Symptom:** a reload shows a real slide almost immediately (the instant shell doing
  its job), and then, three or four seconds later, that slide shrinks and shifts as the
  engine's filmstrip appears. Nothing is broken afterwards — it just moved.
- **Why:** the two halves each derived their own geometry. The replay centered the slide
  in the preview pane less a 16px padding; the live filmstrip centers it inside a srcdoc
  whose `html,body{padding:18px}` applies to BOTH elements — so the usable width is
  `frameW - 72`, not `- 32` — with `justify-content: safe center` over a FIT-clamped deck
  height. Measured at 1194x834: cached `[354,261,824x464]`, live `[374,290,784x441]`.
- **Do NOT fix it by re-deriving the filmstrip's chain in the replay.** That is a second
  model of a layout the srcdoc's own CSS owns, and it drifts the moment either padding
  changes — the exact failure the Studio shell's six hand-measured constants keep having.
- **Fix (shipped):** the app MEASURES its own live slide when it captures the snapshot and
  stores the rect in the replay box's coordinates (`snap.fit`, plus the box size it was
  measured in, snapshot `v: 2`); the replay places the cached slide exactly there. The
  hand-off is then a cross-fade in place. If the filmstrip's geometry changes, the next
  capture records it and nothing in the replay needs to know.
- **A measurement is valid ONLY for the box it was taken in.** The first draft rescaled the
  stored rect into a differently-sized pane and was measurably 5–18px out, because the
  filmstrip centers at `18 + (boxH-h)/2` — the srcdoc's html padding sits OUTSIDE the box it
  centers in, so a slack ratio cannot reproduce it. The replay now refuses when the pane
  differs from the captured one, and a ResizeObserver withdraws the shell if the pane moves
  underneath it. A blank that never moves beats a slide that jumps.
- **The general rule:** when the pre-paint side needs a number a THIRD party decides, have
  the app measure what happened and publish it — don't mirror the third party's arithmetic.
- **A capture taken with the preview COLLAPSED cannot poison the next load, and it is worth
  knowing why (#1590).** Two independent guards, either of which alone refuses: the box the
  fit is measured against (`.pg-preview-wrap`) sits inside the `.pg-pane-inner` a collapsed
  pane hides, so it is 0x0 — and the preview iframe has no layout under a `display:none`
  ancestor, so the slide inside it is 0x0 too. `captureFirstSectionFromFrame` returns null,
  `savePlaygroundSnapshot` is never reached, and the PREVIOUS good snapshot stays. Driven on
  the real surface (collapse → render → leave-capture → expand → reload): the stored `ts` is
  unchanged and the replay lands on the live slide within 0.05px. If you ever relax
  `measureFit`'s zero-box check, this is what you are removing.
- **Triggered by:** #1563, #1590.

## The Playground's Explore layout arrives a second after the page does

- **Symptom:** open the Playground with nothing saved (or with Explore remembered) and the
  page paints as the two-pane EDITOR — markdown on the left, preview on the right — then
  about a second later the editor pane vanishes, the deck goes full width, the pane labels
  disappear and a walk bar drops in at the bottom.
- **Why:** every one of those is `body[data-view='read']`, and the app set that attribute in
  a mount effect. Before it ran, the CSS saw no attribute and drew the Edit layout.
  Measured at 1194x834, CPU 6x: editor pane 337px at t=487ms and gone at t=1349ms; preview
  856 → 1194 → 1194x619.
- **Fix (shipped):** the pre-paint script resolves the boot view — it already computed the
  same answer to gate the snapshot replay — and publishes `<html data-pg-view>`;
  `playground.css` reads it through `:is(:root[data-pg-view='read'], body[data-view='read'])`
  aliases, and `adoptBootSeed` moves ownership to the app in one step at mount.
- **Both attributes must never be live at once.** They drive the same rules, so a stale seed
  beside a different body value hides OPPOSITE panes on the phone and leaves the surface
  blank. Setting the body attribute and removing the seed is therefore one function, not two
  effects.
- **The walk bar used to arrive late and take its band, and a RESERVE for it was built and
  withdrawn — don't rebuild that.** The only height available to reserve from is the one the
  last session measured (the caption of the slide it ended on) while the band belongs to the
  next boot's FIRST slide: 127px reserved against a 184px bar on an ordinary flow, 71px the
  other way on a stale deep link, and — keyed on the bar's absence with no time bound — a
  permanent dead band whenever the plan fetch 404s.
- **What fixed it instead (#1588): stop reserving a box and just have the box.** In Explore
  the walk bar is CHROME, not walk state, so it is rendered unconditionally — in the SSR'd
  markup, before any plan exists — with only its contents waiting for the network (steppers
  disabled, position empty). Then nothing is allowed to change its height: the row is
  `nowrap`, EVERY item in it except `.next` is rigid, the position holds a fixed slot, and the
  caption box is exactly `--pg-walk-cap-lines` lines whatever it holds. A notice shares that
  line-box rather than adding one.
- **`flex-wrap: nowrap` is not enough on its own, and the near-miss is worth knowing.** It
  stops the ROW wrapping; it does nothing about text wrapping INSIDE a shrinkable item. With
  only `.next` hardened, a long cross-layout label squeezed Prev until "‹ Prev" broke onto
  two lines and the bar grew 20.8px — at ≤390px, mid-read, at exactly the moment the bar is
  supposed to be still. A SHORT label does not trip it (the threshold is ≈220px), which is how
  the first verification cleared it.
- **The bar is hidden by DEFAULT and Explore reveals it — not hidden in Edit.** Its visibility
  hangs on the pre-paint seed, and the seed's outer `try` opens with a `localStorage` read, so
  storage denied means no boot view at all. Defaulting to shown put a 93px dead nav in EDIT
  for ~1.5s on that path.
- **If you touch the walk bar, its height is the invariant.** Anything content-shaped you add
  — a second notice line, a wrapping row, an un-clamped caption, a button that can shrink —
  puts the jump back, and the e2e case that catches it is the Explore one in
  `playground-first-paint.spec.ts` (which tracks `previewPane` and `walkBar` again precisely
  because of this). Test it with the LONGEST cross-layout label, not the first one you hit.
- **The document is parsed and PAINTED in chunks, so the bar must not take a box before the pane
  after it exists.** The page is ~550 KB and the island's markup starts near its end; a slow
  device paints between chunks. When a chunk ended inside the bar (Prev and an empty position
  parsed, Next, caption and the split not yet), the bar painted under the toolbar, half built,
  and jumped to the foot 46ms later (nightly run 37298787347, a phone under the 6x throttle:
  y=176 h=63, then y=737 h=107). `.pg-walk:not(:has(~ .pg-split))` keeps it out of layout until
  the split is parsed. It is the walk bar's turn at #1800's editor-pane defect, and it is tested
  the same way: the real document cut where that chunk ended, held still (`@smoke a page parsed
  up to the middle of the walk bar…`). If you move the bar after the split in the markup, the
  PANE moves instead when the bar arrives.
  **To see it on a real deploy, throttle the NETWORK, not just the CPU.** A local preview
  delivers the document in one burst, so the 6x CPU throttle alone catches it about once in
  twenty nightly runs. Stream the deployed page at ~40 KB/s (CDP
  `Network.emulateNetworkConditions`) with a 390px touch viewport and the 6x throttle, and the
  parser paints between small chunks: with this rule removed, 9 of 25 loads of the #2537 preview
  painted the bar at y=176 before the pane; with it, 0 of 25. Chromium in the cloud sandbox does
  not trust the egress proxy's CA, so stream the bytes through a localhost relay that `curl`s the
  deploy (curl does trust it) rather than turning off TLS verification.
- **`aria-live` has to arrive WITH its value.** `.pg-walk-pos` is SSR'd empty; a live region
  already in the tree that goes from nothing to "1 / 8" is a change, and assistive tech
  announces it. The attribute is set only once there is a position, so the region reads as
  arriving populated. A pending state has to be pending to AT too.
- **Triggered by:** #1563, #1588, and #2519's follow-up (the chunked paint).

## The Playground's divider is in one place before hydration and another after

- **Symptom:** reload the Playground on a window narrower than the one you last sized it in
  and the editor|preview divider paints in one place, then jumps a few tens of pixels as the
  island hydrates. Often accompanied by the instant shell simply not appearing.
- **Why:** the saved layout is a pair of PERCENTAGES; the panes' minimums are PIXELS
  (`PG_SPLIT_MIN` — editor 280, preview 320). A share that clears its minimum at the window it
  was saved in can fall below it at a narrower one. The library clamps at hydration; the
  pre-paint seed spent the raw share. Measured: a real drag to a 25% preview at 1920, reloaded
  at 1194, painted **298.3px** and settled at **320px**. The missing shell is downstream — the
  cached slide's rect was measured in a box that changed size, so the box-match gate declined.
- **Fix (shipped, #1589):** the seed emits `min-width` rules into `<head>`, scoped to the
  viewport band where the library actually clamps, and `data-pg-split-seed` gates them.
- **RESTORING IS NOT CLAMPING, and this is the trap.** `react-resizable-panels` resolves an
  under-minimum size in TWO branches (`Z()` in its bundle): a `collapsible` pane restored below
  the MIDPOINT of `collapsedSize` and `minSize` snaps to the rail; only above it does it clamp
  to the minimum. Modeling the clamp alone painted a 320px preview where the app then handed
  off to a 28px rail — 292px wrong, held ~1.3s, WORSE than the defect it fixed. `PG_SPLIT_RAIL`
  and `PG_SPLIT_SNAP_MIDPOINT` exist so the seed can express both branches; below the midpoint
  it emits nothing and the raw share paints. `Z()` is the RESTORE path — a drag goes through
  `le()`'s own half-delta arithmetic, so don't reuse the midpoint to predict a drag. The Studio's `preview-rect.ts` has carried this
  rule since #1553 ("clamping alone painted a 300px preview where the app handed off to a 46px
  rail") — read it before writing a pre-paint side for any splitter here.
- **Do NOT reach for the sessionStorage collapse marker to detect this.** It was tried: the
  marker is per-tab, the sub-minimum SHARE is in `localStorage` and permanent, so a new tab
  takes the clamp branch and breaks. *A guard is only as good as the shortest-lived thing it
  reads.*
- **`!important` is load-bearing there, and setting the style on the element is not the
  shortcut it looks like.** The SSR'd panel wrapper carries `min-width:0` INLINE, so a plain
  stylesheet rule loses. Writing `el.style.minWidth` instead would win the cascade and then
  never be undone: React's prop record would still read `0`, so the library would never write
  over it, and the clamp would outlive the seed for the life of the page.
- **The clamp must die with the seed.** `adoptBootSeed` drops `data-pg-split-seed` alongside
  the view/pane attributes. A surviving `min-width:320px` would stop a collapsed preview from
  ever reaching its 28px rail — the grow vars are safe to leave only because the library's
  inline `flex-grow` outranks them, and `min-width` has no such counterpart.
- **Triggered by:** #1589, from the red-team pass on #1563/#1581.

## A header control shows nothing (or the wrong thing) for a second after every page load

- **Symptom:** the palette `<select>` in the site header is empty on load and fills in with the
  persisted palette a second or more later; the light/dark button shows the Monitor
  ("System") icon at someone who pinned dark, then swaps. Every page of the site.
- **Why (two causes, and the second is the surprising one):** the control read its state in a
  mount effect, so it had nothing to say until the `client:idle` island hydrated — under load
  that was 1.9s to 5.1s. And radix's `SelectValue` with no children renders NOTHING: the
  selected item's text is portaled in by `SelectItemText`, which only exists once a layout
  effect has built the closed content's DocumentFragment. So the trigger was empty in the SSR
  markup no matter what the value was.
- **Fix (shipped, #1592):** both controls are PAINTED FROM `<html>` ATTRIBUTES. PaletteControls
  renders every palette's label and all three mode icons; one CSS rule per palette (and three
  for the stops) shows the one in force. A pre-paint seed in `SiteHeader.astro` publishes
  `data-palette` and `data-mode-pref`, and `PaletteControls` reads them in its first render so
  its own state agrees.
- **The seed sits ABOVE the header markup, and that is the second half of the fix.** A first
  draft patched the trigger's text right AFTER the markup instead. A per-frame sampler caught
  the un-seeded state about one run in three ("Indaco"/System at t=114ms, corrected at
  t=177ms): a script that has to beat the first paint of markup it sits below is a race.
  Setting an attribute the markup has not been parsed against yet is not.
- **The per-palette rules are injected by that script, not shipped as a `<style>` in the
  layout.** A `<style set:html>` in an `.astro` file is not bundled into the head — Astro
  emits it at the END of the body, i.e. after the header it styles, which reopens the same
  window (measured: no label at all from t≈165ms to t≈365ms). Appending the sheet to `<head>`
  from a script that runs before the header is parsed does not have that problem.
- **`data-mode` cannot stand in for `data-mode-pref`.** System-resolved-dark and pinned-dark
  are the same resolved mode and a different STOP, and the icon names the stop.
- **The mode icon is three icons with CSS picking one, and that is not decoration.** The
  server cannot know the stop, so React choosing would put Monitor in the HTML and Moon in
  the client's first render — a hydration mismatch React 19 does not patch. Rendering the
  same three on both sides moves the choice to an attribute the seed has already written.
- **A seed that NORMALIZES a bad stored value must also CLEAR it.** The first version rewrote
  `<html data-palette>` to a shipped palette and left the key alone; `syncFromStorage` re-reads
  the key at mount with no validation and stamped it straight back, so the page painted the
  fallback and then flipped to a palette whose CSS 404s — a flash the seed itself introduced.
  `playground.astro` has always removed the key; the site-wide surfaces had nothing that did.
- **Making one control truthful can make the one beside it a liar.** The command palette sets the
  palette directly and `storage` only fires cross-tab, so `PaletteControls`' state never moved:
  once the trigger read correctly, the select's LIST still ticked the old palette — and
  re-picking the item radix believes is selected fires no `onValueChange`, so it was a dead
  control. `site-chrome` dispatches `CHROME_CHANGE_EVENT` on a same-tab set and the control
  listens. If you add another writer of palette/mode, go through `site-chrome`.
- **If you add a header control that shows persisted state,** give it the same shape: render
  every possible value, pick one with CSS keyed on an `<html>` attribute, and set that
  attribute above the markup. `site-chrome-first-paint.spec.ts` samples every frame across
  three page families and fails on any second value.
- **A per-frame sampler must know when a control is half-PARSED.** The three mode icons are
  large inline SVGs and the HTML parser yields between them, so a frame can land on a button
  holding two of the three — no icon lit, which reads as a second value for the control and
  fails about one run in eight. That is absence, not a state a person sees: the sampler skips
  a frame whose button does not hold all three, and the case asserts the settled DOM does hold
  all three so the skip cannot hide a real regression.
- **Triggered by:** #1592.

## The Studio counts fewer slides than the deck renders — or an edit destroys a slide

- **Symptom:** the rail shows one slide where the exported PDF has two; the page number skips; a
  caret jump lands on the wrong slide; or — the worst of it — the chat rewrites "slide 1" and the
  deck's SECOND slide vanishes under a green "Applied" tick. All of it on a deck that looks
  perfectly ordinary. The tell is the separator: it is not a bare `---`.

- **Cause:** the engine breaks a slide on **every top-level markdown-it `hr`**
  (`splitOnHr`, `lib/engine/slides.js`). Every caller-side splitter used to derive that set from
  its own regex over `---`, and `/^---$/m` (or `/\r?\n-{3,}\r?\n/`) matches only a bare run of
  exactly three hyphens with nothing after it. Six forms therefore split for the renderer and were
  invisible to the rail, the editor sync, the Coach, the rehearsal planner and the chat edit path
  (measuring found eight, not the four the issue named):

  | written as | engine | the old caller-side splitters |
  |---|---|---|
  | `***` · `___` · `- - -` | 2 slides | 1 |
  | `--- ` (a trailing space) · `---` + tab | 2 slides | 1 |
  | `----` (four or more) | 2 slides | 1 |
  | `  ---` (indented 1–3 spaces) | 2 slides | 1 |

  And in the other direction — where the old splitters cut and the engine does not — a `---`
  directly beneath a line of text is a **setext heading**, and a `---` inside `$$` math, an HTML
  block, an HTML comment or a code fence is masked. Each made the rail offer a slide the deck does
  not render.

- **Fix (shipped, #1271):** `lib/core/slide-boundaries.mjs` is the ONE derivation, and it CALLS THE
  ENGINE'S PARSER — `md.block.parse` on `lib/core/boundary-parser.js`, memoized per source. Every
  caller reads it. If you are writing anything that asks "which slide is this?", **call that
  module** — do not add a regex, and do not write a scanner that imitates markdown-it. The first cut
  of this fix did exactly that and shipped six confirmed wrong answers behind a confidence flag; the
  decision record has the bill.

- **The one rule callers still share:** `splitOnHr` drops its first token group when that group is
  empty, so a body opening with a separator renders N sections from N+1 chunks. `dropLeadingEmpty`
  is that rule, exported once. It keys on the TOKEN stream rather than the text, because "produces
  no tokens" and "is blank" differ — a link reference definition is real source that produces
  neither.

- **There is no "unsure" any more, and that is deliberate.** An interim cut of this fix returned a
  `certain` flag for shapes a hand-written scanner could not settle, and two callers refused when it
  went false. A parse has no undecided answer: an unclosed fence, a half-typed HTML block, a deck
  caught mid-keystroke — each parses exactly as the engine parses it, so the boundaries are right
  rather than admitted-to-be-doubtful. The flag also gave false comfort, reading `true` on all six
  shapes the scanner got wrong.

- **Authoring note:** write separators as a bare `---` with a blank line on each side. Every other
  `hr` form works, but the blank lines are what keep a `---` from being read as the heading
  underline for the line above it — which is a different slide count, not a style preference.

## A `split-panel proof` run is one hue in the Studio, but only when the deck doesn't paginate

- **Symptom:** a leveled deck's `split-panel proof` slides each show their own categorical tint in
  the Playground and the exported PDF, but in the Studio (Present, its overview grid, the editor
  preview) they all paint the SAME hue, always `cat-1`. Add `pagination: true` to the front matter and
  the colors come right — which is the confusing part, because pagination has nothing to do with
  color.

- **Cause:** `cat-N` is **not authored** — the engine assigns it from the slide's ordinal among the
  deck's proof slides (`sequenceProofPanels`, `lib/core/split-panels.js`). The Studio's previews render
  the whole deck and display one section precisely so deck-derived facts resolve (#1265), but that
  costs a whole-deck parse, so it is gated by `needsDeckContext`
  (`docs/src/playground/single-slide-render.ts`). The gate's first cut listed pagination, running-global
  directives, dividers and `glossary: auto` — **not** proof runs. So a proof deck that paginates got
  the deck render (and correct hues) as a side effect, and one that didn't fell back to the lone
  slice, where every proof slide is "the first one".

- **Fix (shipped):** `split-panel proof` is a registered entry in `DECK_DERIVED_FACTS`. If you are
  adding a feature whose rendered value depends on other slides, **add an entry there** — name the
  fact and say why a lone slice can't produce it. The gate is a registry, not a regex chain, so this
  is one place and the tests assert every entry is named, justified and probed.

- **The trap to avoid repeating:** don't key the gate on a *visibility* switch. Pagination is the
  forgiving fact — a page number nobody displays can be wrong invisibly — so "is pagination on?"
  looked like a reasonable proxy for "does this deck need real context". Any fact that renders
  regardless of a toggle (a color, a rail, a glyph) breaks that proxy in plain sight.

- **Guard, and what it actually blocks:** `docs/e2e/proof-run-deck-context.spec.ts` drives the real
  Present overlay on an UN-paginated proof run and reads the painted fill. It fails if the registry
  entry is removed — but it is NOT `@smoke`, so it runs in the nightly suite and **does not block a
  merge**; `ci.yml` keeps `studio-smoke` out of `ci.needs` deliberately. What blocks a merge is the
  docs Vitest job, where `single-slide-render.deck-context.test.ts` pins the expected fact SET by
  name. That pin exists because the registry's other structural assertions iterate the registry, so
  deleting a fact deleted it from the check and the whole suite stayed green — verified against the
  `glossary: auto` entry. Unit tests assert the gate's answer; only the e2e asserts what the reader
  sees, and this bug class has been found twice by bug report, never by a passing unit suite.

## A live preview prints "1" as the page number on every slide

- **Symptom:** a deck with `pagination: true` shows the page number `1` on every slide in a
  preview — most visibly the Studio's Present slide-overview grid, where every tile reads
  "1". Navigating slides doesn't change it. The exported PDF/HTML numbers correctly, and the
  Playground's filmstrip numbers correctly, so it looks like a Studio-only rendering bug.
- **Cause: the engine numbers the DOCUMENT IT IS GIVEN, and the caller gave it one slide.**
  `feybon_directives_apply` (`lib/engine/slides.js`) walks the parsed token stream and does
  `pageNumber += 1` per section, stamping `data-feybon-pagination` with that ordinal and,
  after the walk, the final count as `data-feybon-pagination-total`. It is a position within
  one parse — there is no deck-level state and **no offset parameter** (`render(markdown,
  palette, opts)` takes only `baseUrl` / `stats` / `preview`). So a caller that slices one slide
  out and renders it alone gets a truthful "1 of 1". Nothing downstream is wrong: the
  `section[data-feybon-pagination]::after` pseudo (`lib/engine/css.js`) and the visible
  `<span class="fey-pagination">` both just read what the engine stamped.
- **Fix:** hand the engine the whole deck and DISPLAY one section — `DeckPreview`'s
  `slideIndex` / `renderInto`'s `opts.slideIndex`, which narrows a whole-deck render to the
  one shown slide (`keepOnlySection` in `docs/src/playground/single-slide-render.ts`). The kept
  section carries the ordinal, the total, and its positional `id`, all computed against the
  real deck. The srcdoc still holds a single section, so the frame's CSS parse + runtime
  execution is unchanged — but note the engine parse is now the dominant cost on the PATCH path
  (a warm edit's frame is ~1.8ms), so a **single-entry module-level memo of the last whole-deck
  render** collapses the two interactions that repeat an identical parse: changing the shown
  slide, and the overview grid's N tiles rendering the same deck. Measured on the real Studio at
  4× CPU on a 40-slide deck, navigation is TOTAL 7.1ms p50 (RENDER 0.1ms) against 12.8ms/6.8ms
  before deck context existed. A keystroke misses the memo by construction and pays the full
  parse; that one needs the engine-side incremental render path, not a memo.
- **The trap inside the fix — ONE AUTHORED SLIDE IS NOT ONE SECTION.** `slideIndex` indexes
  the CALLER's authored-slide list; narrowing indexes the ENGINE's sections. They diverge, and
  when they do an index-based lookup paints a slide the author did not select — which is worse
  than a wrong number, because a wrong number is visibly wrong and a wrong slide is plausibly
  wrong. Two confirmed causes, both on decks that ship here: a **1→N expansion** (`_focusSteps`
  clones one slide into a section per step — `examples/focus.md` is 11 authored → 14 sections;
  `split: headings` divides one chunk at every heading — `examples/split-headings.md` is 1 → 7),
  and — until 2026-08-05 — **splitter disagreement**: the engine's `splitOnHr` breaks on ANY
  markdown-it `hr` (`***`, `___`, `- - -`, `--- `, `----`, an indented `---`) while the Studio
  matched only a bare `\n---\n`, so six forms split for the engine and not for the caller.
  **That cause is retired** — the Studio derives boundaries from the engine's own rule
  (`lib/core/slide-boundaries.mjs`, #1271), so the counts agree. The 1→N expansion above
  REMAINS, so the guard is still load-bearing. So a host passes
  `slideCount` and `slideMarkdown` alongside `slideIndex`: narrowing happens only when the
  engine's section count agrees, and otherwise the shown slide is re-rendered alone and
  honestly numbered 1 of 1. **Right slide always; true number only when provably true.**
  Locked by `docs/src/playground/single-slide-render.alignment.test.ts`, which drives the real engine
  and the real splitter over the real example decks — a mocked engine cannot express a 1→N
  expansion, which is exactly the failure mode.
- **Triggered by:** any new preview surface that slices a slide out of a deck before
  rendering. If a host knows a slide's place in a deck, it must pass `slideIndex` **with**
  `slideCount` and `slideMarkdown`; omit all three only for a genuinely standalone slide (a
  landing island, a layout specimen), where 1-of-1 is the truth. Note the preview number can still differ from the exported PDF's for a
  portrait/square/story deck: auto-split runs only in `feybon.js` (the export path,
  `splitDoc`; it was `resplitDoc` until 2026-09-01), never in the browser render, so an export may legitimately have more pages
  than the deck has slides.

## Playground renders broken in mobile Safari/WebKit (counters "00", chart text overlaps, marks drop)

- **Symptom:** On the live docs playground (`/playground/` under the project-page base) in mobile
  Safari / iOS / any WebKit browser: numbered layouts (`list principles`,
  `list takeaway numbered`) show `00` for every counter instead of `01 02 03…`; charts
  (`state-chart` etc.) render with giant labels overlapping each other; SVG
  state marks (checklist/verdict-grid/obligation-matrix discs) lose their
  in-disc symbol or show as a clipped half-shape. The SAME deck renders
  perfectly in Chrome, in the exported PDF, in the per-layout gallery
  baselines, and in marp-vscode. CI is green throughout.
- **Cause:** Marp's default `inlineSVG` wraps every slide in
  `<svg><foreignObject><section>…` (this is *why* Marp ships a Safari
  `marpit-svg-polyfill`). WebKit cannot reliably lay out HTML inside a *scaled*
  `<foreignObject>`, and the engine leans on exactly the features that degrade
  there: CSS counters (style containment from `container-type` makes WebKit
  drop the increment → value 0 → `decimal-leading-zero` renders "00"),
  container-query units (`container-type` / `cqi` / `cqh` can't resolve a
  container size inside the foreignObject → fall back to the ICB → labels
  balloon and overlap), and CSS `mask` (the `var(--state-mark)` masks on the
  state discs drop). Crucially, **every Feybon regression gate renders via
  headless Chromium** (puppeteer), which handles foreignObject natively, so the
  whole WebKit failure class is invisible to `npm test` / the integration tier.
  The deployed assets being byte-identical to `main` (verify with `md5sum`
  against the live `playground/themes/feybon.css`, `feybon-runtime.js`,
  `feybon-playground.js`) is the tell that it's a render-context bug, not
  staleness.
- **Mitigation:** The playground engine (`lib/playground/index.js`) renders
  with `inlineSVG: false`, so slides are plain `<article class="feybon"><section>`
  HTML with no foreignObject; `writeFrame` in `docs/src/pages/playground.astro`
  scales each fixed-size `<section>` to the iframe width with a CSS `transform`
  (a negative `margin-bottom` collapses the gap the un-scaled box would leave),
  re-fitting on resize + content-height change. The Safari foreignObject
  polyfill is removed (nothing left to polyfill). The PDF/emulator path KEEPS
  `inlineSVG` — fixed-page rendering needs it, and it renders server-side via
  Chromium so it never hit this. Rebuild the bundle: `npm run playground:build`.
- **Triggered by:** Any new layout that relies on `container-type`/`cqi`,
  CSS counters, or `mask` — i.e. nearly all of them. The fix is structural (no
  foreignObject) rather than per-feature, so new layouts inherit it.
- **Removable when:** WebKit gains reliable layout for HTML in a scaled SVG
  `<foreignObject>`. No timeline; don't count on it.

## Playground math (and any cqi/cqh layout) renders tiny + "jumps/rescales"

- **Symptom:** In the docs playground, `math` variants — especially
  `matrix` and `compare` — render shrunk to an unreadable size and visibly
  jump/rescale a few times after the slide first appears. `math stats`
  looks fine. Same source renders correctly in the PDF gallery and on the
  component-page specimens.
- **Cause:** The playground engine renders `inlineSVG:false` (no
  `<svg><foreignObject>` wrapper — see the WebKit entry above), so the
  bare `<section>` must get its box from the host page. But
  `dist/feybon.css` sets `section{container-type:size}`, and **size
  containment refuses to size the box from its contents** — without an
  explicit width/height the section collapses (height→0) and every
  `cqi`/`cqh` the layouts rely on resolves against a broken box. KaTeX-heavy
  variants overflow, and because the KaTeX stylesheet streams in from the
  CDN async, each pass of the `FIT` routine (60/300/1200/2500 ms + every
  ResizeObserver tick) measures a *different* `section.offsetWidth` and
  recomputes `scale(w/sw)` — hence the jumping + tiny render. `stats`
  survives because it's content-light and mostly `em`-driven. This is NOT a
  math-layout bug; the CSS contract and the PDFs are correct.
- **Mitigation:** `docs/src/playground/frame-css.js` is the SINGLE SOURCE OF
  TRUTH for the `.feybon>section{width:1280px;height:720px}` pin (`SLIDE_BOX`)
  and the single-slide wrapper (`SINGLE_SLIDE_FRAME` / `singleSlideFrame(geom)`).
  All `inlineSVG:false` hosts import it — `single-slide-render.ts` (the shared
  hero / restyle / field-card / specimen renderer) calls `singleSlideFrame(geom)`
  directly, `playground.astro` (playground) through the page's JSON data channel
  — so `container-type:size` always gets a definite box and
  the playground `FIT` is deterministic at `scale(w/1280)`. The three used to
  inline the dimensions independently and drifted (the hero pinned the wrapper
  but not `>section`; the playground pinned neither) — which is how this bug
  entered. Any new `inlineSVG:false` host must import from `frame-css.js`, not
  re-type the dimensions.
- **Triggered by:** A new playground/specimen host that renders
  `inlineSVG:false` without importing `frame-css.js`, or any layout leaning on
  `cqi`/`cqh` for sizing.

## Playground preview won't scroll on iOS after opening a settings sheet

- **Symptom:** On the **/playground** — load a
  deck (e.g. the jargon gallery), scroll the preview (fine), open **Galleries** or
  **Deck setup**, change something (e.g. slide size), close the sheet → the preview
  is now frozen. It scrolls again only once focus leaves it (tap elsewhere) or after
  a prolonged delay (10s+). iOS Safari only; desktop Chromium never shows it (faster
  + off-main-thread scrolling), which is why headless wheel tests can't repro it.
- **Cause:** The playground is the React/shadcn surface; its panels are shadcn
  **Sheets** (Radix Dialog), which default to `modal`. A modal Radix dialog engages
  `react-remove-scroll` — it sets `body[data-scroll-locked]` and, crucially on iOS,
  adds non-passive `touchmove` `preventDefault` listeners to block background scroll
  (iOS ignores `overflow:hidden` for touch). On iOS Safari that touch-block lingers
  after the dialog closes until a focus change or a long timeout, freezing the
  preview. The (now removed) vanilla Drawing Board used no Radix dialog and was
  immune — the tell that originally distinguished the two surfaces. Confirmed in Playwright WebKit:
  `body[data-scroll-locked]` was `"1"` while the modal Deck-setup sheet was open.
- **Fix:** Make the playground's preview-side sheets **non-modal** — `modal={false}`
  on the `<Sheet>` Root + `overlay={false}` on `<SheetContent>` (a new opt-out prop
  on the shared `ui/sheet.tsx` primitive; default keeps the modal behavior for
  every other sheet). A live-tool side panel shouldn't lock the page anyway, and
  non-modal lets you watch the preview update as you change front matter. Files:
  `docs/src/components/playground/{DeckSetupSheet,GalleriesSheet}.tsx`,
  `docs/src/components/ui/sheet.tsx`.
- **Don't reintroduce:** any sheet/dialog that overlays a surface the user still
  needs to scroll (the live preview) must be non-modal, or it will scroll-lock iOS.

## The Studio "crashed" and reloaded itself, and nothing was logged anywhere

- **Symptom:** the Studio vanishes and the page comes back fresh, mid-session. The
  console is empty, no error card appeared, no boundary fired, and nothing in
  `ErrorBoundary` / `chunk-load` / `window.onerror` has any record of it. Often
  after a long session, a big deck, or time spent in Present.
- **Cause:** this is not a JavaScript exception, so no in-page handler can see it.
  Either the tab's **renderer process died** (out of memory is by far the most
  common — the Studio holds a live preview iframe, Present's second render surface,
  a Stage window, export workers and on-device model workers at once) or the
  browser **discarded** a backgrounded tab under memory pressure. In both cases the
  page's JS is already gone: `beforeunload`, `pagehide` and every boundary are
  dead, and the reload that follows wipes the console.
- **Fix:** don't go looking in the console — there is nothing there and there never
  will be, because the reload wiped it. Read the crash report instead: the Studio
  records a rolling session record (`docs/src/lib/crash-sentinel.ts`) with the heap
  trajectory, main-thread stalls, every error it saw and the breadcrumb trail.
  **It is at Workspace → General → Crash reports, and nowhere else — nothing
  announces it.** (There used to be a boot toast; it was removed, see the next
  entry.)
  **FIRST CHECK WHETHER RECORDING WAS EVEN ON.** It is **off by default** — the
  same Workspace group carries the switch. If it was off, there is no report and
  there is no way to make one after the fact; turn it on so the NEXT one is
  diagnosable. An empty Crash reports group therefore means one of two different
  things, and the switch is what tells them apart: armed and nothing crashed, or
  never watching. The console IS captured while the page is alive — everything written to
  `console.error` goes into the record with its stack — so an error the app caught,
  logged and degraded around is in the report even though `window.onerror` never
  saw it. The report states what was MEASURED — how memory trended, any errors, any
  freezes, the trail — and never guesses a cause, because no browser will tell a
  page why a tab died. The one exception is a browser-CONFIRMED reclaim
  (`document.wasDiscarded`), which is stated outright because the browser said it.
- **Also check:** "no cause given" is the normal, honest answer, not a broken recorder —
  a force-quit, a shutdown and a flat battery are indistinguishable from a crash
  from inside the page. Check whether the report says the SAME tab came back; only
  that line separates "it reloaded itself" from "you closed it". And on Safari and
  Firefox there are no memory readings at all: `performance.memory` is
  Chromium-only, and the report says so rather than implying a healthy heap.
- **Triggered by:** long Studio sessions, decks with many chart/diagram slides,
  leaving Present or the Stage window open, or a phone backgrounding the tab.
  See `engineering/decisions/2026-08-10-studio-crash-sentinel.md`; to hunt the leak
  behind a report showing memory growth, reach for `npm run torture`
  (`tools/perf-torture/`).

## A "crash" notice appeared on returning to a tab, and nothing had crashed

- **Symptom (historical):** come back to a Studio tab left open in another app or
  another tab for a while, and a toast reads *"The Studio stopped unexpectedly —
  your decks are safe"*. Nothing crashed. It happened again the next time, and the
  next.
- **Cause:** browsers unload backgrounded tabs on their own schedule to reclaim
  memory, and **from inside the page that is indistinguishable from a crash** — the
  session record simply stops, exactly as it would if the renderer had died. The
  boot toast announced every such ending, so the notice most people saw was a false
  alarm, and a false alarm on a schedule is how the one true alarm gets ignored.
- **Fix (shipped):** the toast is gone. Recording captures the same things, but it is now OPT-IN (off by default);
  the report is a place you GO — **Workspace → General → Crash reports** — not a
  thing that finds you. The report also names this ending honestly now: a session
  whose last recorded state was hidden reads *"The Studio stopped while the tab was
  in the background"*, with "nothing to do" as its next step, rather than
  "unexpectedly". See `engineering/decisions/2026-08-18-crash-toast-retirement.md`.
- **Don't reintroduce:** an interruption for this class of ending. The recorder
  cannot tell an ordinary unload from a crash, so anything that shouts about it is
  wrong most of the time it fires.

## The Studio says a feature "hit an unexpected error" on a tab that has been open a while

- **Symptom:** a tab left open across a deploy — or any tab with a flaky connection — opens a
  feature it has not used this session (Foundry, an export, a `.feybon` import) and gets an
  error card or a toast blaming the deck, the file, or "an unexpected error". Reproducible on
  demand: 404 a not-yet-loaded `/_astro/*.js` chunk and click the feature.
- **Cause:** the site serves only the CURRENT deployment (feybon.com is GitHub Pages;
  Cloudflare Pages is PR previews only), so a previous deploy's hashed asset is gone. A page
  that already loaded is fine — it runs the bundle it booted with — but a lazy `import()` for
  something never fetched resolves to a 404. On iOS this is the ordinary case, not an edge one:
  Safari restores tabs from memory without re-navigating, so a phone left on the Studio never
  learns a deploy happened. A correctly-shipped fix (#1233) looked broken on a real device for
  exactly this reason before anyone suspected the tab.
- **What it is NOT:** a crash. And do not read the message as proof a deploy happened — a 404, a
  403, a 500 and being OFFLINE all reject with byte-identical text in both engines (Chromium:
  `Failed to fetch dynamically imported module`; WebKit: `Importing a module script failed.`).
  `docs/src/lib/chunk-load.ts` recognizes the shape and says only what is observable; asserting a
  cause here tells an offline user a falsehood.
- **Recovery is a reload, and only a reload.** A retry cannot work for any cause: the browser's
  module map caches the rejection for the document's lifetime (measured: zero further requests)
  and `React.lazy` replays it. That is why the card offers one button.
- **Testing an iOS fix on this site?** Use a Private tab or force a reload first — a restored tab
  will happily keep serving you the pre-fix bundle while you conclude the fix failed.

## A crash report shows `Script error.` several times and names nothing

- **Symptom:** the crash report lists `window.onerror: Script error.` repeatedly,
  with no file, no line number and no stack, and the trail is mostly those repeats.
  Nothing in the Studio's own code matches.
- **Cause:** that exact string with everything else blank is not a Studio error —
  it is what a browser substitutes when a script it will not let the page read
  throws. The deployed `/studio/` loads **only same-origin** `/_astro/*.js`, so a
  fault in our own code always arrives with a real message and a stack. An opaque
  one therefore points outward: a browser extension, a content blocker, or an
  injected script (a translation or reader-mode feature counts).
- **Fix:** nothing to fix in the engine. The report now folds repeats into one
  line with a count, and states this attribution in calibrated terms
  (`isOpaqueError` in `docs/src/lib/crash-sentinel.ts`). To confirm on the
  reporter's side, load the same deck once with extensions disabled.
- **Also check:** do NOT read a pile of these as the cause of the crash. They are
  usually background noise from the browser, and the useful evidence in that
  report is elsewhere — the memory trend if the browser supplies one, the trail,
  and whether the same tab came back.
- **Triggered by:** any browser with content-script injection; first seen on
  Firefox for iOS. See `engineering/decisions/2026-08-10-studio-crash-sentinel.md`
  § "What the first REAL report changed".

## Data a user deleted comes back when a parked tab wakes up

- **Symptom:** the user clears their data in one tab; later, a record or file
  they deleted is back. No error, no warning — it simply reappears some seconds
  after they return to a tab they had navigated away from.
- **Cause:** the "we've been wiped" broadcast is a `storage` event, and a tab
  that is FROZEN — in the back/forward cache, or Page-Lifecycle-suspended as a
  phone does to a backgrounded tab — is not running tasks and never receives it.
  It thaws with its in-memory state intact and the next timer-driven write
  restores what was deleted. A live event cannot solve this; the failure mode IS
  "the recipient was not running".
- **Fix:** leave DURABLE evidence a waking tab can read, and check it on every
  wake path — `resume`, `pageshow` with `persisted`, AND the periodic write
  itself, which is the belt to those braces (see `catchUpOnWipe` in
  `docs/src/lib/crash-sentinel.ts`). The marker has to survive the wipe, or it
  cannot defend against the next sleeping tab; keep it contentless so that
  exception stays defensible.
- **Also check:** anything that writes on an unconditional timer. Stores that
  write only in response to user action (the deck autosave's 400ms debounce) are
  not exposed — a frozen tab does nothing, so it rewrites nothing.
- **Triggered by:** two tabs, one navigated away from, and any "delete my data"
  action. Reproduce with CDP `Page.setWebLifecycleState('frozen')` — dispatching
  a `resume` event by hand does NOT reproduce it, because the document was never
  actually stopped. See `engineering/decisions/2026-08-10-studio-crash-sentinel.md`
  § "The wipe a sleeping tab slept through".

## A Web Lock held for the life of a page silently kills its bfcache

- **Symptom:** back-navigation to a page becomes a full reload, and any code
  reading `pagehide`'s `persisted` flag stops seeing `true` — so a feature that
  detects "this tab went into the page cache" quietly becomes dead code.
- **Cause:** Chromium refuses to bfcache a document holding a Web Lock
  (`notRestoredReasons: [{reason: "lock"}]`, measured on Chromium 131). The trap
  is that releasing the lock in a `pagehide` handler does **not** fix it:
  eligibility is decided BEFORE `pagehide` fires, so `persisted` is already
  `false`, and a release gated on `persisted` can never run. The mitigation and
  the thing it mitigates are circularly dependent.
- **Fix:** treat "hold a lock for the document's lifetime" and "stay
  bfcache-eligible" as mutually exclusive and decide which the page needs. There
  is no arrangement of release handlers that gets both.
- **Also check:** whether anything downstream reads `persisted` — that is where
  the damage shows up, and it will be silent. In the Studio it was the iOS tab
  eviction signal, three files away from the lock.
- **Triggered by:** `navigator.locks.request(..., () => new Promise(() => {}))`
  as a liveness beacon. See
  `engineering/decisions/2026-08-10-studio-crash-sentinel.md` § "What the first
  REAL report changed", defect 1, attempt 3.

## Installed iOS PWA: "Connect OpenRouter" doesn't stick

- **Symptom:** On an iPhone with the docs site added to the home screen, a
  user connects OpenRouter in the Playground/Studio, but the installed app
  keeps asking them to connect (or the reverse: connected in the app, not in
  Safari).
- **Cause:** iOS gives an installed (standalone) PWA **separate storage**
  from Safari. The OAuth round-trip can bounce through Safari proper, so the
  key lands in Safari's `localStorage` — invisible to the installed app. Not
  fixable site-side; it's platform storage partitioning.
- **Fix:** connect from inside the surface you'll actually use. Related iOS
  limits (the 7-day storage eviction — Safari tabs only, installed apps are
  exempt — and the fixed `theme_color`):
  `engineering/decisions/2026-07-02-docs-pwa.md` § iOS caveats.

## The Present rail is completely invisible under `forced-colors: active`

- **Symptom:** In Windows High Contrast (or Chromium with
  `Emulation.setEmulatedMedia forced-colors: active`), the Present rail's
  track, its buffered range, its played fill AND the playhead mark all
  disappear. A `Highlight`-colored reference bar rendered in the same row
  shows up fine, so the row is laid out and painted — the rail's own ink is
  what goes.
- **Cause:** Every tier resolves through `--accent` / `--bg`
  (`docs/src/components/studio/present-rail-tiers.ts`), and forced-colors mode
  overrides author colors with the system palette. Nothing in the rail opts
  into `forced-color-adjust` or restates itself in system colors
  (`Highlight`, `CanvasText`), so all four tiers collapse to the same
  system-supplied background.
- **Mitigation:** None shipped. A `@media (forced-colors: active)` block
  painting the tiers in system colors — and distinguishing buffered from
  played by BORDER STYLE rather than tone, since tone is unavailable there —
  is the shape of the fix.
- **Triggered by:** Presenting with High Contrast on.
- **PRE-EXISTING, found not caused.** Verified in real Chromium against both
  the pre-#1389 three-tone ladder and the hatch that replaced it: **both**
  vanish identically, so the buffered-range rework did not make this worse and
  did not introduce it. Logged here rather than pulled into that diff (HARD
  RULE #18, off-path). It matters more than its size suggests: the buffered
  edge advancing while the played edge is frozen is the only signal that says
  "still working, not crashed", and in High Contrast there is no rail at all.
- **Removable when:** the rail carries a forced-colors block.

## A multi-line toast renders as a giant lozenge with its last line cut off

- **Symptom:** a toast carrying a title AND a description looks like an oversized
  black oval, its bottom line of text clipped by the shape's own curve. Reported
  as "not styled / not on brand".
- **Cause:** the shared Sonner toast is a **capsule** (`rounded-full`), which is
  the correct idiom for one short line ("Deck saved"). Stretched around three
  lines the radius stays 9999px, so the curve eats the corners of its own content.
- **Fix:** already handled in the primitive — `docs/src/components/ui/sonner.tsx`
  switches to a 16px card whenever Sonner renders a `[data-description]` element.
  If you are adding a similar override, note the `!`: Sonner's own
  `[data-sonner-toast]` rule is **unlayered** and beats a layered Tailwind
  utility whatever its specificity (HARD RULE #26). Without `!` the class sits in
  `class`, matches, and silently loses — measure `getComputedStyle`, don't trust
  the class list.
- **Triggered by:** any `toast(title, { description })` call. See
  `engineering/decisions/2026-08-10-studio-crash-sentinel.md` § 5.

## On a phone, a toast covers a panel's bottom search field

- **Symptom:** at phone width, "Added 1 reference file." (or any toast) sits on the
  Library's search field for as long as it shows. Measured at 390px: toast y 774-828,
  field y 801-823.
- **Cause:** the toaster is bottom-center with Sonner's 16px phone offset, and a phone
  panel docks its one field at the bottom too (`PanelDock`, `docs/src/components/ui/panel.tsx`).
- **Fix (shipped, #3356):** `PanelDock` carries the `panel-dock` class, and one rule in
  `docs/src/styles/tailwind.css` lifts a phone toast 4.5rem while a dock is open
  (`:root:has(.panel-dock) [data-sonner-toaster][data-y-position="bottom"]`). It is CSS,
  not a measuring hook, because the hook cost 170 gzip bytes of eager JS on every route and
  pushed the Studio past its route-budget ceiling. 4.5rem clears a one-field dock (65px
  measured); a taller dock, or a bottom field outside `PanelDock`, needs its own lift. Pinned by
  `docs/e2e/library-deck-import.spec.ts` ("the import toast stands above").

## A status toast shows text from the message BEFORE it, or the wrong shape

- **Symptom:** a one-line confirmation ("Deck saved.") renders as a tall card
  carrying explanatory lines from some earlier, unrelated message. Or an `action`
  button survives onto a message that has nothing to undo.
- **Cause:** Sonner keys its store by toast id and `Observer.create` **merges**
  into an existing entry rather than replacing it — `{...toast, ...data}`,
  `sonner@2.0.7 dist/index.mjs:152-168`. Every Studio status message shares one id
  (that is what stops them stacking), so any field a call OMITS keeps the value
  the previous message left behind. The shape follows: the primitive switches to a
  16px card whenever `[data-description]` is present.
- **Fix:** raise status through `notify` (`docs/src/lib/notify.ts`), which
  passes `description` AND `action` on every call **including as `undefined`** —
  that is what clears the previous one. Don't inline a `toast()` on the pill's id at
  a call site, and don't "tidy" either unconditional key into a conditional spread;
  `notify.test.ts` pins both. The merge itself is in the Toaster's own
  subscriber (`dist/index.mjs:972-983`), **not** `Observer.create` — the default
  `toast()` export runs `toastFunction` → `ToastState.addToast`, which appends with
  no merge branch at all, and only `Observer.create` clears `dismissedToasts`.
- **Related:** a toast that carries an ACTION (Undo, Reload) deliberately keeps its
  own id and its own slot, so it is not subject to this. See
  `engineering/decisions/2026-09-13-one-status-pill.md`.

## A message raised right after another one flashes and disappears

- **Symptom:** a confirmation appears and is gone almost immediately, roughly three
  seconds after the message before it. Raised from the same place that works fine
  the rest of the time.
- **Cause:** auto-close does not remove a toast — it starts a 200ms exit animation
  and schedules `removeToast` for the end of it (`TIME_BEFORE_UNMOUNT`,
  `sonner@2.0.7 dist/index.mjs:425,574`), and that pending removal matches **by id
  value**. A message raised on the same id inside that window renders, then dies on
  the previous message's timer.
- **Fix:** handled in `docs/src/lib/notify.ts` — the pill's id is reused only
  while it is LIVE, and rotates once it has closed. If you introduce another shared
  id anywhere, you inherit this and must do the same. Liveness must come from
  Sonner's `onAutoClose`/`onDismiss`, not a clock: a hover pauses the dwell.
- **The other edge (trap 3):** Sonner shows a toast one macrotask after `toast()`
  is called (`setTimeout` + `flushSync` in the Toaster's subscriber). A message
  raised a moment BEFORE the dwell ends reuses the live id, and the old pill's close
  can fire before the merge lands: the new text merges into a pill already marked
  `data-removed`. The close is therefore judged by id, not by which raise registered
  it, and the swallowed message is raised again on a fresh id. Before that, the slot
  also stayed "live" on the dead id, so the next message vanished as well. That is
  how studio-smoke lost "Saved .pricing-trio" after a layout generate
  (`engineering/decisions/2026-11-04-ci-flake-audit.md` §3). `notify.dom.test.tsx`
  pins both halves with fake timers, and `e2e/status-pill.spec.ts` stages the same order
  in Chromium, WebKit and Gecko by queuing the raise ahead of the dwell timer.
- **Related:** raising twice in ONE tick is a different thing and still destroys the
  first message — that is what sharing a pill MEANS. Compose one message instead;
  the Library's import funnel did exactly this and told the reader a corrupt file
  was empty.

## A DOM census over the chrome agrees with itself, but it is reading the wrong elements

- **Symptom:** a spec enumerates every control in a row and compares the sets
  across two states. It passes. What it actually compared was six identical
  placeholder keys and one real control — `["rule 1", "rule 2", "rule 3",
  "rule 4", "rule 5", "Search or run a command", "rule 6"]` at a width whose
  row draws **no** separators at all.
- **Cause:** `el.hasAttribute('data-slot')` is not "this is a separator."
  **Every** shadcn primitive in `docs/src/components/ui/` stamps `data-slot` —
  `Button` carries `data-slot="button"`, `Separator` carries
  `data-slot="separator"` — so the loose test swallowed every button in the row
  and keyed each one as a rule. Two states then "agreed" on a list of names
  that described neither.
- **Fix:** compare the VALUE (`getAttribute('data-slot') === 'separator'`),
  never the presence of the attribute.
- **And pin the census against emptiness, by NAME.** A census that finds nothing
  agrees with itself, so assert that the controls you know are always there —
  for the Studio header, the brand link, the workspace launcher, the deck
  switcher and the ⋯ menu — are in the result. A COUNT floor looks equivalent
  and is not: it has to be re-derived every time a width ladder moves a control
  into an overflow menu, so it rots into either a false red or a number nobody
  trusts.
- **Guard:** `readRow` in `docs/e2e/studio-header-fit.spec.ts`, which is the
  census this bit. See `engineering/decisions/2026-09-05-studio-one-header.md`.

## A control's own icon renders sliced/outside its button, and every overflow guard is green

- **Symptom:** A control in a tight toolbar paints part of itself outside its
  own border — the Studio deck switcher's chevron sat up to 20.5px past the
  pill's right edge, visibly clipped against the pill's border. Meanwhile
  `check:overflow` passes, `studio-header-fit.spec.ts` passes, and
  `header.scrollWidth - header.clientWidth` reads **0** the whole time.
- **Cause:** `min-width: 0` on a flex item lets it shrink below the intrinsic
  width of its OWN `shrink-0` children. They keep their size and render
  outside the parent's box. Nothing about that grows any ancestor's
  `scrollWidth`, so a page- or row-level oracle cannot see it — and the
  element most likely to hit this is precisely the one designed to *absorb* a
  row's pressure so the row's `scrollWidth` stays quiet.
- **Why `scrollWidth` on the offender doesn't catch it either:** an
  `overflow: visible` box omits its end padding from `scrollWidth`. Measured
  on the real pill: 11px of actual spill reported as `scrollWidth -
  clientWidth === 1` — inside the 2px tolerance both guards use. Measure
  **geometrically** (child rects vs. the parent's padding box) or you get a
  green run over a visible defect.
- **Fix:** Floor the absorber with `min-width` at the width its own
  non-shrinking content occupies (paddings + gaps + every `shrink-0` child),
  so the ROW overflows honestly where the row-level guards can see it. Then
  find the width that floor costs — if the row only "fit" because the absorber
  was clipping itself, it did not fit.
- **Guard:** `noChildSpill` in `docs/scripts/check-overflow.mjs` (per-PR) and
  `readPill` in `docs/e2e/studio-header-fit.spec.ts`, which also re-derives the
  declared `min-width` from the rendered box so the constant can't rot.
- **Two structural alternatives that do NOT work** (both measured in Chromium,
  don't re-litigate): dropping `min-width: 0` so the parent's own
  `min-width: auto` floors it pins the parent at the FULL untruncated title
  width — a flex item's min-content contribution is not reduced by
  `min-width: 0` on the truncating child; and `contain: inline-size` on that
  child zeroes its intrinsic size in BOTH directions, so the parent never
  grows to show a title at all, at any width.
- **Triggered by:** #1417.

## A CodeMirror `@media (pointer: coarse)` block has no effect on a real touch device

- **Symptom:** Touch-only sizes declared in a CodeMirror `EditorView.theme`
  silently never apply. The lint popup's fix button measured **28px** on a
  genuine coarse pointer where the palette asks for 44px — while
  `matchMedia('(pointer: coarse)').matches` reported `true`, the palette object
  was valid, both surfaces built, and every unit test passed.
- **Cause:** A palette object is a flat map that `style-mod` compiles to a
  stylesheet **in key order**, and a coarse-pointer rule usually targets the
  SAME selector as the base rule it overrides — so the two have equal
  specificity and later-in-the-object wins. Put the `@media` block above the
  base rules (or above a `...spread` that contributes them) and it loses to the
  very declarations it exists to override.
- **Fix:** Keep `'@media (pointer: coarse)'` **last** in the palette object, below
  every spread that contributes base rules.
- **Second trap, same cause:** a shared module must NOT carry its own
  `'@media (pointer: coarse)'` key. Spreading it into a palette that already has
  one *replaces* that block wholesale — in this codebase that would drop the
  16px `.cm-content` lift that stops iOS Safari auto-zooming on focus. Export
  the coarse rules separately (`lintThemeCoarse`) and merge them explicitly.
- **Why no cheap guard catches it:** nothing about it is a type error or a
  failing assertion on the object; only a real coarse pointer shows the defect.
  Pinned by an ordering test in `docs/src/lib/lint-theme.test.ts` that asserts
  the `@media` key appears after the `...lintTheme` spread in both consumers.
- **Triggered by:** the lint-popup redesign,
  `engineering/decisions/2026-08-16-lint-popup-finding-card.md`.

## Select-all in the Playground editor paints a light lavender slab

- **RESOLVED AT THE ROOT (2026-09-13) — `drawSelection()` is gone.** Everything below
  describes a mechanism the Playground no longer runs, and it is kept because the
  CAUSE recurs (see the matching-bracket entry below, same trap, different package)
  and because the contrast measurements it records still govern `::selection`.
  The extension was buying a drawn caret and a drawn selection; nothing on either
  editor needed it (no multiple selections, no rectangular selection, no search
  multi-cursor), and it charged a 1px accent hairline the Studio's editor never drew,
  a duplicate `--cm-selection` token, a third unreachable copy in the Studio's own
  palette, and this whole cascade fight. The selection is now the NATIVE highlight on
  every surface, owned by one rule — `::selection` in `styles/native-widgets.css`.
  Pinned by `docs/e2e/editor-selection-parity.spec.ts`, which drives BOTH editors and
  asserts they paint the same selection and the same caret.

- **Symptom:** Select-all in the Playground's markdown editor covers the text in
  a pale lavender band that ignores the palette — body text over it measured
  **1.21:1** on cuoio-dark. The SAME action in the Studio's editor is fine. The
  band still carries a correct accent hairline, which is what makes the symptom
  read as "the palette half-applied".
- **Cause:** CSS **specificity**, and the hairline is the tell. The Playground
  editor runs `drawSelection()`, so the selection is DOM (`.cm-selectionBackground`
  divs in a `.cm-selectionLayer`) rather than the native highlight — and
  `@codemirror/view`'s **base theme** paints those divs through a five-class
  selector, `&light.cm-focused > .cm-scroller > .cm-selectionLayer
  .cm-selectionBackground` (`#d7d4f0`; the dark arm is `#233`). A plain
  `&.cm-focused .cm-selectionBackground` key in your own `EditorView.theme()`
  compiles to **three** classes and loses. Only the `background` lost — the palette's
  `box-shadow` edge had no base rule to fight, so it kept painting.
- **`&light` is not the bug.** `EditorView.theme(spec)` marks an editor dark only
  when passed `{ dark: true }`, so a palette-driven editor is classed `light` on
  every mode — but the dark arm is the same five-class selector, so marking it dark
  just swaps which slab you get.
- **Fix:** Match the base theme's selector SHAPE and add one class, so the win is
  specificity rather than stylesheet order:
  `&.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground`.
  Pinned by `docs/e2e/editor-selection-parity.spec.ts` (both color modes),
  which asserts the band's rgb tracks `--accent` and names the four base literals.
- **Winning the cascade is not the same as being right, and this one wasn't.** With
  the base theme beaten, the recipe it restored — `--accent` at 22%, ink left alone —
  was itself measured across all 18 palettes in both modes against the six inks these
  editors paint. Primary text (heading, body) cleared AA on 35 of 36 palette-modes and
  secondary text (comments, punctuation, the syntax inks) cleared AA-large 3:1 on all
  36 — but only just: worst 3.01, and the one primary failure was `--text-body` at
  **4.32 on cuoio/light, the site's default palette and mode**. An earlier pass had
  tuned that same wash and named cuoio-light as the binding case in its own comment;
  it landed 0.18 short. The wash is now **18%**, where primary text clears 4.61
  everywhere and secondary sits at 3.28 or better, and it barely changes how the band
  looks (median OKLab distance from the canvas 0.146 → 0.118).
  **Two lessons worth more than the number.** First, a contrast claim about a themed
  surface means nothing until it is swept over every palette AND every ink that lands
  on it — checking one ink on one palette is what produced the 0.18 miss. Second, the
  bar has to be stated: at full AA for *every* ink, including comments, 35 of 36
  palette-modes fail and no wash of any alpha can pass, because `--text-muted` is
  designed to sit close to the canvas and lifting it was already tried and rejected on
  measurements (the `--syntax-*-ink` tier in `tools/build-docs-portal.js` removed its
  `muted` role — the repair collapsed comment-to-body separation on 26 of 36
  palette-modes). The bar here is AA for primary text, AA-large for secondary.
- **The number lives in two files** — `::selection` in `docs/src/styles/native-widgets.css`
  for every surface that uses the native highlight, and `--cm-selection` in
  `docs/src/playground/editor.js` for the one that draws its own. Nothing in the cascade
  makes them agree; `docs/src/playground/editor-selection.test.ts` fails when they drift.
- **The general trap:** any `EditorView.theme()` key that only names the element
  can be out-specified by the base theme's `&light`/`&dark` compound selectors — or
  by a plain `&.cm-focused` one, which is how the same trap took the matching-bracket
  highlight in a DIFFERENT package (see "The matching-bracket highlight is teal on
  every palette" below). `&` counts as a class.
  Before assuming your palette lost to stylesheet ORDER, read the base theme's
  selector for that class in `@codemirror/view/dist/index.js` and count classes.
- **Beware the misdiagnosis this one already caused:** a `requestAnimationFrame`
  reflow sat in `createEditor()` for months, on the belief that iOS Safari painted
  a "system lavender" tint before CodeMirror's palette landed. The lavender was
  `#d7d4f0` — CodeMirror's own base color — so no reflow could ever have fixed it,
  and the workaround was removed with the real fix. A color you can't place is
  worth grepping for in `node_modules` before it becomes a platform story.
- **Not the Studio's problem:** `components/studio/editor-theme.ts` has no
  `drawSelection()`, so its selection is the NATIVE highlight, owned by
  `::selection` in `styles/native-widgets.css` — no base-theme rule to lose to.

## The matching-bracket highlight is teal on every palette

- **Symptom:** Put the caret next to a bracket in the Playground editor and the
  matched pair is boxed in **teal** — the same teal on cuoio's warm gold, on onyx,
  and on the four a11y palettes. A bracket with no partner gets a fixed **red**,
  which is the one hue `a11y-protanopia` and `a11y-deuteranopia` exist to avoid.
  Nothing in the palette moves either color.
- **Cause:** The same specificity trap as the select-all slab above, one package
  over. `@codemirror/language` ships
  `EditorView.baseTheme({ '&.cm-focused .cm-matchingBracket': { backgroundColor:
  '#328c8252' } })`, and **`&` compiles to the base theme's own generated class**, so
  that selector carries THREE classes. The editor's key was a bare
  `.cm-matchingBracket`, which `EditorView.theme()` prefixes to TWO. The base rule
  won. `--cm-match` resolved correctly on all 36 palette-modes the whole time and
  **no rule ever read it**. `.cm-nonmatchingBracket` was never themed at all.
- **`Prec.lowest` is not a defense.** `EditorView.baseTheme` wraps its module in
  `Prec.lowest`, which is easy to read as "the base theme always loses". It orders
  the *stylesheets*; specificity is settled before order ever matters.
- **The tell was a state-dependent color.** Under the bare key the mark was teal
  while focused and an accent wash while blurred — measured on the built site as
  `rgba(50, 140, 130, 0.32)` then `color(srgb 0.478 0.353 0.063 / 0.16)`. That is the
  signature of a `.cm-focused`-scoped base rule beating an unscoped palette rule: the
  moment the base selector stops matching, yours starts painting. A highlight that
  changes color on blur is a cascade report, not a theming bug.
- **Fix:** two arms, because the base rule is `.cm-focused`-scoped and the two focus
  states are genuinely different cascades:
  `&.cm-editor .cm-matchingBracket, &.cm-editor.cm-focused .cm-matchingBracket`
  (four classes on the focused arm, three on the blurred, which has no competitor).
- **It is a RING now, and that is a measurement result, not taste.** The bracket AT
  THE CARET is always on the active line — the caret is what marks it — so any fill
  stacks on the active-line band. (Its partner often sits on another line over bare
  `--bg`, which measures about a point better; the caret-side one binds.) Swept over
  18 palettes x 2 modes
  against the six inks these editors paint, the active line alone clears with room
  (primary 5.03, secondary 3.69), but an accent wash on top of it fails AA from
  **10%** upward (4.42 for `--text-body` on cuoio/light, the site's default palette
  and mode). 8% passes at 4.53 and is too faint to be worth a token. **There is no
  alpha that is both visible and AA**, so the fill is gone and a 1px ring carries the
  signal: a ring sits at the cell's edge rather than under the ink, so the ink's
  background stays exactly the active line's 5.03. Matched is solid `--accent`,
  unmatched is **dashed** `--fail`.
- **The dashed arm is load-bearing, not decorative.** The base theme separated matched
  from unmatched by hue alone, and on the four a11y palettes hue cannot carry it: they
  tune `--accent` and `--fail` for their own CVD, which puts the two rings **1.52:1**
  apart on achromatopsia, 1.49 on protanopia and 1.40 on tritanopia — the same color,
  to a reader. Line style is the channel that survives that. Do not "simplify" the two
  rules into one that differs only in `var()`.
- **The number in the old comment measured a color nothing painted.** `--cm-match`
  carried a note calling it "2.71:1 worst (onyx/light) for secondary ink", logged as
  a known finding. That figure is reproducible — an accent wash at 26% really does
  measure 2.70 there — but it described a declaration that lost its cascade, so it
  was never what a reader saw. **A contrast number is about a rendered surface; if it
  was not read off one, it is arithmetic about a hypothesis.** Sweeping over bare
  `--bg` made the same mistake a second time in this very fix: the first cut shipped
  16% / 12% washes measured against a background the bracket at the caret never has.
  Looking at the rendered result is what showed the active-line band underneath.
- **Pinned by** `docs/e2e/playground-bracket-contrast.spec.ts` (both color modes,
  both focus states, on the real Playground) and
  `docs/src/playground/editor-bracket-marks.test.ts`, which is the per-PR half: it
  reads the base selector **out of `node_modules`** and fails if ours stops
  out-specifying it, so a dependency bump that lengthens the base selector cannot
  reintroduce this quietly.
- **The general rule, now with two instances:** before assuming your
  `EditorView.theme()` key lost to stylesheet ORDER, open the base theme for that
  class and **count classes** — remembering that `&` is one of them. Two packages
  have now beaten a plain element key on this surface.

## The two deck editors dressed themselves independently

- **Symptom:** The Playground and the Studio render the same CodeMirror DOM and look
  subtly unlike each other — the Playground rings a selection with a 1px accent
  hairline and the Studio does not; the carets are different colors; the type sizes
  differ. A fix to one editor's chrome silently skips the other.
- **Cause:** two `EditorView.theme()` objects, each declaring `&`, `.cm-content`,
  `.cm-gutters`, `&.cm-focused` and the coarse-pointer guard for itself. The LINT
  surface and the tooltip shell had already been extracted to `lib/lint-theme.js` for
  exactly this reason; the editor's own chrome never was, so it forked and drifted.
- **Fix:** `docs/src/lib/editor-chrome.js` — one definition, spread by both. It shares
  what must never differ (canvas, ink, gutter, caret, focus ring, the iOS zoom
  guard) and takes the rest as PARAMETERS (type size, padding, line-height, gutter
  divider), so a real per-surface difference is declared at the call site instead of
  being two forks nobody compares.
- **The caret moved to `--text-body`, and that is the AA argument, not taste.**
  `caretColor` marks the insertion point among the text you are typing, so it must
  stay as legible as that text. `--text-body` is AA against `--bg` by contract;
  `--accent` is a brand color with no such guarantee. The Studio already argued this;
  the Playground used `--accent` on a surface where the native caret did not even
  render (drawSelection() drew its own).
- **FOUR of the Studio's rule groups were DEAD, and deleting them is most of the
  cleanup.** Its surfaces install neither `highlightActiveLine()` nor
  `drawSelection()`, so `.cm-activeLine`, `.cm-activeLineGutter`, `.cm-cursor` and
  `.cm-selectionBackground` never rendered there — measured on the real Studio, zero
  elements of each after a select-all. The selection rule was the worst: a third copy
  of the 18% accent wash, unreachable, and invisible to the test that compared the
  other two. **Do not "reconcile" a value against a rule that never paints** — the
  Studio's `.cm-activeLine` carried 5% against the Playground's 12%, and converging
  on the Studio's number would have shipped the near-invisible band the 12% was
  measured to fix.
- **TWO FOOTGUNS in a spread-based palette, both silent, both cost real time here.**
  A palette spec is a flat object literal, so:
  1. **A duplicate key REPLACES, it does not merge.** Writing `...editorChrome({…})`
     and then a second `'&': {…}` below it for your tokens drops the shared `&`
     entirely — `height`, `fontSize`, `color`, `backgroundColor`, gone, with no lint
     error, because a spread and a literal key are not duplicate keys to a linter.
     That shipped in a first cut here and put the Playground's editor at 16px instead
     of 13.5px; only a computed-style read on the real page caught it. Surface tokens
     go through the module's `vars` parameter for this reason.
  2. **A shared module must not carry its own `@media` key** — it would replace the
     consumer's, taking that consumer's other coarse-pointer rules with it. Hence the
     separate `editorChromeCoarse` export, the same shape `lib/lint-theme.js` uses for
     `lintThemeCoarse`, spread INSIDE each consumer's own `@media` block, which stays
     LAST in the object (same-specificity rules resolve in key order).
- **Three consequences of going native, none of them bugs, all of them undisclosed the
  first time round.** (1) **On WebKit the selection does not survive blur** — click a
  toolbar control and the highlight goes (measured, real WebKit: focused `213,203,178`,
  blurred `234,228,214`; Chromium keeps painting it). `drawSelection()`'s DOM persisted
  on both. The Studio always behaved this way. (2) **The Playground lost a focus ring** —
  @codemirror/view's base `outline: 1px dotted #212121`, replaced by a bare
  `outline: none` as the Studio had always done. It was palette-blind (near-black on a
  dark palette) and deserved to go; what replaced it did not, and it has since been
  replaced again — see the next bullet. (3) **Touch gets OS selection handles** it did
  not have, which is the platform behavior a drawn band was hiding.
- **A `contenteditable` MATCHES NOTHING IN THE SITE'S FOCUS-RING SELECTOR, so the
  editors fell out of the site's focus language by accident.** `styles/native-widgets.css`
  carries the one ring — `outline: 2px solid var(--accent)`, `outline-offset: 2px` — on
  `:where(a, button, input, select, textarea, summary, [tabindex])`. CodeMirror's
  `.cm-content` is a `contenteditable` div with **no** `tabindex`, so it matches none of
  them; measured on the real Playground by walking every stylesheet in the document and
  testing each outline-bearing selector against `.cm-editor` and `.cm-content`, **zero
  rules of ours matched either**. The shared chrome now draws the site's ring itself.
  **Two things that sound like the reason and are not**, both
  measured, both in `engineering/decisions/2026-09-13-editor-focus-ring.md`: the caret
  alone DOES satisfy WCAG 2.4.7 (W3C's Understanding text names a text field's vertical
  bar as the indicator), and CodeMirror scrolls the caret back into view on refocus
  (`scrollTop` 0 → 1266 on a document taller than its pane), so "focus lands and nothing
  is visible" never happens. The reason is consistency, and it is enough on its own.
  **A `:focus-visible` arm would change nothing** — browsers treat a text-editing
  surface as always focus-visible, so `.cm-content` matches it after a plain mouse
  click; a native `<textarea>` here already rings on click for the same reason.
- **THE RING IS A `::after`, NOT AN `outline`, AND THE EDITOR HAS TWO FOCUS CHANNELS.**
  An inset outline is erased along the gutter: `.cm-scroller` is
  `position: relative; z-index: 0`, so it opens a stacking context that paints after
  `.cm-editor`'s outline, and `.cm-gutters` inside it is `position: sticky; z-index: 200`
  over an opaque `var(--bg)`. Measured with a red test outline on the real focused
  Playground, the gutter erases the whole 37px left band including both left corners;
  an outward `outline-offset: 2px` is clipped by the `overflow: hidden` pane instead. So
  the ring is a `z-index: 1` pseudo-element — above `.cm-scroller`'s `0`, below
  `.cm-panels` (300) and `.cm-tooltip` (500).
  **The two channels are `outline: none` (suppress CodeMirror's dotted `#212121`) and
  the `::after` (draw ours), and writing one without the other is a defect that
  shipped.** Replacing the suppression with the ring brought the base rule back — two
  rings, an accent one with a near-black dotted one 1px outside it. **It was computed on
  all four editor surfaces and PAINTED on one**: the Playground and Studio panes clip
  it, and `.specimen-editor-host` is `overflow: visible`, so the layout pages showed
  it. A checker found it, not a gate; `editor-selection-parity.spec.ts` now reads
  `.cm-editor`'s own `outline` on every surface, and opens the Specimen precisely
  because it is the surface where this class of defect is visible rather than merely
  present.
- **THE RING'S RIGHT EDGE INSETS 1px, BECAUSE `--border` SITS TOO CLOSE TO `--accent` ON
  MOST PALETTES.** Flush on all four sides, the right edge lands against the pane
  splitter, which paints `var(--border)`. Measured over 18 palettes x 2 modes on both
  deck editors: top and bottom cleared 4.60:1 against their real neighbors, and the right
  edge was **under 3:1 on 30 of 36 palette-modes, worst 1.11:1 on onyx/dark** — focused
  and unfocused rendered the same white band. **The two tokens are byte-identical on
  exactly ONE palette-mode** (onyx/dark, both `#FFFFFF`); the rest are merely too close,
  `--accent` against `--border` being under 3:1 on 29 of 36 by token arithmetic. An
  earlier version of this entry claimed six palettes "resolve to the same value" and
  named ardesia, which clears 3:1 in both modes and does not fuse at all. `inset: 0 1px 0 0` leaves a strip
  of canvas between ring and splitter, so both of the ring's sides face `--bg` and it
  clears 5.24:1 everywhere; pixel-sampled at 4x, 5 distinct bands on all 36 against 3-4
  when flush. **The general trap: an inset indicator's outer neighbor is not the canvas,
  it is whatever the LAYOUT puts next to the box** — and two tokens that differ on most
  palettes can be identical on a few. Sample the neighbor; do not reason about it.
- **AN EMBEDDED `CodeField` DECLINES THE RING — `editorChrome({ focusRing: false })`.**
  Two measured reasons. Three of its SEVEN call sites (LayoutStudio x2, Foundry's
  manifest field) sit in a `rounded-lg border … focus-within:border-[var(--accent)]`
  box, where the ring added a second, SQUARE accent line 1px inside the rounded one.
  And CraftLab's host is `max-h-[26rem] overflow-auto` with no definite height, so
  `.cm-editor` grows to the whole document (measured: clientHeight 415, scrollHeight
  846) and an inset ring anchored to it scrolls its top and bottom edges out of view.
  **Declining the ring is never declining the suppression** — the dotted default dies on
  every surface. One host still paints nothing (Foundry's Palette CSS field); that is
  the status quo, recorded in the decision note, not a regression from this change.
  The Studio's **Compose** view is ProseMirror, not CodeMirror, so none of this reaches
  it — also pre-existing, also recorded there.
- **The active-line band stands down while a selection is up**, and that is a contrast
  fix. `highlightActiveLine()` decorates the line at every range's head whether the range
  is empty or not, so a selection covering the caret's line stacked 12% + 18% accent =
  27.84%. On cuoio/light `--text-body` read **3.96:1** there, under AA, while the same
  selection over bare `--bg` reads 4.61 — and the spec that was supposed to catch it
  composited over `--bg`, so it passed. **A contrast spec must read its background from the
  live DOM, not assume the canvas.** The parity spec now does.
- **A CONTRAST SPEC THAT ONLY DRIVES THE DEFAULT PALETTE IS A FILE SWEEP WEARING A
  BROWSER'S CLOTHES.** The 18% wash was chosen from arithmetic over the token files;
  the browser only ever confirmed cuoio, so 17 of 18 palettes were never rendered for
  the claim. The parity spec now loops all 18 in both modes on both editors, and
  switching palette is one `data-palette` write plus the `feybon-chrome-change`
  announcement — exactly what `setPalette()` does, with `site-chrome-first-paint.spec.ts`
  already pinning that the real control lands there. Mutation-proved: moving ONE
  palette's `--text-body` in the served stylesheet (onyx/light `#3a3a3a` → `#9a9a9a`)
  fails the light test at 1.84:1 and leaves the dark one green.
- **A TOKEN READ BACK FROM `getComputedStyle` MAY BE THREE-DIGIT HEX, and slicing it
  by index reads `NaN`.** A custom property comes back as AUTHORED text and the
  generated sheet is minified, so `#FFFFFF` arrives as `#fff`. The helper the parity
  spec shipped with, and `bracket-contrast` copied —
  `[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))` — returns `NaN` on those,
  and a `NaN` ratio makes every `toBeGreaterThanOrEqual` meaningless in whichever
  direction that spec's assertion happens to point. Nothing saw it because every
  token these specs READ is six digits under cuoio, the palette they drove — cuoio
  does ship a shorthand `--on-accent:#fff`, so "cuoio has no shorthand" is the
  wrong lesson; nothing read it. indaco's `--bg` is the first shorthand a sweep
  meets. The parity spec now parses 3/4/6/8-digit forms and THROWS on anything that
  is not a hex literal.
  **That parser, the computed-color parser and `ratio` now live in one module,**
  `docs/e2e/color-contrast.ts` (#2200), so the next contrast spec cannot inherit
  the broken copy the way `playground-bracket-contrast.spec.ts` did — it carried
  the index-slicing helper until then, safe only because it never changed palette.
  Two of the three specs first recorded here as carrying that copy never had it:
  `playground-kpi-pill.spec.ts` parses computed `rgb()` / `color(srgb …)`, reads no
  token, and drives burgundy / indaco / carbone rather than cuoio; and
  `crash-sentinel.spec.ts` measures off a 1x1 canvas inside `page.evaluate` — which
  is also why it is not a caller and is not meant to become one: an `evaluate`
  callback is serialized to the browser and cannot close over an import.
  `stage-window.spec.ts` keeps its own copy for that same reason.
- **The shared parser reads NUMBERS OUT OF A STRING, so it is right for `rgb()`,
  `rgba()` and `color(srgb …)` and wrong for anything else.** `oklab(1 0 0 / 0.8)`
  reads as near-black and reported 1.21:1 for text that is actually white
  (`crash-sentinel.spec.ts`, measured); `color(rec2020 …)` turns the color space's
  name into a channel. Every value the three callers read today is one of the three
  it handles. A surface that starts emitting another form does not get a wider
  regex — it gets `crash-sentinel`'s answer: paint the color on a 1x1 canvas and
  ask the browser for the pixel.
- **The alpha of a computed `rgba()` comes from the PARSER, not from a
  trailing-number regex.** `bracket-contrast` read its active-line alpha with
  `/[\d.]+\s*\)$/`, which lands on the BLUE CHANNEL the moment the band comes back
  opaque `rgb(r, g, b)` — compositing the ink's ground against an "alpha" of 30.
  Measured on the real Playground with the band forced to `rgb(20, 20, 30)`: the
  regex ground is `[-6650, -6563, -6118]`, out of gamut on every channel, against
  `[20, 20, 30]` from the parser. Same family of bug as the index slice, same fix:
  one parser that reports what it actually found (`parseColor` returns
  `{ rgb, alpha }`).
- **Pinned by** `docs/e2e/editor-selection-parity.spec.ts` (both editors, both color
  modes, all 18 palettes, asserting they paint the SAME selection and caret and that
  every ink clears its floor on the background read from the live DOM) and
  `docs/src/playground/editor-selection.test.ts`, which asserts neither palette
  re-declares a local selection and neither re-imports `drawSelection()`.

## A chat panel's state lands on whichever deck is on screen when the turn ends

- **Symptom:** In the Studio's Mastro panel, a turn started on deck-1 that
  finishes while the author is looking at deck-2 leaves its residue in deck-2:
  the streaming bubble painted there, the composer stuck showing **Stop**, or —
  the last of the three — "Connect a model in Workspace → AI" / "Spend blocked" /
  "Something went wrong" appearing in a transcript that asked for nothing. The
  offline case also **opened the Workspace sheet** over that deck.
- **Cause:** `MastroChat` renders ONE deck at a time but keeps ONE turn in
  flight across a deck switch — that is the survival contract (`#1787`, the
  2026-07-19 migration note's K2), not an accident. So every write a turn makes
  after `await chatComplete(...)` resolves lands in a layout that may be
  rendering a different deck than the one that sent it. The send closure's
  `sendDeckId` is the only thing that still knows which.
- **The sorting rule, which is what actually keeps being got wrong:** ask what
  each piece of state DESCRIBES, then guard it accordingly. There are three
  answers and they need three different treatments:
  - **Deck state** (the transcript, the streaming buffer, a notice) — tag it with
    its deck and FILTER AT THE RENDER (`live`, `shownNotice`). Not cleared on the
    switch: coming back mid-turn should show the reply still arriving, and coming
    back after a failure should still say why (#1787, #1813).
  - **Panel state** (`busy`, `streaming`'s teardown) — clear it UNCONDITIONALLY
    when the turn ends, whichever deck is on screen. Gated on the deck, a switch
    mid-turn stranded `busy` at `true` forever and that deck could never be sent
    from again (#1787).
  - **A shell action** (`onConnect()` popping the Workspace sheet) — fire it only
    if the panel is still mounted AND still on the originating deck. It is not
    state that can wait; it happens NOW, to whatever is on screen (#1813).
- **The trapdoor under that third rule, and it cost a blocker at review.** Guarding
  the shell action is only safe if the deck state it defers to genuinely SURVIVES.
  Component state does not survive an unmount, and the Studio's assistant slot is
  mutually exclusive — flipping to the Coach unmounts the chat panel. So "notice in
  state + guarded `onConnect`" meant a turn that failed while the panel was shut said
  **nothing, anywhere**, on the very deck that asked; the `ok` branch was fine only
  because `commit` calls `saveChat` unconditionally, which made a FAILED turn the one
  that could vanish. Fix: park the notice in a module-scope per-deck map
  (`pendingNotices`) — still ephemeral in the sense that matters (gone on reload, never
  an assistant turn, so it can't re-enter the model's history) but it outlives the panel.
- **And do not "fix" it by dropping the mounted check.** `deckIdRef` is assigned during
  render, so it FREEZES at unmount: a turn sent from deck-1 with the panel since closed
  still reads `deckIdRef.current === 'deck-1'`, passes the deck test, and pops the sheet
  over whatever deck the author moved to — the original bug wearing a hat.
- **Why it keeps recurring:** the guard lives inside `commit`, so the `ok` branch
  reads as guarded and the `offline`/`blocked`/`error` branches beside it read as
  finished code. Adding a fourth outcome, or any new `setX` after the `await`, is
  the same trap again — there is no gate for it.
- **Pinned by:** `docs/src/components/studio/studio.chat-stream-commit.test.tsx`,
  which holds a turn open across a deck switch with a stubbed `requestAnimationFrame`,
  so "the turn ended on the other deck" is a state entered on purpose rather than
  waited for.
- **Triggered by:** #1787, #1813.

## A 4K deck renders oversized and cropped in docs-site preview and export

- **Filed under Feybon internals, on purpose.** The full entry is
  [Docs-site preview/export rendered 4K decks oversized +
  cropped](feybon-internals.md#docs-site-previewexport-rendered-4k-decks-oversized--cropped).
- **Why it is not here:** it is one finding with one cause shared with the VS Code 4K
  entry — `GEOM` globals plus a fixed-box FIT scale — and the trap catalog cites the
  two as a pair. Splitting them across the surface files where each was *observed*
  costs more than the mis-filing does
  (`engineering/decisions/2026-08-17-gotchas-topic-refile.md`). This stub exists so the
  Studio/Playground section of the symptom index still names it, which was the one
  thing that decision gave up.

## A Radix Sheet's first control is dead to the first tap on iOS

- **Symptom** — a panel in a `Sheet` / `Dialog` opens and its **first** control does
  nothing when you tap it. Tap any other control, come back, and it works. Only on a
  real iOS device; headless Chromium and the desktop browser are fine.
- **Cause** — Radix focuses the first focusable descendant on open (`onOpenAutoFocus`).
  iOS Safari opens a `<select>`'s picker on the tap that **gives** it focus, so a
  select that arrives already focused swallows that tap: the tap changes nothing, and
  nothing opens. The same shape bites any control whose iOS behavior is keyed to a
  focus *transition*. This is invisible to every gate — the element is focusable,
  visible, hit-testable and enabled; only the ORDER is wrong.
- **Mitigation** — prevent the auto-focus and park focus on the panel itself, which
  keeps keyboard entry working without arming a control:
  ```tsx
  <SheetContent
    tabIndex={-1}
    onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement)?.focus(); }}
  >
  ```
  Confirm without a device: open the panel and read `document.activeElement.tagName`.
  A `SELECT` / `INPUT` there is the bug, whatever the surface looks like. Pinned in
  `docs/e2e/playground-deck-settings.spec.ts` and `DeckSetupSheet.test.tsx`.
- **Triggered by** — any `Sheet`/`Dialog`/`Popover` whose first focusable child is a
  form control. `DeckSetupSheet` hit it when `mode` led the field profile.
- **Removable when** — never, while Radix auto-focuses and iOS keys the picker to a
  focus change. Treat "does the panel arm a control on open?" as part of adding one.

## A panel's controls fall outside it when the reader scales text up

- **Symptom** — a settings panel looks right on a phone at the default text size, and
  at a larger one its controls sit past the panel's edge, half-clipped, with a
  horizontal scrollbar under them. Narrow phones show it at the default size too.
- **Cause** — a flex row whose two halves both refuse to give: a `min-width` floor on
  the label column against a control at `flex: 0 0 auto` (**shrink 0**) with a `rem`
  `max-width`. Their sum is the row's incompressible minimum, and it is in `rem` —
  while the panel is capped in `px`/`vw`. Scaling text moves the minimum and not the
  cap, so a width that was comfortable stops fitting and the overflow goes OUTSIDE the
  panel rather than being absorbed. Measured on `.deck-config` before the fix: 5
  clipped rows at a 320px viewport, and 4 at 390px with an 18px root.
- **Mitigation** — let the control shrink (`flex: 0 1 auto; min-width: 0`), drop the
  label column's floor to `min-width: 0`, and stack the row once the panel is too
  narrow to seat both. Size that decision with a **container query**, not a media
  query: the sheet hosting this panel is a fixed 360px on any screen wider than about
  409px, so the viewport says "desktop" for a panel that is phone-narrow either way.
  Put the container-query threshold in `rem` — text scaling is the axis that breaks
  the layout, so the breakpoint has to move with the text.
- **Triggered by** — a browser's default-font-size setting, or iOS text scaling. NOT
  by `--blink-settings=minimumFontSize` (the `minfont` Playwright project): that knob
  raises computed sizes and leaves `rem` alone, so the row's minimum never moves and
  the project cannot see this class. Sweep the ROOT font size instead.
- **Removable when** — never; it is a property of mixing `rem` minimums with a capped
  container. Any new row in a panel inherits it.

## A long-lived tab 404s on the next asset it fetches after a deploy

- **Symptom** — a Playground tab that has been open for a while suddenly fails on
  something it did not need until now. The reported instance: switching palette raises
  `theme crepuscolo (404)` and the palette never applies, no matter how many times you
  switch away and back. A reload fixes it. A freshly-opened tab never shows it, which
  is why it reads as random.
- **Cause** — a deploy landed while the tab was open. `sync-playground-assets.mjs`
  deletes the **whole** `public/playground/v/` tree before staging, so a deploy
  publishes exactly one content-hash directory and every predecessor stops existing at
  the origin. The page baked its hash in at build time (`asset-version.mjs`), so it is
  still asking the old directory for things. What breaks is any request that **reaches
  the network** under the old hash. Anything already loaded and parsed is in memory and
  unaffected, and anything still in the service worker's cache is served from there with
  no network call (versioned assets are cache-first) — so the casualty is a **lazily**
  fetched asset the tab had not needed yet. Palette CSS is fetched per palette on first
  use (`docs/src/lib/theme-fetch.ts`), so switching to a palette this tab has never
  selected is the common one: a palette error for a problem that has nothing to do with
  palettes. Measured across a simulated deploy: all six probed assets under the previous
  hash return 404.
- **Why it never recovers** — `theme-fetch.ts` caches a 404 **negatively**, on purpose:
  many palettes ship no `-dark` companion and `ensure(dark)` fetches it with a
  swallowing `.catch`, so retrying that 404 on every render would be waste. The side
  effect here is that one 404 pins the palette as broken for the life of the page.
- **Mitigation** — the Studio's deck preview recovers by itself (2026-12-05): when a chart
  kernel, the callout layer or the engine fails to load, outside a live session, a lesson, a
  tour or a practice deck, it asks the origin for the live page and, if that page
  no longer names this tab's engine directory or island bundle, swaps onto it with the deck
  and slide kept (`recoverStaleDeploy` in `src/lib/chunk-load.ts`, the hook in
  `src/lib/stale-deploy-recovery.js`). The owner's report: an iPhone on a deck of heatmaps,
  "This preview couldn't render — Feybon couldn't load part of the app." Everywhere else,
  reload the tab: a palette switch, a Studio panel or an export still shows its card, since a
  reload there can drop input held in the page. Whether a deploy should retain the previous N
  hash directories, or the fetcher should recognize a stale base and re-resolve it, is costed
  but **not decided** in `engineering/decisions/2026-09-15-playground-asset-retention.md`.
- **The service worker is a second, rarer route to the same 404.** It is not needed to
  produce this — a tab with nothing cached fails identically — but its version eviction
  can turn a warm-cache asset that WOULD have survived into a miss: the "current" hash is
  whichever `put()` saw most recently, so a second tab on the new deploy caching the same
  asset drops the straddling tab's copy. That copy cannot come back; the origin deleted
  the directory. The comment there used to claim the opposite ("its evicted hash is a
  miss → re-fetched") and is corrected in place.
- **Triggered by** — any deploy, for every page open at that moment. The window re-opens
  on every deploy, so frequency scales with release cadence, not with anything in the code.
- **Removable when** — a retention or recovery option above is chosen and shipped.

## The Studio stays on its loading shell after you open it, and a reload fixes it

- **Symptom** — you open the Studio and the pre-paint shell (skeleton chrome, a blurred slide,
  gray pills) never goes away. A new tab, or a reload, shows the app within a second. Reported
  on an iPhone in Safari Private Browsing on 2026-10-08, minutes after a deploy.
- **Cause** — GitHub Pages serves every page with `Cache-Control: max-age=600`, and each
  deploy publishes a complete snapshot, so the previous build's `/_astro/<name>.<hash>.js`
  files 404 the moment it lands. For up to ten minutes the browser (or the CDN) can hand out
  the old page, which names an island chunk that is gone. Astro's loader catches the failed
  `import()` and only logs `[astro-island] Error hydrating … Importing a module script
  failed.`, so the island never mounts, and the shell's own 8s backstop lives in the bundle
  that never arrived. `src/lib/chunk-load.ts` cannot help: it ships in that bundle too.
  Reproduced in WebKit 2215 by serving `/studio/` with its island chunk renamed to a missing
  one: the shell is still up after 18s.
- **Fix** — `src/lib/stale-deploy-recovery.js`, inlined at the top of `<head>` on the Studio
  and the Playground by `<StaleDeployRecovery>`. When a same-origin `/_astro/*.js` load fails
  before the island hydrates, it fetches the page under `?__fresh=<n>` (past every cache). If
  that page no longer names the missing chunk, it refreshes the browser's copy and swaps to it
  once (at most once a minute per tab for a given page and chunk; never without sessionStorage).
  It reacts only to links and scripts in the page's own HTML, not to preloads Vite adds at run
  time. If the fresh page still names it, a swap would change nothing (see the next bullet). Measured on the same WebKit repro: the app is
  up in about 2.7s, against never.
- **The reverse gap, new page and missing script (#4651)** — for some seconds after a publish the
  host can serve the NEW page while one of its scripts is still a 404. Measured on feybon.studio,
  2026-12-28: 404s from 10 to 21 s after a publish, and one first visit in 127 never started, since
  Astro's one second try also came too early. On the Studio (`waitForStart`) the same script then
  asks for every startup file the page names, every 3 s for up to a minute, and replaces the page
  once when all are there. `<html data-start-wait>` reads `waiting`, then `stopped` if it gave up.
  If the connection drops at that moment, the service worker answers the page load with the stored
  page (`public/sw.js`); it never answers the check before it.
  Not covered: a request that hangs with no answer, and the Playground.
- **Not fixed** — the window itself. Keeping the previous deploy's `/_astro/` files would
  close it for every page and every lazy chunk; that is the retention option in
  `engineering/decisions/2026-09-15-playground-asset-retention.md`, a deploy-workflow change
  for the owner.
- **Testing it** — `serviceWorkers: 'block'` is not required (the service worker serves
  `/_astro/` cache-first, so a warm cache can even hide the bug); a proxy that rewrites the
  island chunk name in `/studio/` and passes `?__fresh=` through reproduces it in any engine.

## A chart's hover card flashes up and vanishes as you sweep onto a mark

- **Symptom** — sweep the pointer onto a chart mark in the Playground, the Studio
  preview or Present and the detail card appears for a frame, then goes. Arrive on the
  mark and STOP and it stays open indefinitely — which is what makes this read as an
  intermittent glitch: the deliberate way you test it is the way that works. It is
  worst on small marks (a heatmap's 69px cells failed 7 sweeps in 9) but it is not a
  small-mark bug; a funnel's full-width bands fail too.
- **Cause** — the card is a Radix `Popover`, and `ChartDetailLayer` sets
  `pointer-events:none` on the `PopoverContent`. Radix renders that content inside its
  OWN positioning div, `[data-radix-popper-content-wrapper]`, and the wrapper keeps
  `pointer-events:auto`. The card opens 12.13px below the cursor (`sideOffset={12}`),
  so a stationary pointer is never inside it. Under a sweep the reveal fires
  mid-gesture, the wrapper is placed at that earlier cursor point, and the continuing
  motion carries the pointer into the wrapper a few pixels later. The preview iframe
  gets `pointerleave`, and `chart-interact.js` reads that as a deliberate dismiss.
- **Fix** — `docs/src/styles/chart-interact.css` takes the pointer off the wrapper,
  scoped with `:has(> .fey-chart-detail-pop)` so only our card is affected, and with
  `@media (pointer: fine)` so it applies only where there is a hover to protect. The
  second half matters: on a coarse pointer the card would otherwise become
  tap-through, and a tap meant to dismiss it could reach Present's capture layer and
  advance a slide.
- **The general shape** — `pointer-events:none` on a floating element is not enough
  when a library wraps it. Check the wrapper the library renders, not only the node you
  styled. The same applies to any Radix surface positioned over an iframe.
- **How it stayed hidden** — nothing drove the reveal in a browser. jsdom has no
  hit-testing and no stacking, so `chart-detail-layer.test.tsx` cannot see it, and the
  per-chart transform tests compare strings. `docs/e2e/chart-detail-reveal.spec.ts` is
  the arm that can, and it sweeps for the reason above. Reverting the rule at source
  turns all three of its tests red (three runs of three, arm 1 reporting seven
  `NO CARD` of nine); an independent run that instead injected an `!important`
  counter-rule at runtime saw the third survive. Treat arms 1 and 3 as the rule's
  dependable mutation proof.

## A CSS comment in ComposeView's stylesheet breaks the whole file, with errors 130 lines away

- **Symptom** — edit `ComposeView.tsx`'s `<style>{`…`}</style>` block, and `tsc`
  reports `JSX element 'style' has no corresponding closing tag` plus a cascade of
  `'}' expected` and `Unexpected token` errors in *unrelated* markup far below. The
  CSS you added looks fine, and the reported line is nowhere near it.
- **Cause** — the stylesheet is a **template literal**, and a backtick inside it ends
  the literal. Prose comments in this repo quote identifiers in backticks by habit
  (HARD RULE #30's house voice), so a CSS comment written the way every other comment
  in the file is written — ``/* the `pre` rule */`` — terminates the string and the
  rest of the file is parsed as expressions.
- **Fix** — no backticks anywhere inside a `<style>{`…`}</style>` block. Name the
  selector in plain text: `/* the pre rule */`. The existing comments in that block
  already do this; it reads as a stylistic accident and is a hard constraint.
- **The general shape** — the first error's LINE NUMBER is where the parser finally
  choked, not where the string ended. When a template-literal file reports a torrent of
  syntax errors, `grep -c '`'` the section: an odd count is the answer, and `${` in CSS
  content (`content: "${"`) is the same trap wearing a different hat.

## A notification's button can't be clicked while a Studio sheet is open

- **Symptom** — a notice raised with an action (`notifyAction`, `notifySticky` in
  `docs/src/lib/notify.ts`) shows its button, but clicking it does nothing, and a
  Playwright `click()` on it times out. The button renders, has its role and name, and is
  on top.
- **Cause** — the sheets (`PanelSheet`, and any Radix `Dialog`) are MODAL: while one is
  open, Radix sets `pointer-events: none` on everything outside the dialog, and the
  notification region sits outside it. A notice raised from inside an open sheet is
  therefore unclickable until the sheet closes.
- **Fix** — close the sheet before raising a notice the user must act on, or raise it where
  no sheet is open. Closing the sheet is not free: it hands the user back a live editor, and
  the workspace restore learned that the hard way (a tab left un-reloaded over the store the
  restore had just rewritten wrote its stale deck back on the next keystroke). The restore now
  reloads at once and raises its sticky notice after the reload, on the restored Studio
  (`workspace-backup-meta.ts` `stashRestoreReport`). Found and measured in Chromium on
  2026-09-25 by `docs/e2e/workspace-restore-gate.spec.ts`.

## A Studio test can't find the panel it just opened, or clicks a row that does nothing

- **Symptom** — a jsdom test clicks Share, Workspace settings, Chat, Library, Reader views or
  Slide settings, then `getByText` on the panel's content fails. Or `within(dialog)` finds
  the Share rows, the click lands, and no exporter is ever called.
- **Cause** — those six panels load on first open (`docs/src/components/studio/lazy-panel.tsx`,
  `engineering/decisions/2026-09-26-studio-panel-lazy-loading.md`). Until the code arrives, the
  Studio shows a look-alike shell. Its controls are `inert`, and a sheet's shell is a
  **different dialog element** from the loaded sheet, held for the 500 ms slide-in. So a handle
  taken on the shell's dialog goes stale when the real sheet replaces it.
- **Fix** — in a jsdom file that renders the Studio, `beforeAll(loadStudioPanels)`
  (`docs/src/test/panels.ts`): it loads the six panels up front, as a warmed Studio would, so a
  test never sees a shell. Without it the test races the load, and it passes locally and fails on
  a slower CI runner: two Share tests did exactly that. To test the shell itself, skip the helper
  and `await waitForPanels()` after the click, which waits until no `[data-panel-shell]` is left. In Playwright,
  wait for the panel's own content, or for `[data-panel-shell]` to detach; a service worker
  fetches the chunk out of `page.route()`'s sight, so a test that holds chunks must block
  service workers (`serviceWorkers: 'block'`).

## A closed Studio panel stays on screen, or a test still finds its content

- **Symptom** — an element given the `hidden` attribute is still drawn in the Studio. Or a
  closed deck-settings panel, Add slide or slide overview is still found by a jsdom query, or
  its old live region still reads in `queryAllByRole('status')`.
- **Cause** — two things. First, the Studio's stylesheet has no `[hidden]` rule strong enough to
  beat a `flex` or `block` class, so the attribute alone hides nothing there (measured on the
  settings dock: the closed panel stayed drawn where it last was). Second, those three surfaces
  are KEPT MOUNTED after their first open, because WebKit never frees a preview
  document whose frame is destroyed (`docs/src/components/ui/keep-mounted.tsx`,
  `engineering/decisions/2026-09-26-render-drift-and-unclosed-comments.md` §5). Closed, they are
  hidden, not gone. jsdom does not apply Tailwind, so a `hidden` class alone hides nothing to a
  jsdom test.
- **Fix** — hide with the class (`hidden`, or `data-[hidden]:hidden`) AND set the attribute: the
  class for the browser, the attribute for whatever reads the DOM rather than the CSS
  (testing-library treats `[hidden]` as inaccessible). A closed kept surface also drops its
  `role="dialog"`, so `getByRole('dialog')` means "open". In Playwright, filter with
  `{ visible: true }` rather than counting elements.

## Present playback keeps the main thread busy even though almost nothing changes on screen

- **Symptom** — with a deck playing in Present, a trace shows a style, layout and paint cycle on nearly every frame, and the cost grows on a big display. Mutation counts say little changed: about 30 DOM writes a second.
- **Cause** — a CSS transition on a layout property keeps every frame dirty for its whole length. The rail's played range transitioned `width` and the playhead transitioned `left`, each for 150 ms, and the reader updates them several times a second, so the transitions overlapped and the page never went quiet. Each frame pays the fixed cost of the pipeline (style, layout, pre-paint, layerize, commit) over the whole tree, whatever changed.
- **Mitigation** — animate `transform` and `opacity` only. `PresentRail.tsx` slides a full-width fill left by `100 - p` percent inside a clip that rounds its start (a percentage in `translateX` is of the element's own width, which is the segment's). The prefetch fill still transitions `width`, but only while narration is fetched ahead. Caption words change color with no transition. The playhead stays on `left` with no transition, because a transform lands on a fractional pixel and blurs a 2 px mark; one layout per clock tick is cheap.
- **Triggered by** — any surface that animates `width`, `height`, `left`, `top` or `margin` while a clock drives it.
- **Removable when** — never. Measure with `Performance.getMetrics` (`TaskDuration`, `LayoutCount`) over a 3 s window with the CPU slowed 4x; record video and trace off, because Playwright's screen recording copies every frame and made 4K look nine times slower than it is.
- **Commits** — the PR that added `present-rail-compositor.fixed.md`.

## The Mastro chat hangs while a reply streams, and gets worse the longer the thread is

- **Symptom** — typing, scrolling and slide changes stall while Mastro writes. A fresh thread is fine; the fifth turn of the same thread is not. On the built Studio at 4x CPU throttle, turn 1 produced 6 long tasks and turn 5 produced hundreds, nearly one per frame.
- **Cause** — the streamed text was panel state, set on every painted frame, so each frame re-rendered the whole panel. The render body ran `DOMPurify.sanitize` over the HTML of every message in the transcript, settled or not, so a frame cost work proportional to the thread. The same pass ran on every keystroke in the composer. Pinning the transcript to the bottom on every frame also yanked a reader who had scrolled up.
- **Mitigation** — the in-flight reply lives in `createLiveStore` (`MastroChat.tsx`) and only `LiveReply` subscribes to it, so a frame re-renders that one bubble. `AssistantBody` and `ProseHtml` are `React.memo`, and `ProseHtml` sanitizes once per distinct html string. `createPaintScheduler` paints at most once a frame and waits three times the measured cost of the last frame (capped at 300 ms), so a slow machine keeps most of the main thread for input. `studio.chat-stream-cost.test.tsx` counts sanitizer passes, which is the work that scaled, rather than timing anything.
- **Triggered by** — any chat turn on a deck with an existing thread; any keystroke in the composer.
- **Removable when** — never. A new surface that streams text into a React tree must keep the text out of the parent's state.
- **Commits** — the PR that added `studio.chat-stream-cost.test.tsx`; decision note `engineering/decisions/2026-10-19-studio-main-thread-jank.md`.

## Typing in the Mastro chat box gets slower the longer the thread is

- **Symptom** — each keystroke in the chat box lags more as the conversation grows, most of all when replies carry change cards (owner, 2026-12-18). On the built Studio at 4x CPU throttle, script time per keystroke went from 12.5 ms on an empty chat to 48 ms at 40 turns with a card each. Heap, listeners and DOM nodes stay flat past the store's 60-message cap (`CHAT_CAP`), so nothing leaks: the cost is work redone on every keystroke.
- **Cause** — the box's text is `MastroChat` state, so each keystroke re-renders the panel, and the panel re-rendered every past turn with it. `AssistantBody` was already memoized, but each change card ran `reconcile`, `applyTarget` and `undoTarget` against the deck and redrew its buttons, tooltips and icons. Separately, the `/` menu reset its highlighted row in an effect on the text, which rendered the whole panel a second time on every keystroke.
- **Mitigation** — each turn is `TranscriptTurn`, a `React.memo` whose props are values and stable handlers (`TurnActions`, forwarded through a ref so a press reads the thread as it is now). A turn with no card gets `source=''`, so a deck edit skips it too. `useSlashMenu` stores its highlighted row and its "no such action" note with the edit they belong to (a count of text changes, so an edit away and back still resets them) and reads them as reset once another edit lands, so the reset costs no render (`SlashMenu.test.tsx`). `studio.chat-typing-cost.test.tsx` counts, not times: zero card renders, zero `reconcile` calls and one panel commit per keystroke, at 1 and 40 card turns. The nightly perf job also times it on the built Studio (`chat-typing-perf.spec.ts`, `@perf`): script per key after 30 three-row card turns over an empty chat's, each the median of three warm passes, ceiling 3x (healthy 1.1 to 1.3x, the defect 9.6x).
- **Triggered by** — any keystroke in the chat box on a thread with change cards.
- **Removable when** — never. A prop added to `TranscriptTurn` must be a value or a stable function, or the memo breaks and every keystroke redraws the thread again.
- **Commits** — the PR that added `studio.chat-typing-cost.test.tsx`.

## `:hover` never fires on anything inside the Studio's live preview

- **Symptom** — a collage photo does not pop under the mouse in the Studio, though it does in the Playground. Any other hover effect that lives in the slide's CSS is dead in the same way.
- **Cause** — the preview box is `pointer-events-none` (`StudioShell.tsx`, `previewBoxRef`) so a swipe over the slide reaches the swipe container instead of being swallowed by the engine's iframe. A box that takes no pointer events never matches `:hover` for anything inside it.
- **Mitigation** — the holder hit-tests the pointer itself on `pointermove` (`previewHolderRef`) and marks what is under it with `data-host-hover`; the slide's CSS reads the marker beside `:hover`. Code-block copy buttons were first (`hoverCodeCopyAt`, `code.styles.css`); collage tiles follow (`hoverCollageAt`, `collage.styles.css`). Each bridge clears only its own markers and writes an attribute only on a change, because a write to the frame's DOM that changes nothing still wakes its mutation observers. A pointer that stops moving is hit-tested again whenever what is under it can change without a pointer move: on a slide change, on each render the preview commits, and when a collage in the frame packs. A live collage packs only once its photos are measured (`stampLive` sets `data-collage` from `measuring` to `packed` or `fallback`), so a hit-test run while they loaded missed every tile; `watchCollagePacks` observes that attribute and asks for one more (`collage-lightbox.spec.ts`, "a photo that packs under a still mouse").
- **Triggered by** — a mouse over the Studio's live preview. A touch tap goes through the click bridges (`tapCollageAt`, `tapCodeCopyAt`).
- **Removable when** — the preview box can take pointer events without swallowing swipes.
- **Commits** — the PR that added `hoverCollageAt`; `docs/e2e/collage-lightbox.spec.ts` drives it with a real mouse.

## The preview frame runs a frame loop for ten seconds after it loads, though the deck has no diagram

- **Symptom** — a Studio left alone still wakes up 60 times a second. A trace of an idle Studio shows a frame callback from `feybon-runtime.js` on every frame and a compositor commit with it, and nothing painted.
- **Cause** — the Mermaid pass's boot wait (`tick` in `mermaid.hydrate.js`) is a `requestAnimationFrame` loop with a cap of 600 frames. It ran in every document the runtime booted in, diagram or not, and the Studio rewrites its preview frame often.
- **Mitigation** — `boot()` returns before `tick()` when the document has no Mermaid fence and no host-written Mermaid tag. A fence that arrives later takes the path `runPass` → `requestMermaidLibrary` documents, which needs no loop. `mermaid-unavailable.test.js` counts the runtime's own frame callbacks in a prose deck and draws a fence added after boot.
- **Triggered by** — every srcdoc write of the live preview, the capture frames, the Playground.
- **Removable when** — never; a wait that can have nothing to wait for should not start.
- **Commits** — the PR that added the early return.

## An e2e Enter on the editor's completion menu adds a list item instead of accepting

- **Symptom** — a spec types `- te` on a collage slide, sees the photo menu with its option `aria-selected`, presses Enter, and the editor reads `- te` plus a new `- ` line. It passes locally and fails now and then in CI, on PRs that touch nothing near the editor (`library-images-complete.spec.ts`, four repeats in a week).
- **Cause** — CodeMirror's `acceptCompletion` returns false for `interactionDelay` (75 ms, its default, which the Studio keeps) after the menu first opens, and while a completion source is still pending (the menu then carries `cm-tooltip-autocomplete-disabled` but keeps its options and its `aria-selected`). The Enter falls through to the Markdown keymap, which continues the list. A spec whose assertions before the Enter all pass on their first poll presses inside that window. Pressing Enter the moment the menu appears reproduces it 3 times in 5.
- **Mitigation** — accept through a helper that waits for an enabled menu older than the delay: `acceptCompletion` in `docs/e2e/library-images-complete.spec.ts` records when the menu opened from a `MutationObserver` in the page and polls on it. 60 of 60 green after the change.
- **Triggered by** — any e2e spec that presses Enter or Tab on a CodeMirror completion menu.
- **Removable when** — never, while the Studio keeps CodeMirror's interaction delay (it is what stops a menu that pops up under a fast typist's Enter from eating the newline).
- **Commits** — the PR that added `acceptCompletion` (followups.d/2649-p3).

## A kernel change does nothing in the built Studio, and every pill is a code chip

- **Symptom** — after a change under `lib/plugins/` or `lib/authoring/`, the built Studio draws no pill, spark, avatar or icon in Compose, and the console says `[compose] the pill editor could not load its kernels` with `Cannot read properties of undefined (reading 'read')`. Unit tests pass, because they load the kernels from source.
- **Cause** — Compose loads its kernels from `esm/lint.js`, an entry of the playground engine build in `docs/public/playground/` (`docs/src/playground/lint-core-source.js`). `npm run build:e2e` and `astro build` copy that build; they do not rebuild it. A stale bundle holds the old kernel set, so a kind the code asks for (`kernels.avatar`) is undefined.
- **Mitigation** — rebuild in this order before the site: `npm run authoring-core:build` (vitest's copy) and `npm run playground:build` (the browser's copy), then `npm run build:e2e`. Both outputs are git-ignored, so nothing in a diff shows the stale one.
- **Triggered by** — any e2e or screenshot run after editing a kernel without the two builds; a fresh sandbox is fine because the SessionStart hook builds them.
- **Removable when** — `build:e2e` runs `playground:build` first.
- **Commits** — the PR that added the avatar and icon editors (`engineering/decisions/2026-10-21-compose-point-and-click.md` §2).

## An editor opened from a menu item closes within a frame of opening

- **Symptom** — a Compose menu item that opens a popover (the Insert menu's Pill, Avatar or Icon) writes its change, and the popover is on screen for about 23 ms, then gone. The deck is right and the author never sees the editor. A mouse test sees `[data-slot="popover-content"]` missing.
- **Cause** — a Radix dropdown stays mounted through its exit animation and moves focus while it closes (to the trigger, to the text). The inline-object editor treats focus landing outside it as the author leaving and closes (`onOpenChange` in `InlineObjectEditor.tsx`). Opening the editor in the same tick as the item's `onSelect` puts it in the middle of that focus traffic. A focus-and-event trace on the real Studio showed the sequence: item click at 142 ms, editor mounted at 173 ms, gone at 196 ms.
- **Mitigation** — `InsertControls.tsx` keeps the chosen item in a ref and runs it from the menu's `onCloseAutoFocus`, after the menu has let go of focus, with the text focused first. The menu has `animate-none!` on its closed state, so the wait is one frame and the object appears about 30 ms after the click. `compose-pill-editor.spec.ts` ("a pill inserted right after another") fails without it.
- **Triggered by** — any menu item that opens an editor, sheet or popover of its own.
- **Removable when** — the object editor stops closing on focus-outside, or the menu stops moving focus.
- **Commits** — the PR that added the Insert menu.

## A Settings swatch draws as a solid square instead of a bar, rule or line

- **Symptom** — a picker chip that should show a thin bar on one edge, a short rule or a pair of alignment strokes fills its whole 16px box with one color. Every row of the list looks the same. Seen on the Bar placement, Heading rule and Headline alignment pickers.
- **Cause** — the chip's `background` shorthand holds a `var()`, so the browser keeps it pending until computed time. If React then writes any background longhand, even an empty one (`backgroundSize: undefined` becomes `''`), the write resets that longhand to its initial value. With `background-size: auto` a `linear-gradient` covers the whole box. A probe in Chromium: the same shorthand computes `100% 3px, auto` alone and `auto, auto` after `style.backgroundSize = ''`.
- **Mitigation** — `SwatchChip` in `docs/src/components/studio/CatalogSelect.tsx` sets `backgroundSize` only when a catalog supplies one. Put a swatch's sizes inside its `background` shorthand, and never spread an optional longhand next to a `var()` shorthand.
- **Triggered by** — any inline style that pairs a `var()` background shorthand with a background longhand set to `undefined`, `null` or `''`.
- **Removable when** — never; it is how CSS treats a pending-substitution shorthand.
- **Commits** — the PR that gave the Settings pickers their library icons.

## On iOS, a tap beside an open select or menu leaves it open, and the next tap opens a second one

- **Symptom** — on a phone or iPad, a Settings picker (or any modal shadcn `Select` / `DropdownMenu`) stays open after a tap on blank space or a label. A tap on another trigger then opens a second list over the first, so several sit open at once. Desktop Chromium behaves.
- **Cause** — two, stacked. (1) A modal Radix list sets `pointer-events: none` on `<body>` while open. Chromium hands an outside tap to `<html>` and Radix closes the list; WebKit hit-tests nothing and delivers no pointer, touch or click event at all, so nothing can close it (measured in Playwright WebKit: zero events reached the document). (2) On the phone, the Settings sheet is a `PersistentSurface` whose box pinned `pointer-events: auto`, outside Radix's layer stack, so a tap on a second trigger reached it and opened that list, which then sat on top of the first.
- **Mitigation** — `docs/src/components/ui/tap-away.tsx`: the shadcn `Select` and modal `DropdownMenu` roots draw a see-through layer one step under the open list that closes it on `pointerdown` and drops the click that tap produces. The drop stands down on `pointercancel` or the next `pointerdown`, so a swipe that ends in no click never eats the following tap. Radix's own outside handler sees the same press and closes the list too, so `useOpenState` passes only a real change to the owner: one `false`, never two. `PersistentSurface` follows its backdrop's own lock (rename-vocabulary: keep, a modal's backdrop) (`covered`), so a list opened from inside it gets the taps. `tap-away.test.tsx` pins the wiring; WebKit is the only engine that shows the bug, so verify a change here in Playwright WebKit at phone width, with touch.
- **Triggered by** — a modal Radix layer on a WebKit touch device; a custom surface that sets `pointer-events: auto` on itself outside a Radix layer.
- **Removable when** — Radix gives an outside tap a target on WebKit itself, or the lists stop being modal.
- **Commits** — the PR that gave the Settings pickers their icons and one Auto head.

## A select list wider than its trigger runs off the right edge of a phone screen

- **Symptom** — at phone width, an open Settings picker whose longest row is wider than its trigger (`Auto — Layout's own` in a 176px trigger) runs to the screen's edge or past it, with no margin. Measured in Playwright WebKit at 393px: six deck pickers ended at 394–395px.
- **Cause** — the shadcn `Select` uses Radix's item-aligned position, which puts the chosen row over the trigger and clamps that placement against the TRIGGER's width, not the list's real width. A list wider than the trigger keeps its left edge and spills right.
- **Mitigation** — `useInScreen` in `docs/src/components/ui/select.tsx` slides the list's positioned wrapper left by the overflow, never past Radix's own 10px margin, and caps the width at the screen. It re-runs on every `style` write Radix makes, and it takes the node through a callback ref because Radix mounts the list a render after the Content element (a plain `useRef` read null and the clamp never ran). `docs/e2e/select-in-screen.spec.ts` pins it on Chromium and WebKit at phone width.
- **Triggered by** — a long option label at phone width; a new picker whose rows are wider than its trigger.
- **Removable when** — Radix's item-aligned position clamps against the list's measured width, or the Studio moves its selects to popper position.
- **Commits** — the PR that gave the Settings pickers their icons and one Auto head.

## A re-lint asked for with `forceLinting` never runs, and the warning waits for a keystroke

- **Symptom** — something outside the document changes what the lint pass would say (a new preview
  measurement, a host setting), the code calls `forceLinting(view)`, and the warning does not appear
  until the author types. The Studio's measured `spark-too-big` warning did exactly this when the
  author moved the caret onto a slide with an oversized spark: no edit, no warning.
- **Cause** — in @codemirror/lint 6.9 `forceLinting` only hurries a pass that is ALREADY scheduled.
  The lint plugin's `force()` returns at once unless `this.set` is true, and `set` turns false the
  moment a pass starts. An idle linter, the normal state between edits, ignores it.
- **Fix** — give the linter a `needsRefresh` that watches a `StateEffect` of your own, and dispatch
  that effect: `needsRefresh` schedules a fresh pass after the linter's `delay`. The Studio's form is
  `relint` / `wantsRelint` in `docs/src/components/studio/Editor.tsx`; the Playground's
  `admissionChanged` in `docs/src/playground/editor.js` is the same pattern.
  `docs/e2e/spark-fit-relint.spec.ts` fails on the old `forceLinting` call and passes on the effect.

## A Slide-panel or Coach fix sends the preview to the last slide

- **Symptom** — with the preview on slide 1 of 6, a one-click edit to that slide (a Slide-panel row, the Coach's
  **Set card ink dark**) lands, and the preview jumps to slide 6. Typing the same change by hand does not jump.
- **Cause** — `replaceSlide` (`docs/src/components/studio/deck-ops.ts`) rebuilt the whole deck from its slide list,
  which dropped the deck's final newline. So a 9-character edit on slide 1 also changed the deck's LAST byte. The focus
  hub's `update` finds the change by common prefix and suffix (`diffSpan` in `docs/src/lib/fuoco/outline.ts`), saw one
  span from slide 1 to the end of the deck, and `mapOffset` mapped a caret inside it to the span's end: slide 6.
  Measured 2026-10-28: the span was `{from: 76, toA: 1952, toB: 1960}` for a 9-character insert.
- **Fix** — `replaceSlide` now splices only that slide's trimmed range (`slideRanges` in `lint.ts`), so every other byte,
  the final newline included, stays as written. The span is then the 9 characters and the caret stays on slide 1. Any
  shell edit that rebuilds the whole deck (`rejoin`) can still move the caret this way; keep one-slide edits surgical.

## A controlled write to the Markdown editor loses its last change (the phone demo saves one character short)

- **Symptom** — something writes the deck through `setSource` faster than React settles (the phone demo types one
  `setSource(whole text)` per keystroke), and the deck ends one step behind the last write. The demo's "My First Deck"
  saved `- Sentiment \`5` with no closing backtick; `docs/e2e/demo-mobile.spec.ts`'s `@webkit-phone` arm failed on it
  every run, on `main` too, and the per-PR CI runs no WebKit.
- **Cause** — the editor copies `value` into CodeMirror in a deferred effect, and its update listener sent that sync
  transaction's text back out through `onChange`. React often runs the effect only when it starts the NEXT update, so
  write N's echo was queued after write N+1 and set the state back to N. Mid-run the next write hides it; the last one
  stays lost. WebKit shows it because the spec's per-frame `coordsAtPos` sampler slows frames enough for the effect to
  land late. Measured 2026-10-29: 46 or more echoes per run replaced a newer `source` with the text one write behind it.
- **Fix** — `docs/src/components/studio/Editor.tsx` keeps the text its value-sync pushed in (`syncedValueRef`) and does
  not report a sync transaction whose text is that same value. A sync that changed the text (a stripped leading BOM)
  still goes out. `editor-value-echo.test.tsx` fails on the old code; the `@webkit-phone` arm passes.

## On an iPad or iPhone, Edit → Undo, shake or the keyboard bar does nothing, though the Studio's Undo button works

- **Symptom** — a word typed in the deck editor just before the live preview redraws cannot be taken back with a system
  undo gesture on iOS. The Studio's own Undo arrow is enabled, and `document.queryCommandEnabled('undo')` reads `false`.
- **Cause** — Filo owns the history, but iOS sends a gesture's `historyUndo` beforeinput only while WebKit's OWN undo
  stack has a step, and iOS WebKit empties that stack on any frame navigation in the page: adding a frame, a new
  `srcdoc` frame, or a `srcdoc` rewrite (`document.write` and an in-place body change do not). The live preview does
  that when it mounts or remounts its frame and on its rarer full writes (`single-slide-render.ts`; typing takes the
  in-place patch path, and every wipe caught came with a mid-session remount, `followups.d/3040-p4`). The frame lab in `docs/scripts/ios-safari/undo-probe.js` measured it on
  real iOS Simulators; macOS Safari never empties its stack this way.
- **Fix** — the undo doorbell (`docs/src/components/studio/undo-doorbell.ts`, installed by `StudioShell` on iOS and
  iPadOS only) re-arms WebKit's stack with one invisible edit in a hidden `data-filo-owned` field, then puts focus and
  the caret back. Two traps it already avoids: never ring while WebKit holds a REDO step (the edit empties redo, and
  the redo gesture stops reaching Filo), and never ring on desktop WebKit, which undoes the bell's own step without a
  beforeinput, so a ⌘Z would go to the bell instead of Filo. A ring moves focus to the bell and straight back, which
  fires a real `blur` on the editor: an editor's leave-work (CodeMirror's format-on-blur, Compose's held note change and
  selection bar) must skip it with `blurToDoorbell(e)` (`studio-filo.ts`), and any NEW blur handler on a Filo-owned
  editable needs the same check. The bell also waits while a finger is down, a selection (not a caret) is up, a
  completion list is open or an IME is composing, and backs off after 3 rings that did not take. Two limits it does not fix: after a wipe, one gesture undo reaches Filo (the
  bell's step then sits on WebKit's redo list, and re-ringing would empty it; several edits with the caret moved between them still make one step on iOS,
  measured in `followups.d/3040-p5`), and a ring closes iOS's caret callout. `engineering/decisions/2026-11-04-ci-flake-audit.md` §3 has the runs.

## Closing a sheet leaves focus on the page body

- **Symptom** — Escape on the phone's ⋯ menu, or any sheet opened from a plain button, closes it and `document.activeElement` is `<body>`. A keyboard or screen-reader user starts over from the top of the page.
- **Cause** — a modal Radix `Dialog` returns focus on close only to its `DialogTrigger` (`context.triggerRef`). Most of our sheets open from a button that is not a `SheetTrigger`, so the ref is empty and focus goes nowhere.
- **Mitigation** — `SheetContent` (`docs/src/components/ui/sheet.tsx`) records the focused element in `onOpenAutoFocus` and refocuses it in `onCloseAutoFocus`, but only when focus is unclaimed (on `<body>` or inside the closing sheet), the `PersistentSurface` rule. Without that guard a click into the editor that dismissed the non-modal Playground Deck settings sheet sent the next keystrokes to the Deck settings button. A caller that calls `preventDefault()` in its own `onCloseAutoFocus` still decides. `e2e/studio-mount-on-open.spec.ts` (the drawer) and `e2e/playground-deck-settings.spec.ts` (the click into the editor) cover both halves.
- **Triggered by** — any new sheet opened from a plain button; any change to `SheetContent`'s focus handlers.
- **Removable when** — Radix returns focus to the previously focused element for trigger-less modal dialogs.
- **Commits** — the docs-perf PR of 2026-11-09 (`engineering/decisions/2026-11-09-studio-react-mount-profile.md` §5).

## The instant shell's slide box is a few px narrower than the app's when the box is bound by height

- **Symptom** — `e2e/studio-instant-shell.spec.ts` fails "slide box width" by 3-4px at a collapsed editor (1440x900) or a landscape pane (844x390), and passes everywhere the box is bound by width. The "preview footer" band passes, at exactly its 2px tolerance.
- **Cause** — the shell places the box from frozen band heights in `PREVIEW_CHROME` (`docs/src/components/studio/preview-rect.ts`). `footerWrite` was a measured 81.6 (navigator 51 + status 30.6); the navigator row slimmed to 49 and the constant stayed. A 2px-taller footer shortens the box's height by 2px, which a height-bound box turns into 3-4px of width. A width-bound box never shows it, and the band comparison sat on its tolerance edge.
- **Mitigation** — the navigator strip is ONE element at every stop, so `footerRead` and the write navigator are the same `NAVIGATOR_H`, and `footerWrite` is derived as `NAVIGATOR_H + STATUS_H`. Re-measure with the band heights, not the box: the box only disagrees in the height-bound cases.
- **Triggered by** — any change to the navigator row's padding, border or control height (`StudioShell.tsx`, the `border-t … py-2` strip row), or to the status strip.
- **Removable when** — the shell measures its bands instead of modeling them.
- **Commits** — the flaky-e2e Studio-shell PR of 2026-11-12 (followups 2959-p4, 2982-p3, 3045-p3).

## A caret key pressed while Compose repaints is undone

- **Symptom** — in Compose, an arrow key moves the caret and a moment later the caret is back where it was; nothing selected, nothing typed. Rare by hand, and a Compose e2e caret walk ends one step short now and then under load. Logged in-page: the browser caret went from offset 0 to 1, then the next `selectionchange` found it at 0 again while ProseMirror's state never moved.
- **Cause** — ProseMirror learns of a native caret move from `selectionchange`, a queued task. A transaction dispatched before that event is read is built on the OLD selection, and `updateState` writes that selection back to the DOM. Compose dispatches from a timer (the code-highlight poll, every 400ms for up to 12s after a deck opens), from a loader (the inline-object pass when the pill kernels arrive), from an animation's end (the undo/redo change flash clearing itself, about three seconds after the undo), and after an `await` (a Markdown paste resuming after its reference check), so any of them can land in the gap. The flash clear is the one a person meets: undo, click another slide, type inside three seconds, and the typing went back to the slide the caret came from, mid-paragraph (1 in 48 with real clicks at a person's pace in WebKit under load; the Studio E2E nightly's `filo-compose` budget test, 2026-11-16).
- **Mitigation** — `takePendingSelection` (`docs/src/lib/compose/pending-selection.ts`) calls `domObserver.flush()`, which reads a DOM selection ProseMirror has not taken in yet (and still honors a read it deferred on purpose, on Android, IE and Safari composition), before any transaction no key or click started. Call it before a new timer-, effect- or loader-driven `view.dispatch`. A sibling race lives inside prosemirror-view itself: on FIRST focus its `focus` handler writes ProseMirror's selection back to the DOM after 20 ms, and when a click caused the focus on a busy page, WebKit delivered the click's `selectionchange` after that timer (about 190 ms), so the first words typed after opening Compose landed at the top of the deck (3 in 96 first clicks on the 134 KB deck). `docs/src/lib/compose/pointer-focus-caret.ts` reads the click's caret on a 0 ms timer for a focus a mousedown caused; `pointer-focus-caret.test.ts` fails if a prosemirror-view upgrade changes the timer it races. prosemirror-view 1.42.9 fixes the race for WebKit only: its timer writes back only if the DOM caret has not moved since the focus. WebKit fires `focus` before the click moves the caret, so the check sees the move. Gecko fires `focus` with the caret already at the click, so the check sees no move and the old caret still comes back when Firefox's `selectionchange` is late (1/192 first clicks on 1.42.9 with the module unwired, against WebKit 0/192). So the module stays (`followups.d/3291-p2-drop-pointer-focus-workaround.md`). It covers a pointer's focus only, on purpose: reading the DOM caret on every focus would adopt the browser's default caret on a Tab-key focus instead of the selection ProseMirror restores. So a script that calls `focus()` on an unfocused editor and sets a Selection API caret in the same task still races the timer; the iOS Compose probe hit it on a slow simulator (run 44119244333). `docs/scripts/ios-safari/compose-probe.js` makes the stop that focuses the editor a real tap (its runner, `run.mjs` `composeProbePage`, delivers it over WebDriver actions with no pause) and places later carets from script, which is safe because a focused editor fires no focus event. The test-side races of the same family (ProseMirror's focus-handler and mouseup timers that write the selection back after a click) are handled in `docs/e2e/studio-fixture.ts` by #3150.
- **Triggered by** — a new `view.dispatch` from a timer, an effect, an animation's end, a load callback or the far side of an `await` in `ComposeView.tsx` or `lib/compose/*`; and a prosemirror-view upgrade that changes its `focus` handler's timer (`pointer-focus-caret.test.ts` goes red).
- **Removable when** — prosemirror-view reads a pending DOM selection before applying a programmatic transaction, and stops writing its selection over a click's caret on focus.
- **Commits** — the flaky-e2e Studio-shell PR of 2026-11-12; the Compose first-click PR of 2026-11-17 (the change flash, the paste, `resyncFrom`, and the pointer focus).

## The slide strip ignores its shortcuts right after a click

- **Symptom** — click a slide in the strip, arrow to the next one, press Mod+D: nothing is duplicated, though the same keys work a moment later. `strip-keyboard.spec.ts` failed every run on a quick machine and passed with a 400ms pause.
- **Cause** — the strip honors shortcuts only on focus that arrived by keyboard, and judged that as "more than 300ms after the last pointer press" (`strip-actions/gestures.ts`). Focus that an arrow key moved within 300ms of a click counted as a pointer arrival.
- **Mitigation** — a keydown since the last pointer press marks focus as keyboard-arrived outright (`keyedAt >= pressedAt`); the 300ms window now classifies only focus that arrives with no key in between.
- **Triggered by** — a change to how the strip classifies focus.
- **Removable when** — `:focus-visible` can be read at keydown without the key press itself flipping it.
- **Commits** — the flaky-e2e Studio-shell PR of 2026-11-12.

## A deck typed into the Source editor loses the newline after a fence's language

- **Symptom** — an e2e spec that seeds a deck with `page.keyboard.type` gets "```jsconst greeting…" in the saved source, and the Compose chip reads `jsconst`. Only under load (1 run in 25 at 4 workers); alone it passes every time.
- **Cause** — the Source editor offers a fenced-block language completion right after an opening ``` (`docs/src/components/studio/editor-complete.ts`). Typed key by key, "```js" opens it, and the Enter that should break the line ACCEPTS the suggestion whenever the popup is up in time. A person sees the popup; a test does not.
- **Mitigation** — seed a deck with `page.keyboard.insertText` (or the fixture's `setEditorContent`), one input event that still runs the editor's own handling and presses no key a completion can claim. Type key by key only when the keystrokes are the subject.
- **Triggered by** — a new spec that types Markdown with a fence, a list or a front-matter key into Source.
- **Removable when** — never; the completion is the product working.
- **Commits** — the flaky-e2e Studio-shell PR of 2026-11-12 (`compose-fenced-code.spec.ts`).

## A screen reader's description changes with how the button was reached

- **Symptom** — VoiceOver reads a control's name, then a description that differs by route: a keyboard Tab hears the tooltip hint, a swipe on an iPhone hears nothing, and some buttons say their own name twice ("Share… Share"). Found by the owner on a real iPhone (PR #3108).
- **Cause** — Radix points a tooltip trigger's `aria-describedby` at the tooltip only while it is OPEN, and `Tip` opens only on keyboard focus. A child's own `aria-describedby`, even `undefined`, overrides the trigger's through Radix's Slot, which is how every `BarIcon` lost its hint. A native `title=` becomes the description whenever it is not the name, so `title={finding.rule}` made every Coach row read a rule id.
- **Mitigation** — `Tip` (`docs/src/components/ui/tooltip.tsx`) describes its trigger from mount by `describedPart(hint, name)`: nothing when the hint repeats the name, the rest when it opens with the name and a separator. The copy lives in one hidden `#lx-tip-descriptions` container at the end of `<body>`, written by the trigger's ref, never as a sibling of the trigger: a hidden sibling still counts for `:last-child`, which `space-y-*` uses. The copy carries the hint in its `aria-label` and has no text, because a text copy was found by `getByText` and broke two unit tests with a duplicate match. A caller that needs another describer passes `alsoDescribedBy` to the `Tip`, not `aria-describedby` to the child. Use `Tip`, not `title=`, for a hint on a control. `e2e/studio-descriptions.spec.ts` reads Chromium's computed accessibility tree and fails on a description that repeats or opens with the name, a raw kebab-case id, or an unnamed dialog.
- **Command palettes too** — a cmdk row with no description gets VoiceOver's generic option hint after its name. Pass `CommandItem`'s `description` (`ui/command.tsx`, same hidden `aria-label` copy); a Studio command takes its line from `COMMAND_DESCRIPTIONS` (`studio-commands.ts`), typed per id. A row's visible second line goes in `description` with the line itself `aria-hidden`, or it runs into the name. A cmdk `<Command>` needs a `label`: its input is named by `aria-labelledby`, which outranks an `aria-label`.
- **Triggered by** — a new `title=` on a control, a hint that restates its button's label, an `aria-describedby` on a `Tip`'s child, or a new palette row.
- **Removable when** — Radix describes a closed tooltip trigger.
- **Commits** — the docs-perf PR of 2026-11-09 (#3108).

## A keyboard-opened hint eats the tap on the button under it

- **Symptom** — after Escape closes the chat sheet on a phone, the first tap on Workspace settings does nothing. Playwright reports `tooltip-content … intercepts pointer events` (`e2e/model-spine.spec.ts:87`, `mobile`, red on every run).
- **Cause** — Escape hands focus back to the sheet's launcher, and that focus counts as `:focus-visible`, so `Tip` opens the launcher's hint, as it should for a keyboard reader. The hint stays open until focus moves. The Chat hint renders above its button, over the header, and a Radix tooltip takes pointer events (its hoverable content, WCAG 1.4.13), so the tap landed on the hint.
- **Mitigation** — `Tip` (`docs/src/components/ui/tooltip.tsx`) marks a hint that keyboard focus opened `lx-tip-passthrough pointer-events-none`, and clears the mark when the pointer enters the trigger. The hint alone is not enough: Radix renders it inside its own `[data-radix-popper-content-wrapper]`, which keeps `pointer-events:auto` and still took the tap, so `docs/src/components/ui/tokens.css` frees the wrapper with `:has(> .lx-tip-passthrough)`, the chart card's fix (`chart-interact.css`). A hint the pointer is on keeps its hit area, including one the pointer was already resting on when focus arrived (the focus asks `:hover`, but only where `(hover: none)` is false, because a touch screen leaves `:hover` on the last thing tapped). Pinned by `tooltip.test.tsx` (the classes, the hover and touch cases, and the stylesheet rule as text) and the two `model-spine` tests on `mobile`.
- **Triggered by** — a hint that keyboard focus can open over another control.
- **Removable when** — never; a hint opened by focus is read, not hovered.
- **Commits** — the e2e P1/P2 flake PR of 2026-11-13.

## A launcher's fading hint takes its own sheet's first Escape

- **Symptom** — Escape does not close a sheet the first time; the second Escape does. On the iPad Simulator the Studio suite's sheet-focus probe timed out on the Version history sheet's second open ("timed out waiting for the sheet to close"); Playwright WebKit at 1032 px failed 4 runs in 6, and 9 in 16, with eight running at once.
- **Cause** — the first sheet's Escape hands focus back to the launcher, so its `Tip` opens (a keyboard focus). The press on the launcher closes the hint, but a closing Radix tooltip stays mounted through its fade-out, and while mounted it is still a dismissable layer. Radix gives Escape only to the topmost layer, and the portaled hint outranks the sheet the press opened, so Escape dismissed the fading hint and the sheet's state never changed. Under load the fade outlived the sheet's open; a keyboard user who presses Enter, then Escape, inside the fade meets the same thing.
- **Fix** — `Tip` (`docs/src/components/ui/tooltip.tsx`) marks the close a press asks for `data-[state=closed]:animate-none!`, so Presence unmounts the hint in the same commit; the next open fades as usual. A pointer press is marked on its `pointerdown` (capture phase), the event Radix closes an open hint on; marked only on the click, the fade had already started, turning it off mid-way meant `animationend` never came, and the hint stayed mounted and still took Escape (the checker on #4079). The click marks a keyboard press. Only a press on an OPEN hint is marked: a hint Escape or a blur already set fading finishes its fade, because switching the fade off mid-way strands it the same way (the checker's second round). The `!` is needed: `animate-out` comes later in the sheet at the same specificity, so a plain `animate-none` was on the element and the fade still ran (panel.tsx `NO_ENTER` is the open-side twin). Pinned by `tooltip.test.tsx` ("closes at once, with no fade, when its trigger is pressed" and "closes at once on a pointer press too", "lets a hint that is already fading finish").
- **Triggered by** — a dismissable layer that keeps itself mounted for an exit animation while its trigger opens another layer.
- **Removable when** — Radix stops counting a closing layer as the topmost one.
- **Commits** — the sheet-focus fix PR of 2026-12-12.

## A dialog's description is read after every control inside it

- **Symptom** — on an iPhone, VoiceOver reads each control in a sheet or dialog, its own description, and then the dialog's description again: "Run a command or jump somewhere in the Studio" after every command palette row (owner, PR #3108).
- **Cause** — observed on device, not traced to a line of WebKit: the dialog's `aria-describedby` (Radix wires one to every `DialogDescription`/`SheetDescription`) is repeated for the controls inside it. A row's own `aria-describedby` reaches VoiceOver as its "description" custom content (WebKit `AccessibilityObject::extendedDescription`); where the dialog's comes from was not found in source.
- **Mitigation** — a dialog is NAMED, not described. `SheetContent` and `DialogContent` (`docs/src/components/ui/{sheet,dialog}.tsx`) set `aria-describedby={undefined}` before the caller's props, so a visible description stays on screen and is reached by swiping but is not wired to the dialog; `PersistentSurface` sets none; `PanelHeader` has no `srDescription`, and the hidden description copies are gone (Studio drawer, slide gallery, the Playground's two sheets, and the site's metric sheet, which also said its visible text twice). A destructive confirm passes `alert` to `DialogContent` (`role="alertdialog"`, description kept): its text is the question and only its buttons follow. Delete everything and End or leave a live session use it; an independent review caught that the first cut unlinked both warnings. `e2e/studio-descriptions.spec.ts` fails on a described `dialog` (on main's build it flags Chat, Coach, Menu, Send feedback, Settings, Share, Version history and Workspace).
- **Triggered by** — passing `aria-describedby` to a sheet or dialog, or wiring a description some other way.
- **Removable when** — VoiceOver stops repeating a container's description, verified on a device.
- **Commits** — PR #3108.

## A Compose e2e spec types on the wrong line, misses a pill, or reads an element that is not drawn yet, only under load

- **Symptom** — a Compose spec passes alone and fails about one run in four to ten under the full suite: typed text lands on the line the caret left (`Line four` before `Line three`), a counted ArrowRight walk ends on text instead of a pill (`.ProseMirror-selectednode` count 0), or `getComputedStyle` gets `null` right after the deck opens. Seen on `compose-soft-break.spec.ts`, `compose-pill-editor.spec.ts` and `compose-spark-editor.spec.ts`, on `main` and PR branches alike; and on `filo-live.spec.ts`, where the host's click, End and Shift+Home before typing "Gone" lost the selection and the word went in at the end of the paragraph instead of replacing it (nightly run 43712760849: ProseMirror's 20 ms focus timer ran 52 ms after the click, behind Compose's repaint of the slide pill).
- **Cause** — the spec acted before the state it needed existed (F3 in `engineering/decisions/2026-11-06-flaky-tests.md`). ProseMirror learns where a click, a DOM `setBaseAndExtent` or a native arrow put the caret only from `selectionchange`, a queued task, so a key sent before it lands at the old caret. And for 20 ms after the editor GAINS focus, ProseMirror's `focus` handler may write its own selection back to the DOM: a native caret key pressed in that window, before its `selectionchange` is read, is undone (the first ArrowRight after a click and Home was lost in 6 of 24 runs without a wait, 0 of 24 with one; no person types that fast after a click). And for 200 ms after focus, `DOMObserver.flush` treats a caret at the document's start as the browser resetting the selection and restores the old one; since prosemirror-view 1.44.0 a recent click no longer exempts it, so Home on the first line was undone in every desktop run of `one-side-pane.spec.ts` (PR #3945). And the pills, sparks and preview are drawn on their own schedules after the deck opens.
- **Fix** — wait for the signal, then act: `caretSettled(page)` after any click or `setBaseAndExtent` that a key press follows, and `pressSettled` for native caret keys (`docs/e2e/studio-fixture.ts`; it compares the caret's NODES, because two lines of equal length at the same offset read alike to any description of them); `editorFocusSettled` after the click that focuses the editor and before native caret keys (it resolves once `Date.now()` is more than 200 ms past a start that follows the focus: that is false-by-construction for prosemirror-view 1.44.0's `DOMObserver.flush` check `lastFocus > Date.now() - 200`, which since 1.44.0 also reverts a Home that lands at the document's start after a click, PR #3945; its timer also runs after the 20 ms focus timer; ProseMirror exposes no signal for either, so re-check the helper on a prosemirror-view bump); check the caret after each press (`walkOntoFirstPill` in `compose-pill-editor.spec.ts`); poll until the element exists before reading it; and read a menu's state from its trigger's `aria-expanded` (`openStripMenu`), never from its visibility, which an exit animation or a lazy chunk misreports. A Radix menu that fades out stays mounted, and its press-outside watcher can close the next menu a press opens: give such a menu `data-[state=closed]:animate-none!` (the strip menu and the Insert menu do). Never a retry or a sleep (HARD RULE #32).
- **Triggered by** — any e2e spec that types or presses keys in Compose, or reads a drawn inline object.
- **Removable when** — never: it is how a test talks to an editor that hears the caret asynchronously.
- **Commits** — PR #3150, `claude/compose-e2e-flakes` (seven tests in four spec files; measured before and after in the PR).

## Typing `` `@ava `` in the Studio editor opens no menu, then a later keystroke does

- **Symptom** — the `@` kind menu, or `@check{y`'s answers, does not open for the first span typed after the Studio
  loads; typing one more character opens it. `e2e/plugin-inline-ui.spec.ts` :139 and :173 failed 11 of 12 runs.
- **Cause** — inside an inline span the completion comes from the lint core, which the editor imports lazily. Before
  it lands the source returns `null`, and CodeMirror asks a source again only on the next keystroke.
- **Mitigation** — `withLazyInlineCore` (`docs/src/components/studio/editor-complete.ts`) waits for the core when a
  span found nothing and the core is not in, then asks once more, so the menu opens the moment it lands.
- **Triggered by** — a new completion that reads a lazily loaded module.

## Explore at a narrow width shows the layout gallery instead of your draft

- **Symptom** — on the Playground, entering Explore (the eye button) soon after load shows a layout's gallery (the
  first is `actors`) instead of the draft; a moment later the same click shows the draft.
  `e2e/chart-detail-reveal.spec.ts:269` failed at 390px under load.
- **Cause** — the Edit boot warms the layout walk behind the editor with a plan fetch. Entering Explore before it
  landed started a walk of the gallery and ignored the draft, and the warm-up walk landing later rendered the gallery
  too: `startWalk` bumped `deckPickSeqRef` but never checked it after its `await`.
- **Mitigation** — `startWalk` (`docs/src/components/playground/PlaygroundApp.tsx`) drops a plan that a later pick
  superseded, and a walk started by entering Explore keeps an edited draft, as `setViewMode`'s save-back does once a
  walk exists. `PlaygroundApp.test.tsx` holds the plan fetch to pin it.

## Escape right after Present opens does nothing (a second or later open)

- **Symptom** — Present is on screen with its counter, Escape is pressed and Present stays open; a second Escape works.
  `e2e/lenses-landing.spec.ts:33` lost 2 of 20 closes with the unit suite running beside it.
- **Cause** — the overlay attached its `window` `keydown` listener in a passive `useEffect`, which runs after paint and
  which React may defer to a later task. On the first open the shell's loading-Escape handler covers that gap; on
  later opens Present is already mounted and nothing did.
- **Mitigation** — `PresentOverlay.tsx` attaches the listener in `useLayoutEffect`, inside the commit that shows the
  dialog. A surface whose keys must work the instant it appears binds them in a layout effect.

## A guest's IME composition in a live session drops the host's edit, or its own composed text, under load

- **Symptom** — `filo-live.spec.ts` "a guest composing with an IME in Compose keeps the host's edit that arrived
  meanwhile" fails at `bothHold`: either the host's ` HOSTMID` is gone from both decks and the guest's mid-composition
  text (`にほ`) went out instead, or `HOSTMID` stays and the guest's composed `にほん` is gone. 15 of 32 runs at 4 workers
  with 4 CPU burners; rare without load.
- **Cause** — Compose applied an outside source change (a co-editor's edit, through the session) in a passive effect,
  and decided there whether to hold it for an open composition. A passive effect runs after the commit that brought
  the new `source`, and under load the IME's composition events landed in between: the editor emitted its text with no
  hold in place, so the session rebased it over the co-editor's change and deleted it; or the late effect, finding the
  composition just ended, rebuilt the editor from the co-editor's text and dropped the composed one.
- **Fix** — the source sync is a layout effect (`ComposeView.tsx`): it runs inside the commit, before the browser can
  dispatch an input event to the editor. 0 of 32 under the same load.
- **Triggered by** — any effect that reconciles outside state into an editor that can also be changed by input events:
  a passive effect leaves a window in which input sees the old state.
- **Removable when** — never.

## Escape does nothing while Present is open, under load, and the next click times out on Present's toolbar

- **Symptom** — Present is open and settled, Escape is pressed and Present stays open for good; the next click in the
  Studio fails with "Present dialog subtree intercepts pointer events". `e2e/studio-warm-offline.spec.ts` (the
  "every on-demand Studio surface" sweep) failed 5 of 130 runs under load (2 to 4 workers, with the unit suite or
  another e2e run beside it). It reads like a
  closing dialog that still takes hits, but Present has no exit fade: it was never closed.
- **Cause** — Present's key effect subscribed its handler itself, so a change to any of its deps (`NAV`,
  `overviewOpen`, …) swapped the `window` listener. The shell's own `window` keydown listener comes first in the list
  and sets state; React renders that in the microtask after the listener returns, still inside the same dispatch. If
  that render changes a dep, the old listener is skipped as removed, and the new one was not on the list when dispatch
  reached the window. Chromium runs neither (measured; Firefox happened to run the old one in the same experiment),
  so the key is lost.
- **Mitigation** — `PresentOverlay.tsx` subscribes one listener per open (`[open]`), which calls `keyRef.current`; the
  deps-driven layout effect only re-points the ref. `e2e/present.spec.ts` "an Escape still reaches Present when a
  render re-wires its keys mid-delivery" stages the order: a listener ahead of Present's turns the Escape into a `g`
  in a microtask.
- **Triggered by** — any `window`/`document` key or pointer listener whose effect lists changing deps; the listener
  must be stable while the surface is up, and read changing state through a ref.
- **Removable when** — never; it is how event dispatch works.
- **Commits** — the flaky-e2e PR for followups 3159-p6 and 3159-p7.

## A dialog opened again right after it closed sits under its own dimming

- **Symptom** — the photo-format dialog (or any `DialogContent` / `SheetContent`) opens dimmed; a click on its button lands on the overlay and closes it. Seen adding photos one after another; an in-page `button.click()` in `e2e/library-images-render.spec.ts` had hidden it, a real Playwright click timed out with "dialog-overlay intercepts pointer events".
- **Cause** — Radix portals the overlay and the box separately, each kept mounted until its own exit animation ends. The overlay's fade (150 ms) ended before the box's zoom (200 ms) or slide (300 ms); a reopen in that gap reused the box and mounted a NEW overlay, appended to `<body>` after it at the same z-index.
- **Mitigation** — the overlays exit last: `data-[state=closed]:duration-300` in `ui/dialog.tsx`, `duration-[400ms]` in `ui/sheet.tsx`. Animations on one timeline end in order of their end times, so the order holds on any machine.
- **Triggered by** — changing a dialog or sheet's exit duration; a new overlay/content pair.
- **Removable when** — Radix renders a dialog's overlay and content in one portal.
- **Commits** — the flaky-e2e touch PR of 2026-11-12.

## A tap on a sheet's scrim does nothing in the sheet's first moment

- **Symptom** — on a phone, open the Library from the ⋯ menu for the first time and tap the deck band at once: the sheet stays open and its back control turns from "‹ Menu" to "‹ Deck". `e2e/back-gesture.spec.ts:172` went red 3 to 6 times in 100 under four workers, on `main` and on unrelated branches alike. On the iOS Simulator, a real finger left the Library open on 4 to 5 deck taps in 10 (`deckTapLeavesLibrary` in `docs/scripts/ios-safari/run.mjs`, part of the `ios-safari-studio-iphone` suite. With `main`'s old `sheet.tsx`, #3278's version of it, which opened the Menu and the Library by touch, left 4 of 10 open in runs 44008585425, 45068698694 and 45076945528; the version on `main`, which opens them by click and touches only the deck band, left 1 and 2 of 10 open in runs 45087368395 and 45087371727).
- **Cause** — Radix arms its outside-tap dismissal on a `setTimeout(0)` after a dialog mounts (`@radix-ui/react-dismissable-layer` 1.1.12). A lazy panel's real sheet replaces its loading sheet in place with the enter animation off (`PanelLoader`), so it looks open from its first frame while a tap on its scrim is not yet "outside". Under load the browser runs the tap ahead of the queued timer. The `onInteractOutside` side effect still ran (the focus moving out did that), which is why the label changed and the sheet did not close. A closing sheet still mounted beneath is NOT the cause: with a 3 s exit, the spec passed 3 of 3. Mobile Safari adds a second way to lose the tap: the finger goes down on the loading sheet's scrim and lifts on the real sheet's, and with the touched element gone it sends **no `click`** (on lost taps the simulator logged pointerdown, touchstart and pointerup, sometimes touchend, then no click). Radix's touch path dismisses on that click, so it never dismisses either. A fix that waits for the click (this entry's first version) fixed Playwright and not real iOS: 10 of 10, then 5 of 10 left open.
- **Mitigation** — `ui/sheet.tsx` reads the tap from the pointer, not from a click. A scrim's pointerdown is recorded outside any one sheet (`scrimPointers`), so the pointerup on the scrim that replaced it completes the tap; a finger that moved more than `TAP_SLOP` (10 px) or a pointercancel (a scroll) ends it. The tap goes through the caller's own `onPointerDownOutside` and `onInteractOutside` as an outside event, and the sheet closes through Radix's own Close only if neither prevented it, so a caller that keeps a sheet open on an outside tap needs no change. When Radix reports the tap first (a mouse, once it listens) it decides and the record is dropped; when it reports the same tap after (its touch path, on the click) and the scrim path closed the sheet, the report is prevented and not passed on, so the sheet never closes twice. A tap the caller kept is not claimed: Radix's later report of it reaches the caller a second time, and no later outside press is swallowed. `components/ui/panel-scrim.test.tsx` holds the gap, a finger with and without a click, a scrim swapped mid-tap, a moved and a canceled finger, the normal mouse tap (closes once), the kept-open caller and the press after a kept finger tap; jsdom has no `PointerEvent`, so the test builds its pointer events with the fields pinned.
- **Triggered by** — a new way to mount a sheet already in place; a Radix upgrade that changes when the dismissable layer starts listening.
- **Removable when** — Radix arms the outside-tap listener synchronously at mount.
- **Commits** — #3418 (branch `claude/sheet-scrim-first-frame`), ported from #3278's `39b54851d`.

## A button in an open sheet, dialog or menu ignores a tap on an iPhone

- **Symptom** — in the iOS Simulator, in every sheet, dialog, menu and select, a tap whose finger moved 3 px did nothing (0 of 13; 6 px, 0 of 17). Near the top edge, with the phone sideways, a still finger did nothing either: Safari reports a move of 0 px there (run 53131069867). `pointerdown`, `touchstart`, `touchmove`, `pointerup` and `touchend` arrived and no `click`. Nothing covered the button, and no Linux browser showed it.
- **Cause** — `react-remove-scroll`, which Radix puts under every modal sheet, dialog, menu and select, calls `preventDefault` on each `touchmove` that has nothing to scroll under it, inside the overlay as well as outside. Safari on iOS sends no click for such a touch. Rendering a panel inside the sheet does not help: the sheet's own buttons have their moves stopped too.
- **Mitigation** — `ui/tap-wobble.ts`: while the lock is on, a one-finger move within 8 px of where it began never reaches the lock. Past that the lock hears every move again. The 8 px are the screen's, so a pinched page divides them by its zoom: with 8 CSS px at twice the size, Chromium had begun to pan before the lock heard a move, and the page behind moved with a slow drag. `ui/tap-wobble.test.tsx` covers each kind of overlay, and that each file brings the rule; `e2e/tap-wobble.spec.ts` the chat sheet and the pinched page.
- **Triggered by** — a new overlay built on Radix without `ui/sheet.tsx`, `ui/dialog.tsx` or `ui/tap-away.tsx`, which import the rule.
- **Removable when** — `react-remove-scroll` leaves a move within a tap's reach alone.
- **Commits** — branch `fix/taps-in-a-locked-sheet`.

## The Playground's Explore tab shows a layout gallery, or reloads the preview, instead of the deck being edited

- **Symptom** — a phone reader edits, taps Explore, sees their slide, and a moment later the preview is rewritten: with the `actors` gallery, or with their own deck from the top after a blank. `e2e/playground-tab-switch.spec.ts` read a replaced document on WebKit (3 to 4 runs in 16).
- **Cause** — two races on the switch. (1) The walk warmed up behind the editor at boot fetches a layout plan; landing after the switch, it set Explore's source to the plan and called `freshRender`. (2) `reusableFrame` compared the draft with the text of the last render that had RESOLVED, one keystroke behind, read "another deck" and rewrote the frame.
- **Mitigation** — `PlaygroundApp.tsx`: the warm-up runs with `{ warm: true }` and never renders; a switch that beats it waits for it (`warmWalkRef`) and then lands as if it had arrived first. The superseded-plan check and the kept draft are the entry "Explore at a narrow width" above (#3152), and the two compose: `startWalk` takes `{ warm, keepEditedDraft }`. `reusableFrame` treats a frame whose last render was the draft in Edit as still holding the draft. The spec's "a walk that warms up behind the editor" holds the plan fetch past the switch to make race (1) certain.
- **Triggered by** — a new async step between boot and the first Explore; a new condition in `reusableFrame`.
- **Removable when** — never; they are ordering rules.
- **Commits** — the flaky-e2e touch PR of 2026-11-12.

## On a loaded machine, a quick Explore and back leaves the Playground preview covered for seconds

- **Symptom** — Explore, Edit, Explore a frame or two apart, wide layout: the preview stays covered (`.pg-preview-wrap`
  without `is-live`) well after Explore's slide has landed. Shown on desktop and webkit-tablet by the spec's "never
  holds Explore's reveal for Edit's realign" (red 4 of 17 without the fix). The gecko flake of "a quick Explore and
  back, 0 frames apart … (wide)" (1 in 20 on main at 22c3dc7) looks the same but is NOT shown to be this. It never
  reproduced afterwards: 342 gecko runs at 4 workers under heavy CPU load, on current main and on 22c3dc7's
  PlaygroundApp, all green, so its followup was closed. If it goes red again, read `data-hold` on the wrapper at the
  moment it fails: it names the hold the reveal was waiting on.
- **Cause** — the reveal waits for every hold to lift, and the realign hold is Edit's (the preview follows the
  editor's caret first). The Edit in between set it, and its settle loop starts two frames after that switch, so after
  the next one; in Explore the sync's realign usually cannot be paid (the editor pane is hidden), so the loop asked for
  all 60 of its frames before giving up: about a second idle, more on a loaded machine. It is rare on gecko: 1 of 60
  instrumented runs under load held on it (1031 ms), and 0 of 40 in a later round.
- **Mitigation** — `PlaygroundApp.tsx`: entering Explore clears `realignPendingRef`, and `realignSeqRef` ties each settle
  loop to the switch that started it, so an overtaken loop stops on its next frame. `playground-sync.ts` `enterExplore()`
  drops the sync's owed realign too, so no frame load in Explore pays it by scrolling the preview to the editor's slide
  mid-landing; `leaveExplore` owes it again on the way back. The reveal publishes what it waits for as `data-hold`
  on the wrapper; the spec's "never holds Explore's reveal for Edit's realign" asserts on it. Without the fix that case
  went red in 4 of 17 runs across desktop and webkit-tablet; with it, nothing can set the hold in Explore.
- **Triggered by** — a new hold on the reveal, or a new async step a switch starts and a later switch can overtake.
- **Removable when** — never; holds that belong to one view have to be dropped by the switch that leaves it.
- **Commits** — the flaky-e2e PR for followups 3159-p6 and 3159-p7.

## An e2e key pressed in a fresh Stage window is lost, 1 run in 12 under load

- **Symptom** — `docs/e2e/stage-window.spec.ts` opens the Stage, sees the deck painted, presses ArrowRight twice, and
  the console reads "2 / 7" instead of "3 / 7". It passes alone and fails about 1 run in 12 under four workers.
- **Cause** — the Stage document carries the deck's markup BEFORE the multi-megabyte runtime script and the handshake
  script after it. The deck paints as soon as the markup parses, but the key, wheel and touch handlers arrive with the
  second script. A key pressed in that gap reaches no handler. "The deck is visible" is not "the Stage is listening".
- **Fix** — wait for the Stage's script to finish, seen from the Stage itself. Its last act marks the root
  `data-stage-ready` (`lib/core/frame-agents.mjs`, the stage-fit agent), after the key handler and the link guard are
  installed, so that attribute is the signal. `openStage` in the spec waits for it. Until 2026-12-05 the signal was the
  Stage's counter reading `1 / <total>`; the counter went with the Stage's control bar (#3155 and this census reached
  the same gap).

## An e2e that dispatches one `dragover` loses the drop sign before it can measure it

- **Symptom** — `deck-drop-import.spec.ts`'s sign-fits test reads the drop sign's box as `null`, 1 run in 3 under four
  workers. The screenshot shows no sign.
- **Cause** — the sign has a dead-man timer: `deck-drop.ts` (`quiet`) hides it 1000 ms after the last `dragover`. A real
  drag sends `dragover` continuously, so the timer never fires. A test sends ONE and then measures and screenshots, which
  takes longer than a second on a loaded runner.
- **Fix** — stop the page clock (`page.clock.install()` with no `runFor`) while the synthetic drag is held. The timer
  cannot fire, which is the state a real drag keeps it in. Do not "dispatch dragover in a loop": that is a sleep with
  extra steps.
- **Related** — while the Studio is presenting, a drop reaches no handler at all, so a test of that case asserts the
  sign never shows rather than waiting for an import that cannot start.

## A product change does not reach the e2e build, though `npm run build:e2e` ran

- **Symptom** — you edit `docs/src/lib/cadenza/cadence.ts` (or `vetrina/stage.ts`, or `lente/tags.ts`), rebuild the docs
  site, and the built Studio behaves exactly as before. A mutation meant to turn a test red leaves it green.
- **Cause** — `@/lib/cadenza`, `@/lib/vetrina` and `@/lib/lente` are directory imports of packages with their own `package.json`, and
  Vite resolves a directory import through its `module` field: `dist/index.mjs`, not the `.ts` source. The site
  build does not rebuild those `dist/` files.
- **Fix** — rebuild the package first (`npm run vetrina-lib:build`, `npm run lente-lib:build`, or the package's own build script), then
  `npm run build:e2e`. For a quick arm, mutate the package's `dist/` file directly and restore it. Importing a file
  by path (`@/lib/vetrina/index.js`) reaches the source; a bare directory does not.

## A MutationObserver test of "no writes" passes on code that writes every frame

- **Symptom** — a test watches an element's `style` attribute through 200 scroll frames and counts 0 mutations. Delete
  the compare-before-write the test guards, and it still counts 0.
- **Cause** — the handler re-seats onto the same box and writes the SAME values. Setting a style property to its
  current value does not change the attribute, so the observer records nothing. The test could not see the work it
  claimed to bound.
- **Fix** — count the work at its source. Vetrina's scroll handler publishes `data-vt-scroll-seats` on its layer, one
  per re-seat it performs, and `vetrina-cursor-caption.spec.ts` counts that: 200 in 200 frames with the compare
  removed, 0 with it.

## An e2e that installs `page.clock` never sees a settle that waits on two frames

- **Symptom** — `studio-dock-sizing`'s restore check reads no toast about 1 run in 18. The product shows it every time
  by hand.
- **Cause** — `page.clock.install()` fakes `requestAnimationFrame` as well as timers. The restore marks itself done
  inside a double-`requestAnimationFrame` settle, and on a faked clock those frames run only when the test steps the
  clock far enough, in an order the test does not control. Stepping by a timer's length is not stepping by frames.
- **Fix** — install the page clock only when the test needs to own a long timer, and then step it one frame at a time
  (`frame-clock.ts`). Where the test needs only "after the next task", wait in the page for a `setTimeout(0)` after
  `layoutSettled`, then `schedulerDrained`: real frames, no faked clock.

## An e2e click on a header control opens nothing, about 1 run in 20 under load

- **Symptom** — `trigger.click()` on the site header's Palette select succeeds, then the option it should reveal never
  appears and the next click times out.
- **Cause** — Astro server-renders the header, so the trigger is on screen and accepts a click before React hydrates
  the island. A click in that window has no handler behind it.
- **Fix** — wait for hydration before the first click: Astro removes the island's `ssr` attribute when it finishes, so
  poll for `astro-island[component-url*="NavActions"]:not([ssr])` (as `site-chrome-first-paint.spec.ts` does).

## A deck with phone photos freezes the Studio for many seconds, and a test's click times out at "scrolling into view"

- **Symptom** — after a deck with a few phone photos (each a multi-megabyte `data:` URI) lands in the editor, Firefox's
  main thread blocks for 10 to 30 s at a time. A Playwright `click` then fails at "scrolling into view if needed" after its
  15 s action budget, though the button is visible, enabled and stable. `export-photo-size.spec.ts` on `gecko` failed this
  way on every run on `main` in November 2026 (followups 3040-p1 read it as a slow slide rail).
- **Cause** — two per-edit costs that scale with the deck's SIZE, run for every slide on every render. The slide-metadata
  memo (`lib/core/meta-memo.mjs`) flat-copied each slide's text into its key through `JSON.parse(JSON.stringify(…))`. A
  photo slide is about 5 MB, past the memo's 2,000,000-character cap, so every read missed, copied 5 MB, and evicted every
  other slide; the next write evicted the copy. And `splitSlideChunks` (`lib/core/slide-boundaries.mjs`) re-split and
  re-joined the whole 16 MB text on each of its 35 calls per edit (the linter's rules, the editor, the outline).
- **How to tell** — record a Gecko profile: launch Firefox with `MOZ_PROFILER_STARTUP=1`,
  `MOZ_PROFILER_STARTUP_FEATURES=js,stackwalk` and `MOZ_PROFILER_SHUTDOWN=<file>` (Playwright `launchOptions.env`), then
  count samples per JS function on the `Web Content` process's `GeckoMain` thread. On Chromium, a CDP `Profiler.start`
  around the edit shows the same functions.
- **Fix, part 1** — the memo neither stores nor looks up a key longer than its cap (it could never hit), and
  `splitSlideChunks` keeps its last answer beside the boundary memo entry it was cut from. Counted in
  `test/unit/core/meta-memo.test.js`, `slide-boundaries.test.js` and the bench's `memoDatasets` row: copies per keystroke
  15,000,391 to 61, cuts 35 to 1. That took the worst stall from 28.7 s to 11.2 s.
  The directive editors' `commentBlocks` memo (`lib/core/meta-record.mjs`) had the same flaw with a different bound: it
  was capped by COUNT (512 texts), so it kept every photo slide it was asked about, and each lookup flattened and compared
  the whole text, since the editor hands it a new string each time. It now reads a text past 1,000,000 characters without
  the memo, and holds 4,000,000 characters at most in all; `blocksStats.heldChars` counts what it keeps
  (`test/unit/core/meta-record.test.js`, the bench's `memoDatasets` row: 15,000,881 characters held for the three photo
  slides and the plain slides beside them, now 632, the plain slides alone).
- **Fix, part 2: readers stop walking a photo's base64** — no reader of a deck needs a payload's bytes, and every one
  walked them: lint-core, review-core, the engine's `render`, the preview's HTML and CSS scanners, the source checks one
  preview render makes, a photo address reader that tested a regex per character. Two remedies, chosen by what the reader
  decides:
  - **Readers that only describe the deck skip the payload** through one kernel, `lib/core/payload-elision.js`, and put
    it back in what they return: lint-core, review-core, the engine's `render`, the Studio's source checks and the
    editor's fold. A payload is narrow (a `data:` URI's run where a URL value opens, `](` `url(` `=`, with no `=` but its
    padding, not ending in `/`, followed by a character that ends a URL), because a looser run can hide syntax: inside a
    tag `/` ends an attribute name, so `data:a/b;base64,AAAA…/src="https://…"` carries a real `src`. The engine, lint and
    review skip even less (`lib/core/image-line-payloads.js`, each with its own block parser): only a line that is one
    markdown image AND that markdown-it's own
    block pass (`lib/core/boundary-parser.mjs`, the engine's block grammar with every plugin block rule) reads as a
    paragraph by itself, outside the front matter; never in a deck holding `$$`, never on the code door's passes; and
    it renders the whole text if a stand-in does not come out whole or reaches an output field that is not a string. A
    line scan for fences and math was tried first, and an independent checker broke it three times (a stray `$$` let
    KaTeX draw the marker as glyphs; an info-string line paired as a closer; a nested-list fence went unseen): ask the
    parser, never re-derive its grammar. The block pass costs about 80 ms on a 16 MB deck and reads no inline text; lint and review each pay one in the
    lint worker (lint plus review on three photos: 93-97 ms, against 48-49 ms when they skipped every payload). A stand-in is the payload's own first
    960 characters, then a marker, so a rule that quotes a line cut short quotes the author's characters.
  - **The web-image blocker skips nothing**: it decides what a page may fetch. It reads every character, fast: the
    entity decoder and the CSS string reader copy runs instead of characters (`lib/core/web-ref-readers.js`,
    `css-token-readers.js`), which took a photo slide from 1.2 s to 0.1 s in Node.
  Both were found by the checker; `test/unit/core/payload-elision*.test.js` compare each skipping reader with skipping on
  and off on the same input and pin the checker's attacks.
- **Fix, part 3: the rest of the per-edit cost** — the editor's lint and the Coach's assessment run in one worker
  (`docs/src/components/studio/lint/`), sharing a pass when their vocabularies agree; the Reshape picker builds its tiles
  only while open; the photo verdict's key is an object, not a string holding the slide; the editor turns its document
  into a string once per version. On the spec's deck in Firefox, the longest stall is now about 0.8 s after the paste,
  about 0.5 s after a keystroke in text, and about 1.5 s after a keystroke on a photo's own line, which is no longer one
  image and is read whole (WebKit: 0.6, 0.5 and 0.9 s).
- **Measuring it** — `insertText` is the wrong way to put a deck of megabytes into the editor: it types the text into the
  editor's DOM as one composition, and the browser lays all of it out before CodeMirror reads it (8 s on Firefox, 287 s
  on WebKit). Paste it instead (`pasteIntoEditor` in `docs/e2e/studio-fixture.ts`), as an author does. Two more traps: a
  memo or hook dependency keyed by a string that CONTAINS the slide (`${index}|${chunk}`) makes Firefox flatten and
  compare megabytes on every render; and `npm run build:e2e`'s log still holds the last run's `EXIT` line while a new
  build runs, so delete it before waiting on it.

## A workspace restore says "Workspace restored" but a reference doc never comes back

- **Symptom** — the restore toast reads "Workspace restored · 1 deck", and the Library has none of the backup's PDFs.
  `workspace-backup-size.spec.ts`'s 67 MiB case found zero of ten.
- **Cause** — the restore refuses a reference-doc row whose `dataUrl` is not decodable base64 or is longer than a 5 MiB PDF
  encodes to (`workspace-backup.ts`, the reference-doc lane), and names it in the toast's "Not restored" list. A test that
  builds its PDF by repeating the base64 of a block puts the block's `==` padding in the middle of the string, which no
  decoder accepts, and runs past the cap.
- **Fix** — encode the whole byte buffer once (`Buffer.toString('base64')`), and have the test assert the toast has no
  "Not restored" line, so a refused row is named instead of counted as missing later.

## A restore test misses the "Workspace restored" toast, though the restore worked

- **Symptom** — under load, `expect(toast).toContainText('Workspace restored…')` times out, and the failure screenshot
  shows a freshly loaded Studio with no toast and no Workspace sheet. 1 of 15 loaded runs of
  `workspace-backup-size.spec.ts` on 2026-11-12.
- **Cause** — a successful restore shows its toast for 1.1 s and then reloads the page (`WorkspaceSheet.tsx`,
  `setTimeout(() => location.reload(), 1100)`). A poll on a loaded runner can miss that window, and a
  `waitForEvent('load')` armed after the toast can miss the reload as well.
- **Fix** — record toasts from inside the page into `sessionStorage`, which survives the reload, and arm the wait for the
  reload's navigation before the restore starts (`recordToasts` and `restoreAndReload` in that spec). Read the toast from
  the record afterwards; never poll a toast that a reload is about to take away.

## An e2e that waits for "every animation to finish" never returns in the Studio

- **Symptom** — `page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))` hangs until the test
  times out, on every engine, with nothing on screen moving. `e2e/chat-photos.spec.ts:516` (the phone composer) failed
  this way on desktop, mobile and webkit-phone from #3128 on.
- **Cause** — the Studio runs an animation that never ends by design: the editor's drawn caret
  (`.lx-ghost-caret-cm` / `.lx-ghost-caret`, `lx-caret-blink … infinite` in `styles/tailwind.css`) blinks for as long
  as the editor lacks focus, which is whenever a sheet or dialog has it. Its `finished` promise never settles.
- **Mitigation** — wait on the animations of the element that is moving, not the document's:
  `el.closest('[role="dialog"]').getAnimations({ subtree: true })`, as `chat-photos.spec.ts` now does, or
  `locator.evaluate((el) => el.getAnimations())` (`compose-fenced-code.spec.ts`, `library-image-metadata.spec.ts`).
  A count of RUNNING animations that skips infinite ones (`plugin-address-attack.spec.ts`) also works.
- **Triggered by** — any new looping animation (a caret, a spinner, a pulse) on a page a spec waits on.
- **Removable when** — never; a blinking caret is correct, and the wait was the wrong signal.
- **Commits** — fix(e2e) chat-photos composer wait, 2026-11-13.

## A controlled CodeMirror field drops letters typed quickly

- **Symptom** — typing fast into the Palette CSS field loses letters: `font-sze`, `var(-accent`. Seen on Firefox at
  Playwright's full typing speed, 4 runs in 5; never at 40 ms a key, and never in the deck editor.
- **Cause** — `CodeField` tells the parent each edit through `onChange`, and the parent's re-render brings the text back
  as `value` a keystroke or more later. The field's sync effect read any `value` that differed from its document as an
  outside change and wrote it over the document, erasing the letters typed since.
- **Fix** — the field remembers the texts it emitted and ignores a `value` that is one of them (`CodeField.tsx`
  `emittedRef`), as the deck editor's `isStaleEcho` does. Pinned by `editor-completion-keys.spec.ts` "typing fast into a
  CSS field loses no characters". Any other controlled CodeMirror surface needs the same echo check.

## Text typed in Source is gone, or another tab's text is, when both come at once

- **Symptom** — two tabs hold one deck. One saves a line while the other is being typed in, and now and then the line is
  gone from both for good: 5 of 160 on Chromium and Firefox, typing at 90 to 230 ms a key. Or: in a live session a word
  composed on iOS (にほん to 日本) keeps its step before last when a co-editor types: 27 of 40.
  Or: a deck just opened holds the whole text of the deck before it.
- **Cause** — two, one for each. React draws the editor 20 to 50 ms after the Studio took the new text in, and a letter
  typed in between is made on the old text; the editor's whole text then replaced the new one. And CodeMirror reads some
  steps one frame late (on iOS a step that makes a composed word shorter, and a new paragraph; on Android a held Enter or
  Backspace), and drops what waits when a change from outside reaches it first.
- **Fix** — `StudioShell.tsx` remembers a text the editor does not show yet (`unshownRef`) and puts the typing into it.
  Where both changed the same words the typing stays and one Undo brings the other text back. A letter typed on the deck
  that was open before is dropped.
  `editor-typed-text.ts` `readTypedText()` reads what waits before any outside text is taken in. Every editor takes the
  `typedTextFirst` extension (`editor-typed-text-first.ts`; the other file is loaded at start-up, so it imports only types
  from CodeMirror). `editor-typed-text.test.ts` lists every way in, and a new one fails there until it does the
  same. Browser tests: `typed-text-arriving.spec.ts`, and "keeps the step that waits" in `filo-live.spec.ts`.
- **Not in Compose** — ProseMirror reads each step at once, and `ComposeView.tsx` holds outside text back until a
  composition has ended.
- **Triggered by** — any new way to put text in an editor that somebody may be typing in.
- **Removable when** — never for the first cause. For the second, when CodeMirror reads what waits before it takes a change.

## An e2e that asserts a completion option is ABSENT passes before the menu opens

- **Symptom** — a test asserts `getByRole('option', { name: /^theme/ })` `toHaveCount(0)` and stays green with the
  filter it guards removed.
- **Cause** — the menu opens asynchronously, so `toHaveCount(0)` is true at once, before any option exists. A menu
  opened by typing can also open before the key under test, so "the key opened it" passes on a key that does nothing.
- **Fix** — wait for a positive option first, then read the absence; and test a key at a spot that opens nothing by
  itself (a bare `<!-- _class: ` stays quiet until a letter or the key). `editor-completion-keys.spec.ts` does both.

## An e2e that waits for "two screenshots in a row identical" times out on a page with nothing moving

- **Symptom** — a poll that compares each `page.screenshot()` with the one before times out after 15 s, and the failure
  screenshot shows a settled page. `plugin-slots.spec.ts` on `webkit-tablet` (nightly run 43712760849): 6 of 10 local
  runs red, at the first of its three widths.
- **Cause** — an infinite animation on the page. The Studio's drawn caret (`lx-ghost-caret-cm`, shown in an editor
  without focus) blinks every 530 ms (`lx-caret-blink`, 1.06 s). On WebKit, one poll round of a 300 ms interval plus a
  ~220 ms screenshot took 520 to 570 ms, so consecutive shots fell half a blink apart and never matched.
- **Fix** — `pictureStill(page)` (`docs/e2e/barriers.ts`) takes every shot with `animations: 'disabled'`, which runs a
  finite animation to its end and holds an infinite one at its first frame, so only a real change in layout keeps two
  shots apart. A JS-driven ticker still fails it, as it should. Use it instead of a hand-rolled screenshot poll.
- **Triggered by** — a screenshot-equality wait on any page that shows a blinking caret, a spinner or another infinite
  animation.
- **Removable when** — never: an infinite animation never settles.
- **Commits** — PR for `fix/e2e-filo-live-plugin-slots` (2026-11-15).

## The editor draws `<!--` as an arrow

- **Symptom** — in the Studio's deck editor or the Playground, `<!--` shows as a left arrow and `-->` as a long
  arrow. The file holds the plain characters; only the drawing differs.
- **Cause** — the mono font's ligatures. Every directive comment in a deck reads as an arrow, so the text an author
  reads is not the text in the file.
- **Fix** — `editorChrome` (`docs/src/lib/editor-chrome.js`) sets `fontVariantLigatures: 'none'` on `.cm-content`,
  once for both editors; the autocomplete menu already did the same (`editor-theme.ts`, `editor.js`). Pinned by
  `docs/src/lib/editor-chrome.test.ts`. The `<textarea>` fallbacks shown when CodeMirror fails to load
  (`Editor.tsx`, `CodeField.tsx`) set it too. A new editing surface that does not build on `editorChrome` owes the
  same line.
- **Triggered by** — any monospace font with programming ligatures on a CodeMirror content box.
- **Removable when** — never, while the editors use a font with ligatures.
- **Commits** — the Studio pane follow-ups PR after #3222 (2026-11-16).

## A voice says a deck term wrong in one sentence, or one play, and right in the next

- **Symptom** — a name such as "Yearn" is read right in "This is why I love Yearn." and wrong in "Our pick is Yearn."
  (heard as "yarn") or "Yearn is our pick." (garbled), with the deck's `terms:` entry unchanged. Seen on Gemini
  Flash-Lite TTS (`gemini-3.8-flash-lite-tts`), measured 2026-11-19 (#3319).
- **Cause** — the voice, not the text. Cadenza sends every voice the same spoken text, with `terms:` applied, one
  sentence per request. A language-model voice then decides how to say it from the words around it, so the same
  word can come out differently by position. The on-device voice (Kokoro) works from phonemes and says it the same
  every time. Whether Gemini 3.1 Flash TTS (through OpenRouter) is steadier is not settled: an early judge scored it
  right 24 of 24, but that judge read Gemini's WAV header and trailing C2PA chunk as audio (see the next point).
- **Fix** — none in Feybon yet: pick a voice that reads the term the same way (Workspace settings says so under the Voice
  model card, for each voice in `docs/src/lib/voice-caveats.ts`). A `terms:` respelling is the only lever on the voice itself, and
  it must be heard on THAT voice: on Kokoro, `yurn` and `yern` produce the same phonemes as `yearn`, so they change
  nothing. **Machine listening does not settle it on Gemini:** Whisper writes "yarn" for clips a person hears as
  "yearn", and scoring the two transcripts disagreed with the owner's ear on clean audio. Decide by ear, on the deck.
  **Gemini answers a RIFF WAV with a signed C2PA chunk after the audio**: read only its `data` chunk (the Studio's
  `decodeGeminiSpeech` passes the WAV to the browser, which does); a script that treats the bytes as raw PCM adds a
  click and about 90 ms of loud noise. The reproduction and the open work are
  `followups.d/3319-p1-gemini-tts-misreads-yearn-by-position.md` and `…-p2-voice-model-pronunciation-caveats.md`.

## A click on a dialog's button lands beside it on a loaded machine, and the dialog stays open

- **Symptom** — `expect(dialog).toHaveCount(0)` times out right after a passing `click()` on the dialog's own button,
  only under load (`library-images-render.spec.ts:148` in a 2-worker full Chromium run, 2026-11-19: the "Add 1 photo"
  dialog still open 15 s after "Add photo" was clicked).
- **Cause** — the dialog grew after it opened. `DialogContent` is centered on both axes, so content that arrives late
  (here the photo-format sizes, measured by the import's encoder) moves the footer down by half the growth. Playwright
  hit-tests the button, then sends the press at the point it measured; when the sizes land in between, that point is
  above the button's new top edge (measured: 18.5 px of movement against a 32 px button). A person aiming at the button
  as the numbers land misses it the same way. **This is the suspected cause of the :148 run, not a proven one:** a
  deterministic replay of :148 on the build before the fix (aim while the encoder is held, let the sizes land, then
  press the aimed point) still hit the button, so if this test times out again with the fix in place, look elsewhere.
- **Fix** — reserve the late content's space from the first frame: draw the empty bar track and give the summary line
  its full height while measuring (`PhotoFormatDialog.tsx`). `e2e/library-images.spec.ts` holds the encoder and checks
  the dialog's height and the button's row before and after the sizes land, and that the old aim point is still the
  button.
- **Triggered by** — anything in a centered dialog that fills in after it opens: a measured number, a status line, a
  badge.
- **Removable when** — never.
- **Second case: the chat's model chip** — its popover priced a turn ("Ask a question", "Make an edit") only once the
  model was priced, in two rows ABOVE the source switch, so "On-device" dropped 50 px under a press. The catalog
  download itself had finished about 1.9 s earlier; what landed inside the click was the status refresh that renders
  the rows (the trace's snapshots show no rows before the click and both after). That one is proven: `model-spine.spec.ts:206` failed on mobile in a 2-worker full Chromium run on `11d0d61` (2026-11-20) with
  "On-device" focused but not selected, the signature of a press and release that landed on different elements. The
  fix (`ChatCost.tsx`) keeps both rows for a priced source and shows a dash until the price arrives;
  `model-spine.spec.ts` "the source switch stays where it was when the turn prices land" holds the catalog and checks
  the switch's box before and after.

## On a scrolled page, the iOS Simulator's WebDriver taps land short by the scroll

- **Symptom** — a probe taps a control that `getBoundingClientRect` and `elementFromPoint` agree on, and nothing
  happens. The first taps work, then none do, as if the page had stopped answering (#4519, the kit site's Next part).
- **Cause** — safaridriver (iOS 26.5) subtracts the page's `scrollY` from a touch action's `y`, for both the viewport and
  the element origin. On a bare page scrolled 150px, a tap sent to 644 landed at 494 (harness run 51550089123). The Studio
  does not scroll its document, so its probes have not shown it.
- **Fix** — scroll the document to the top before each tap, and log `touchstart` with its `clientY`, so a miss names where
  it landed. Sending `y + scrollY` instead went out of bounds once the sum passed the viewport. The driver's first touches
  of a session can also be lost: tap blank space until one is heard.
- **Triggered by** — any `docs/scripts/ios-safari/` probe on a page whose document scrolls.

## The iOS Simulator's WebDriver taps never raise the software keyboard

- **Symptom** — a probe in `docs/scripts/ios-safari/run.mjs` taps a text field with a WebDriver touch action and waits
  for `visualViewport.height` to shrink, and it never does, even with the Simulator's hardware keyboard disconnected
  (`defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false` before the boot). Typing into the field
  over WebDriver then shows no results either.
- **Cause** — under safaridriver, a touch action is not taken as a user gesture there. Five harness runs on #3484
  (2026-11-23, iOS 26.5 runtime, iPhone 17 Pro type): the same touch did not press a Studio button either, and the
  gallery opened only by a script `click()`; the tap on the search field then raised no keyboard. iOS raises the
  keyboard only for a real gesture, so this runner cannot show any layout that depends on the keyboard being up.
- **Fix** — none in CI today. Verify keyboard layouts on a real iPhone (the PR preview link works; the owner's
  screenshots closed #3484), and keep the in-browser half (`:has(input:focus)`, `--kb`, `--vvh`) under Playwright with
  the keyboard height set by hand, as `docs/e2e/slide-picker-fit.spec.ts` does. Do not spend another harness round
  trying: the probe is in #3484's history (`ef8c977` to `a3df11e`) if a future runner can raise the keyboard.

## A click on a row near the end of a long Studio select chooses nothing, on Gecko

- **Symptom** — `stroke-options.spec.ts:14` [gecko] timed out on `stamp-shape: stroke`. At the failure the stamp-shape
  list was still open with "Stroke" in it, and nothing was chosen (2 of 15 on #3562's branch, 2026-12-05).
- **Cause** — flaky shape F10: a list that moves after the input that caused it. Radix lays an item-aligned Select out
  from its bottom edge and turns a scroll into growth. Its scroll arrows were in the flow, so the frame after a scroll
  that ended the overflow, the down arrow unmounted and every row dropped 24px. Playwright scrolls the row to the
  middle, aims, then presses; when the drop lands between the press and the release, they hit different rows and Radix
  selects neither. It moved on Chromium and WebKit too; only Gecko's timing put the click in the gap.
- **Fix** — the arrows sit over the list (`absolute`, `docs/src/components/ui/select.tsx`), so their mounting moves no
  row. `select-in-screen.spec.ts` "a list's rows hold still" reads a row's top on each of 30 frames after a centered
  scroll; it was 797 then 821 at 1440 wide before the fix.
- **Triggered by** — anything in a positioned popup that mounts or unmounts in the flow after a scroll.
- **Removable when** — never.

## A guest joins a live session, then leaves it at once with "You switched decks", on a loaded machine

- **Symptom** — the guest's `[data-live-pill]` never shows after "Admit Guest" (`filo-live.spec.ts`'s `liveSession`,
  7 runs in 64 at 4 workers with 4 CPU burners; about 1 in 70 without the burners). The host counts 2 members, and the
  guest has the shared deck open with every slide. Only the pill, and the session behind it, are gone.
- **Cause** — the guest binds the shared deck from a transport message, outside React (`maybeOpenShared`), and sets
  `boundDeck` there. `useLiveSession` feeds the controller each render's Studio state in a passive effect. Under load
  a render that still shows the guest's own deck can be committed with its effect not yet run when the message lands;
  that effect then runs with the old deck id, and `update()` took it for the guest switching decks: it left the
  session ("You switched decks, so you left the live session") and kept the deck.
- **Fix** — `LiveController.landing`: the wait lasts until a render shows the session's text. A render of the deck open
  before the bind is skipped; a render of the shared deck with other text is not pushed, and the Studio is shown the
  session's text; any other deck is a real switch. (A first version ended the wait at the first render of the shared
  deck: on a rejoin, a second render still showing the older copy was pushed. An earlier one waited for the text
  without telling the Studio, and a stray write in the gap kept it waiting for good: a second reader's finding.)
  A writer that keeps writing through the wait (a tour still typing into the deck when the guest is admitted) has
  each write put back to the session's text until it stops: visible, never pushed, and a deck switch still leaves.
- **Forced** — the e2e build's feed hold (`use-live-session.ts` `holdFeed`, behind `__FEYBON_E2E_HOOKS__`, which only
  `npm run build:e2e` sets) keeps each render's feed pending until the next, as React keeps a commit's effects until
  its next commit, so the feed pending at the bind reaches the controller after it. `filo-live.spec.ts`, "a render from
  before a guest's bind, reaching the session after it", forces the join and the rejoin.
- **Triggered by** — any state an outside callback (a transport message, a timer, a worker) changes that a passive
  effect compares against the props of the render it belongs to: the effect can still be holding the render from
  before the change.
- **Removable when** — never.

## A co-editor's change that is undone a moment later stays on one person's screen for good

- **Symptom** — on a loaded machine, after a guest rejoins with an older copy, the host's deck ends without an edit
  everyone else still has, and stays that way: the two decks have diverged (the forced rejoin case in
  `filo-live.spec.ts`, 7 runs in 24 at 4 workers with 4 CPU burners, on main and on the fix for the case above alike).
- **Cause** — `mirror` (Y → Studio, `live-controller.ts`) skipped a change equal to `this.deps.source`, the last render
  fed to `update()`, which lags a render. The guest's late render pushed its older copy (deleting the edit) and the next
  one put it back. The host's mirror set the Studio to the copy; before the host's next feed arrived, the change back
  came in, equal to the stale feed, and was skipped. The Studio kept the copy, and the feed that followed read as the
  session's own echo, so nothing repaired it.
- **Fix** — `LiveHost.currentSource()`: the shell's source ref, the text the Studio holds this moment. `mirror` compares
  against it. `live-controller.test.ts`, "a co-editor's change and its undo, both before the Studio's next feed".
- **Triggered by** — a decision made against `this.deps` in code that runs outside a render: `deps` is the last render
  the controller was fed, not the Studio now.
- **Removable when** — never.

## The Playground editor shows a gutter mark with no underline, on the next slide, when the host leaves math off

- **Symptom** — with `FeybonPlayground.setPluginDefaults([])`, a finding on the slide after a `---` inside `$$` shows only a
  gutter dot on the first line of the slide after it. `.cm-lintRange` counts 0, because CodeMirror draws a zero-width range as a
  widget (plugin-admission.spec.ts went red on main from #4071).
- **Cause** — the lint core (`/playground/esm/lint.js`, its own boundary parser) numbered the slide with math off, but
  `findingsToDiagnostics` mapped the number to lines through the page bundle's copy of the slide-boundary kernel, still on
  the default grammar. The Playground editor's `followAdmission` switched only the lint's copy.
- **Fix** — `followAdmission` switches both copies (`setBoundaryPluginsOff`), as `plugin-admission.ts` does for the Studio (#4150).
- **To debug one like it** — `lintSource` in `docs/src/playground/editor.js` swallows every error and returns no findings, so
  a broken lint looks like a clean deck. Import `/playground/esm/lint.js` in a real browser and call `lintCore.lintTextWith`,
  then read the editor's lint state, not the DOM.
- **Triggered by** — a reader that parses slide boundaries in a bundle the host's admission does not reach.
- **Removable when** — one boundary parser serves every bundle on the page.

## The runtime says nothing in the console, and you need its diagnostic lines

- **Symptom** — the Studio's console is clean on a normal session, and you are debugging the runtime: you want the
  `[feybon-runtime] bootstrap {…}` line (which passes booted, the host URL), the Mermaid `init OK after N theme-wait
  frame(s)` line, or the give-up line on a document whose fences were all drawn or that had none.
- **Cause** — the runtime boots on every preview render, so a line that reports no problem used to print dozens of
  times a session (owner report, 2026-12-14). Those lines are now quiet unless asked. A line about a real problem
  (a diagram handed back to its source, a palette that never resolved) still prints with no flag.
- **Fix** — run `localStorage.setItem('feybon-runtime-debug', '1')` in the Studio's console and reload. The preview
  frames are same-origin `srcdoc` documents, so they read the page's storage and every frame turns it on. Elsewhere,
  put `data-feybon-runtime-debug` on the document's `<html>`, or set `window.FEYBON_RUNTIME_DEBUG = true` before the
  runtime's `<script>`. `localStorage.removeItem('feybon-runtime-debug')` turns it off. The switch is
  `lib/runtime/runtime-debug.js`; `docs/e2e/console-quiet.spec.ts` fails if a prose deck's session logs anything.
- **Triggered by** — any new `console.log` in code that runs on every boot or render (`lib/runtime`, `lib/plugins`):
  gate it on `runtimeDebug()`, or make it a `console.warn` that names a real problem.
- **Removable when** — never.

## Firefox warns "Layout was forced before the page was fully loaded" from `about:srcdoc` on every preview write

- **Symptom** — Firefox 159-161 show `Layout was forced before the page was fully loaded. If stylesheets are not
  yet loaded this may cause a flash of unstyled content.` with `{file: "about:srcdoc" line: 0}`, once per preview
  write. No script in the frame reads layout early, and a test page that writes the same document stays quiet.
- **Cause** — the parent, not the frame. Any `ResizeObserver` on the page (the Studio has many) makes each Gecko
  rendering step flush layout for the whole frame tree (`FlushLayoutForWholeBrowsingContextTree`). A frame still
  parsing its `<head>` counts as render-blocked, so that flush forces its layout to start, and Gecko logs the warning.
  The preview's `<head>` used to hold the engine sheet's `<link>` and the font gate's `<script src>`, so the parser
  waited there long enough for a rendering step to catch it. Firefox 159, one parent `ResizeObserver`: 9 of 9 writes
  warned; with both moved to the top of `<body>`, 0 of 9 (#4194).
- **Fix** — keep a preview document's `<head>` free of anything the parser waits on: no `<link rel="stylesheet">`
  and no `<script src>`. Put them at the top of `<body>`, ahead of the slide; the frame box style in `<head>` keeps the
  content hidden until the reveal. `single-slide-render.shared-sheet.test.ts` ("leaves nothing in <head> the parser
  would wait on") and `docs/e2e/console-quiet.spec.ts` fail if one comes back.
- **Triggered by** — a new stylesheet, font or agent script added to a preview builder's `<head>`.
- **Fixed upstream in Firefox 162** — its whole-tree flush skips a document whose layout has not started
  (`FlushLayoutForSingleDocument`). On real Firefox 162 neither production nor the fixed build logs the line
  (Marionette console capture, #4194). Firefox 159-161 and an ESR without that change still can, about one write in
  three with the `<head>` kept clear; Playwright's Firefox is 159, so `console-quiet.spec.ts` lets that one line through.
- **Removable when** — every Firefox the Studio supports, Playwright's included, is 162 or later.

## A docked panel shrinks, or a divider drag freezes, after a pane's `collapsible` flag flips

- **Symptom** — two ways. (1) Chat docked at 320px drops to 280px the moment the editor or preview becomes collapsible
  or stops being so. (2) Mid-drag, a pane that just opened from the rail stops following the pointer and sticks at its
  minimum (300px in the Studio).
- **Cause** — `react-resizable-panels` 4.12 re-registers a panel, and with it the whole group, whenever a panel's
  `collapsible` prop changes. The group then re-lays itself out from its stored layout, which can be stale, so a pane
  that the dock had shrunk jumps back. Re-registering during a drag also loses the library's drag state.
- **Fix** — flip the flag only through `setCollapsible` in `docs/src/components/ui/use-resizable-split.ts`. It reads
  `groupRef.getLayout()` first, flips under `flushSync`, and puts the layout back if the group moved it. A flip that
  falls during a drag waits for the drag's end (`closeAfterDragRef`, flushed on the layout change, on `pointercancel`
  and on the next `pointerdown`). Guards: `docs/e2e/divider-never-collapses.spec.ts` (the rail drag and the cancelled
  touch rail drag) and `docs/e2e/studio-dock-sizing.spec.ts`.
- **Triggered by** — any new code that toggles `collapsible` on a `ResizablePanel`, or a library upgrade.
- **Removable when** — the library keeps a panel registered across a `collapsible` change; re-test both specs on the
  upgrade.

## A click on a row in a cmdk list does nothing, now and then, and the list stays open

**Symptom.** The press and the release both land on the row, but its `onSelect` never runs. Under load it looked like a flaky
test: "Slide settings did not open in 15 s" (#4753). 282 opens on a loaded machine did not bring it back.

**Cause.** A row joined the list between the press and the release. cmdk 1.1.1 then sorts, and its sort takes **every** row
out of the page and puts it back (`appendChild`), even when the order is the same. Chromium and WebKit send no `click` to a
row that left the page after the press. Firefox does.

**Fix.** A list whose rows can arrive late stands still while a row is pressed: `useRowPress` in
`docs/src/components/studio/CommandPaletteBody.tsx`. Its press ends a task after `click`, not at `pointerup`: React can
render between the two, and a finger's `click` comes later still. Listen for `blur` on the window only, because the press
itself takes focus from the search field.

**Not affected.** A list with `shouldFilter={false}` never sorts.

**How to test it.** Hold what makes the row arrive, press, let it go, release: `docs/e2e/studio-palette-press.spec.ts`.
