# Gotchas — Browser engines (Chromium and WebKit quirks)

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## RETIRED (2026-07-10) — `:not(:has(...))` / `:is(:has(...))` were believed unreliable inside Marp's webview Chromium

- **Original claim:** a selector like `p:not(:has(+ h2))` silently
  misfired in the VS Code Marp preview, and `p:is(:has(+ h1), :has(+ h2))
  > code` matched but silently dropped specific property declarations.
  Both were attributed to a Chromium engine quirk in the "Marp for VS
  Code" extension's bundled webview browser, and gated project-wide via
  HARD RULE #12 (`checkThemeHasSelectors` in `tools/check-ownership.js`,
  scoped to `palettes/*.css`).
- **Why retired:** re-tested empirically against a real, current Chromium
  build (131.0.6778.204 — the same one `feybon.js`/CLI/docs
  playground render with) — both forms behaved exactly per spec, 5/5
  test cases. No corroborating Chromium bug report was found anywhere.
  The gate's own "Removable when: verified across all Marp/Electron
  versions" condition had never actually been checked since the rule was
  written. See `engineering/decisions/2026-07-10-hard-rule-12-retirement.md`
  for the test artifact and full reasoning.
- **If this resurfaces:** it's possible an old/unpatched VS Code install
  still carries the bug even though current ones don't — if you see a
  `:has()`-related selector silently misbehave specifically in the vscode
  Marp preview and nowhere else, that's the symptom to look for. The fix
  pattern that worked before (now undocumented as a live constraint,
  kept here for reference): for `:not(:has(X))`, restructure as an
  ordering/specificity decision (declare overrides after bases, or
  enumerate cases explicitly) rather than negating; for
  `:is(:has(A), :has(B))`, expand to a top-level comma list —
  `:has(A), :has(B)` — which is exactly equivalent CSS.
- **Commits:** `e0fe9b1d`, `5a98bc66` (original mitigations, both now
  historical).

## Marp / Chromium `foreignObject` creates anonymous grid items

- **Symptom:** A grid container inside a section places its children
  in unexpected rows. Inline `<code>` or text adjacent to a block
  child (like `<ul>`) wraps to the next row instead of staying on
  the title line.
- **Cause:** Marp wraps each slide in `<svg><foreignObject>`. Inside
  that foreignObject, Chromium creates separate **anonymous** grid
  items for each inline element when a block child is present in the
  same parent. Anonymous items are auto-placed and don't share rows
  with their siblings the way they would in a normal HTML context.
- **Mitigation:** Use **explicit** grid placement: pin the inline
  element with `grid-column: N; grid-row: N`. The block child then
  spans `grid-column: 1 / -1` for full width on the next row.
- **Triggered by:** Any layout that mixes inline + block children
  inside a grid container.
- **Removable when:** Chromium changes its anonymous-grid-item
  behavior in foreignObject (don't bet on it).
- **Commits:** `b8fecac2`.

## `dominant-baseline` on a `<text>` never reaches its `<tspan>` in WebKit — every wrapped SVG label paints high in Safari

- **Symptom:** SVG chart labels sit a third to three quarters of a font-size too
  high inside the shape they should be centered in — a gantt caption above its
  bar, a funnel value above its band, a y-axis tick above its gridline. Only in
  Safari, on iOS, and in any WebKit surface (a shared `.html` export opened on an
  iPhone, the Studio, the Playground). Chrome and the PDF look right.
- **Cause:** A `<tspan>` carries its own `dominant-baseline`, whose initial
  value is `auto`. **Both** SVG 1.1 (§10.9.2) and SVG 2 say that on a `tspan`,
  `auto` keeps the parent text element's dominant baseline — so the glyphs center
  on the tspan's `y`. Chromium does that. **WebKit resolves it to `alphabetic`
  instead, conforming to neither spec**, so `y` becomes the glyph baseline and the
  box sits above it: 0.35em for `central`, 0.26em for `middle`, 0.72em for
  `hanging`, measured at 20px in both engines. The attribute on the `<text>` is
  dropped wholesale, not misapplied — the WebKit offset is exactly that of a label
  with no baseline at all. A CSS rule behaves identically:
  `.cart-tick { dominant-baseline: central }` matches the `<text>` and nothing
  else. **This is a browser bug, not a spec-version split**, so it has an upstream
  and a day it can be retired.
- **Mitigation:** Repeat the value on every `<tspan>`. The shared kernel does it
  for any caller that declares a baseline
  (`lib/plugins/chart-family/shared/svg-label.js`); the graph charts' browser
  passes (`state-chart.layout.js`, `flowchart.layout.js`) do it themselves; each stylesheet that
  owns a baseline carries a companion `… tspan` rule. Pinned by
  `test/unit/components/svg-tspan-baseline.test.js` at the source level and
  measured on a real WebKit by `tools/audit-svg-baselines.mjs`. **Mermaid's
  markup is not ours**, so there `mermaid.css` sets `dominant-baseline: inherit`
  on every attribute-less `g`/`text`/`tspan` inside a mermaid root instead of
  copying mermaid's classes (#2306).
- **Second shape — a baseline on a `<g>`:** WebKit also keeps SVG 1.1's "not
  inherited", where CSS Inline 3 and Chromium inherit, so a
  `<g dominant-baseline="middle">` does not reach the `<text>` inside it (mermaid
  architecture labels, −3.54px). That half IS a spec split. `inherit` has to
  cover every `g` on the way down, not just the `<text>`: an attribute-less group
  in between computes `auto` and passes that on.
- **Triggered by:** Any `<text dominant-baseline="…">` whose lines are
  positioned `<tspan>`s — which is every label the wrapping kernel emits.
- **Removable when:** WebKit ships the spec behavior. Re-measure with
  `node tools/audit-svg-baselines.mjs`; the duplicated attribute is inert once it
  does, so there is no rush — but do not let the claim go unchecked the way HARD
  RULE #12's did.
- **Watch out:** No gate in this repo can see this. `npm test`, the integration
  tier, the PDF path and CI all render through headless Chromium, where the
  drift is 0. The audit tool needs `npx playwright install webkit` first.
- **Commits:** issues #2297, #2306;
  `engineering/decisions/2026-09-22-webkit-tspan-baseline.md` (§8 for mermaid).

## Sub-pixel rounding diverges across Chromium platforms

- **Symptom:** A layout with `calc()` expressions mixing units
  (`calc(50% - 4px)`, `calc(50vw - 1em)`) renders slightly differently
  on Chromium-on-Windows vs. Chromium-on-Linux/macOS. Sometimes a
  pseudo-element gets clipped; sometimes a hairline shifts by a pixel.
- **Cause:** Mixed-unit `calc()` values can resolve to fractional
  pixel coordinates. Different Chromium build targets round
  differently at the rasterization stage.
- **Mitigation:** Avoid mixed units in geometry-critical `calc()`.
  When pattern fills are involved, use a tile size that's a power of
  2 (or at least an integer that divides evenly into the slide
  dimensions) so the tile origin always lands on integer pixels. An
  `80×80` SVG tile is one such size.
- **Triggered by:** Layouts with sub-pixel `calc()` results, especially
  those with background patterns or hairline rules.
- **Removable when:** Never reliably — keep sizes integer-friendly.
- **Commits:** `263269dc` (image layout simplification).

## MutationObserver fires on its own writes (self-triggering loop)

- **Symptom:** A debounced render runs twice per change instead of
  once. The second run's restoration loop overwrites the first run's
  in-flight render. SVGs flicker and sometimes vanish.
- **Cause:** `MutationObserver(callback).observe(body, { subtree: true,
  childList: true, characterData: true, attributes: true })` fires on
  ANY DOM change inside `body` — including the writes the callback
  itself makes. If the callback adds or replaces nodes, the observer
  re-fires.
- **Mitigation:** **Narrow the observer** to just the mutations you
  actually need. For mermaid bootstrap that means matching only code
  fence additions (`pre > code.language-mermaid`,
  `marp-pre > code.language-mermaid`) — childList only, not attributes
  or characterData. **Drop `characterData: true`** unless you genuinely
  need text-content updates; SVG text creation during Mermaid render
  fires it constantly.
- **Triggered by:** Any broadly-scoped MutationObserver.
- **Removable when:** Never — observer scope is always a tradeoff.
- **Commits:** `f347baf8`, `997a5726`.

## Chromium blocks `file://` URLs as `mask-image` sources

- **Symptom:** A CSS rule like `.foo { background: white; mask: url("./asset.svg") center / contain no-repeat; }` works in HTTP-served pages and in dev tools, but the masked element renders completely invisible in headless Chromium loading from `file://` (which is how every Feybon PDF build works).
- **Cause:** Chromium treats each `file://` URL as its own origin and refuses to load mask sources cross-origin, even within `file://`. The same URL works fine as `<img src>` or as `background-image` — only `mask-image` is restricted. No console error; the mask just resolves to fully-transparent.
- **Mitigation:** Don't use `file://` URLs as `mask-image`. Inline the source as a `data:` URL (works), use an inline SVG `<mask>` element reference (works), or do the visual treatment via a different mechanism (`filter`, `mix-blend-mode`, etc.). The custom-logo feature went through three iterations on this: `::before` pseudo with `var(--deck-logo)` mask → real `<img>` with mask → final filter-only approach with no mask, because filter has none of the origin restrictions and works equally well in Feybon's engine, the VS Code Marp preview, exported HTML, and a marp-cli-rendered Export-to-Marp bundle.
- **Triggered by:** Any author writing `mask-image: url("./local.svg")` and building locally.
- **Removable when:** Chromium relaxes the file-origin policy for mask sources. Unlikely.
- **Commits:** This branch (the custom-logo redesign).

## `svh` can resolve LARGER than `dvh` on a real mobile browser

- **Symptom:** A full-bleed element sized with `100svh` **overflows the visible
  viewport on a real phone** (the bottom clips / a swipe reveals slide spill), even
  though `100dvh` fits exactly and it all looks right in headless Chromium and on
  desktop. Reaching for `svh` "to be safe against the URL bar" makes it worse, not
  better.
- **Cause:** The spec ordering is `svh ≤ dvh ≤ lvh` (small ≤ dynamic ≤ large), and
  headless Chromium honors it — so a spike looks clean and misleading. But a **real
  mobile browser can report `svh > dvh`**: on the device that surfaced this, an
  on-page probe read `svh 333 · dvh 313` (dvh = the actually-visible height). So `svh`
  is **not** a reliable "always-visible floor"; `100dvh` is the current visible height
  and `100svh` can exceed it. Another headless-Chromium blind spot, like the
  `zoom`/`cqi` entry below.
- **Mitigation:** For a "fill the currently-visible viewport" box, use **`100dvh`** (it
  already tracks the URL bar as it shows/hides). Don't reach for `svh` as a
  smaller-safer height — and don't trust any `svh`/`dvh`/`lvh` ordering without
  measuring on a **real device**. The Viewport-debug overlay (`?vvdebug`, or Workspace
  → Diagnostics) prints the live resolved values per device for exactly this.
- **Triggered by:** Sizing a full-height mobile surface off `svh`/`lvh` on the
  assumption `svh` is the visible floor. Cost four wrong rounds on the landscape
  cinema-morph overflow — where the real fix was a fit-**axis** change (fit-by-height,
  not fit-by-width), not the container height; `100dvh` was correct all along.
- **Commits:** Landscape cinema-morph (#1121); see
  [engineering/decisions/2026-07-20-landscape-phone-preview-lock.md](decisions/2026-07-20-landscape-phone-preview-lock.md)
  §Real-device fix.

## Preview slides collapse (cqi shrinks to near-zero) on iOS if scaled with CSS `zoom`

- **Symptom:** Down-scaling the preview with CSS `zoom` instead of `transform: scale()`
  renders **perfectly in Chromium** (and every headless gate) but on a **real iPhone**
  collapses every `cqi`/`cqh`-sized dimension — a `46cqi` poster shrinks to a fragment,
  flex text columns wrap to one word per line, the slide under-fills the pane.
- **Cause:** iOS Safari does **not** re-resolve `container-type: size` + `cqi`/`cqh`
  against a `zoom`-scaled container — the container-query lengths resolve against a
  wrong/near-zero effective container. Chromium re-resolves them proportionally, so the
  headless spike looks clean and misleading (adjacent to the mobile-WebKit `:root` cqi
  entry above; both are headless-Chromium blind spots). `transform: scale()` is immune —
  it scales the *paint* of an already-resolved layout (cqi resolves once against the
  intrinsic 1280×720 box), which is exactly why the preview uses it.
- **Fix / don't reintroduce:** keep `transform: scale()` for preview down-scaling. Do
  NOT swap in `zoom` on headless evidence alone — verify `46cqi` on a real iOS device
  first. Full post-mortem: `engineering/decisions/2026-07-02-preview-scale-zoom.md`
  (REJECTED).

## A long press on a button selects its label on iOS (Copy / Look Up callout)

- **Symptom:** On a real iPhone/iPad, press-and-hold any app-chrome control — a Studio
  drawer row is the reported case — and instead of the row reading as *pressed*, iOS
  **selects the label text** ("Library") and raises the Copy / Look Up callout. The
  control behaves like prose. Invisible in every headless test: Playwright's WebKit has
  no long-press callout UI, and Chromium never shows it at all.
- **Cause:** nothing set `user-select` on controls. It is **not** a Tailwind Preflight
  gap — Preflight declares no `user-select` at all. shadcn's primitives each carry the
  `select-none` *utility* per layout, which covers only the layouts that opted in;
  a **hand-rolled** `<button>` (the norm in this codebase) inherits `user-select: text`,
  and iOS answers a long press on selectable text by selecting it.
- **Fix:** the scoped `.lx-ui` baseline (`docs/src/components/ui/tokens.css`, `@layer base`)
  sets `user-select: none` + `-webkit-touch-callout: none` on controls — `button` plus
  the ARIA control roles. Scoped to controls on purpose: the same property on `.lx-ui`
  or a wildcard makes the editor, chat transcript and code blocks uncopyable, which is
  worse than the bug. Guarded in `test/unit/tokens/shadcn-bridge.test.js` (including
  against a later rule re-enabling selection — unlayered CSS outranks `@layer base`) and
  measured in `docs/e2e/touch-chrome.spec.ts` on the `webkit-phone` project.
- **Note the boundary:** this only reaches `.lx-ui` islands. A surface outside them —
  tab bars, the site header menu, anchors styled as buttons — still
  selects on long press. For an anchor that is usually *wanted* (iOS's link action sheet
  offers Open / Copy Link); for a non-`.lx-ui` control it is the same bug, unfixed.

## Tapping an input zooms the page on iOS (sub-16px text controls)

- **Symptom:** On an iPhone, tapping into a text field — a search box, a settings
  input, or a CodeMirror editor — makes iOS Safari zoom the whole page in, leaving
  the layout cropped and forcing a pinch-out. Desktop and Android never show it.
- **Cause:** iOS Safari auto-zooms on focus when the **focused element's computed
  font-size is under 16 CSS px**. The trigger is per-element — the base body font,
  viewport meta (`initial-scale=1`), and `-webkit-text-size-adjust` are all
  irrelevant to it. Dense desktop-friendly controls (12–14px) are exactly the ones
  that trip it.
- **Why it regressed:** the first fix bumped *individual* offenders (docs search
  boxes, the Playground editor's `.cm-content`) to 16px on coarse pointers. Every
  NEW surface then had to remember the rule — and the Studio didn't: it forked its
  own CodeMirror theme (`editor-theme.ts`, 13px) and shipped a set of 12–13.5px
  raw inputs. Spot fixes don't survive new surfaces.
- **Fix / don't reintroduce:** two layers, both keyed on `(pointer: coarse)`:
  1. a **global net in the `landing.css` reset** (shared by every standalone
     page) — all text-entry `input`/`textarea`/`select` compute
     `max(16px, 1em)`; being unlayered it beats Tailwind's `@layer`-ed `text-*`
     utilities, so a dense one-off input can't undercut it;
  2. **each CodeMirror theme carries its own 16px `.cm-content` block**
     (`docs/src/playground/editor.js`, `docs/src/components/studio/editor-theme.ts`)
     — the scoped palette classes out-specify the global net, so a new CM surface
     MUST copy the block.
  Guard: `docs/e2e/ios-zoom.spec.ts` (touch-emulating; sweeps every mounted text
  control on Studio + Playground and probes the net with a fresh input). The
  emulated check pins the CSS contract; the zoom itself is only observable on a
  real device (HARD RULE #23). Do NOT "fix" this with `maximum-scale=1` — it
  degrades pinch-zoom accessibility instead of removing the trigger.

## Tapping an in-slide link blanks the live preview on iOS

- **Symptom:** On the **/playground** (or Studio filmstrip) on an iPhone,
  pick a layout that carries a real link — the `video` poster is the obvious one
  (a big `<a href="https://youtube…">` tap target), but `contact`/`qr`/`closing`
  links do it too — the slide renders fine, then **tapping the link blanks the whole
  preview** and it never comes back. Desktop Chromium never shows it (it opens a new
  tab), so headless click tests can't repro it — the iOS-only trap again.
- **Cause:** The slide's `<a>` is a genuine link (correct for the exported
  HTML/PDF), but the preview is a CSS-transform-**scaled** `srcdoc` iframe. iOS
  Safari follows the tap *into the iframe* and navigates the FRAME itself to the
  external URL; the external site frame-blocks (X-Frame-Options / CSP), so the
  iframe goes blank — and nothing re-renders it. Same "the frame is the wrong place
  for the interaction" class as the debug-overlay touch saga
  (`2026-07-01-debug-bounding-boxes.md`).
- **Fix:** A preview-only **link guard** injected into every filmstrip srcdoc
  (`linkGuardAgent` in `docs/src/playground/deck-preview.js`): a capture-phase click
  listener that, for any `http(s)` anchor, `preventDefault()`s the frame navigation
  and opens the URL in a real **top-level** tab (`window.top.open`) instead. In-page
  (`#id`), `mailto:`, and `tel:` links are left alone; the **exported** artifact's
  link is untouched (preview-only). If the popup is blocked the frame is still
  preserved, so the worst case is an inert tap, never a blank.
- **Don't reintroduce:** never let a preview iframe follow an external link — a
  navigated preview frame can't recover. Any new preview builder that renders slide
  links must carry the same guard (the single-slide Studio path,
  `single-slide-render.ts`, scales the iframe ELEMENT rather than each section, but
  is the same class — add the guard there if a linked layout surfaces the blank
  in Studio).

## `fetch('data:…')` fails inside a preview/export document — the CSP, and two things that impersonate a size limit

- **Symptom:** Code running in a document the engine built — a preview frame, a
  presented slide, an exported `.html`, or a spec that re-hosts one — calls
  `fetch()` on a `data:` URL and gets a bare `TypeError: Load failed` in WebKit
  (`TypeError: Failed to fetch` in Chromium). The URL is well-formed and decodes
  fine anywhere else. `docs/e2e/math-compare-webkit.spec.ts` hit this passing a
  screenshot into `page.evaluate` for raster analysis.
- **Cause — the CSP, and only the CSP.** `lib/core/subresource-csp.mjs`
  (#1753/#2009) closes `connect-src` to `'self'`, and `data:` is not a source
  there, so ANY `fetch('data:…')` in a document carrying that meta is refused at
  any size. A spec that re-hosts a presented document inherits the meta with it.
  Measured in Playwright's WebKit with VALID base64, raw payloads 100 B to 16 MB:

  | policy      | 100 B | 1 MB | 1.9 MB | 4 MB | 16 MB |
  |-------------|-------|------|--------|------|-------|
  | none        |    OK |   OK |     OK |   OK |    OK |
  | preview CSP |  FAIL | FAIL |   FAIL | FAIL |  FAIL |

- **THERE IS NO SIZE LIMIT, and two separate things impersonate one.** An earlier
  version of this entry claimed WebKit refuses multi-megabyte `data:` URLs from
  `fetch()` and shipped a table saying so. It was wrong twice over, and both traps
  are easy to walk back into:
  - **Padding a small base64 string to make a big one produces MALFORMED base64.**
    Characters appended after the `==` break the payload, and WebKit reports that
    decode failure with the identical `TypeError: Load failed`. The original
    "1.9 MB fails with no CSP" cell was measuring its own invalid input. Build a
    large payload with real bytes (`Buffer.alloc(n).toString('base64')`), never by
    repeating a character onto a padded string.
  - **`setContent` cannot drop the previous content's CSP, because it does not make
    a new document.** It is `document.open`/`write`/`close` on the existing one, so a
    later `setContent` carrying a CSP-free document is still governed by the earlier
    policy. The tell is unambiguous — measured in BOTH WebKit and Chromium, after the
    replacement `window.__marker` survives and
    `document.querySelectorAll('meta[http-equiv]')` returns **zero**, yet the fetch is
    still refused: the meta is gone from the DOM and the policy is still in force,
    because it is the same document throughout. **Any real navigation clears it** —
    `page.goto('about:blank')` on the SAME page in the SAME context is enough; a fresh
    page or context is not required (an earlier version of this entry said it was).
    So an A/B whose no-CSP arm runs second on the same page reports a failure with no
    policy anywhere in sight.
  For scale, the screenshot that started this is **87 KB** — a 116 KB data URL.
  The multi-megabyte premise was never even in play.
- **Fix:** Do not load the bytes; hand them over. Pass base64 as a `page.evaluate`
  argument and decode with `atob` → `Uint8Array` → `Blob` → `createImageBitmap`.
  That path touches no loader and no network, so the CSP has nothing to refuse
  (measured under the policy, in both engines).
- **Don't reintroduce:** reach for `fetch()` on a `data:`/`blob:` URL inside any
  engine-built document and assume it works because it works on a plain page. It
  is a `connect-src` fetch like any other. The same applies to `XMLHttpRequest`
  and to `new EventSource`/`WebSocket` against a same-document payload.

## Firefox: a `srcdoc` set on a frame already in the page gets no service worker

- **Symptom:** offline on Firefox, the Studio preview shows the slide but its runtime, palette fonts and Mermaid never
  load (status 0, `NS_ERROR_CONNECTION_REFUSED`), so no fence draws. Inside the frame
  `navigator.serviceWorker.controller` is `null`. Online it looks fine, because the requests reach the network.
- **Cause:** Gecko gives a `srcdoc` document the page's controller only when `srcdoc` was set BEFORE the frame entered
  the page. A rewrite, or a first write into a frame appended empty, gets none. Removing the attribute first or loading
  `about:blank` in between does not help. Chromium and WebKit control all of these.
- **A trap while diagnosing it:** in a Gecko `srcdoc` frame, CSP `'self'` does not match the parent's origin. The preview
  policy's `connect-src 'self'` blocks an in-frame `fetch` of a same-origin URL online and offline alike, so a `fetch`
  probe from inside the frame says nothing about the worker. `img-src` and `media-src` had the same gap until #3132 named the page's origin in them too.
- **Mitigation:** write preview frames through `writeSrcdoc` (`docs/src/lib/srcdoc-write.js`). A frame not yet in the
  page is written, then appended; a frame already in the page is detached, written and put back, on an engine whose
  one-off probe showed it drops the controller. Record:
  `engineering/decisions/2026-11-12-gecko-srcdoc-rewrite-controller.md`.
- **Triggered by:** any same-origin `srcdoc` frame whose subresources must load offline on Firefox.
- **Removable when:** Gecko keeps the controller on a `srcdoc` set on a live frame. The probe then answers "keeps" and the
  re-insert stops by itself; the append-after-write order costs nothing either way.

## Playwright's Firefox driver crashes when a page re-inserts an iframe

- **Symptom:** a `gecko` run dies with `TypeError: Cannot read properties of undefined (reading 'childFrames')` at
  whatever Playwright call was pending, or a `contentFrame()` locator never finds an element the page plainly has.
- **Cause:** `FrameManager.frameCommittedNewDocumentNavigation` in `playwright-core` (1.56.1, and still in 1.65.1,
  where it lives in `lib/coreBundle.js`) looks up the frame with no guard. Its same-document twin has one. When the page removes an iframe and puts it
  back, Firefox can report a navigation for a frame Playwright has already dropped.
- **Status:** seen with Firefox 142 (Playwright 1.56.1), not with Firefox 159 (1.65.1), which no longer sends that
  navigation; the patch was retired on 2026-11-20 (`docs/patches/README.md`). If it returns, re-add the guard with
  `npx patch-package playwright-core` against the installed version.
- **Mitigation (1.56.1):** `docs/patches/playwright-core+1.56.1.patch` added the missing guard.
  Before it, `studio-warm-offline`'s offline diagram case passed 2 of 10 alone and 8 of 10 under load, every failure
  this crash; with it, 10 of 10 both ways. The driver still does not follow the re-inserted frame, so read its state
  through `page.evaluate` on its `contentDocument`, not through a `contentFrame()` locator.
- **Triggered by:** a gecko spec with `serviceWorkers: 'allow'` on a page that writes preview frames (with the worker
  blocked, `writeSrcdoc` never re-inserts).
- **Removable when:** Playwright guards that lookup and follows a re-inserted frame; then delete the patch.

## A gecko test fails with "browser has been closed" after "RenderCompositorSWGL failed mapping default framebuffer"

- **Symptom:** a `gecko` test fails at whatever Playwright call was pending with `Target page, context or browser has
  been closed`. Its browser logs end with `GFX1-: RenderCompositorSWGL failed mapping default framebuffer, no dt`,
  then `Exiting due to channel error.` twice.
- **Cause:** the parent Firefox process died. Those lines are what is left behind: the compositor loses its
  framebuffer, and Firefox only logs a note (`gfxCriticalNoteOnce`; it then draws to a temporary framebuffer), while
  each child process exits when its channel to the parent closes. A `SIGKILL` sent to the parent from outside prints
  exactly these lines. They name neither the page nor the compositor as the cause. Playwright gathers the logs at the
  disconnect, before the process has exited, so they never carry its exit code or signal.
- **Mitigation:** the `browserExitWatch` auto fixture (`docs/e2e/browser-exit.ts`, applied in `studio-fixture.ts`)
  records the browser process's exit code, its signal and its last 40 output lines. When a browser closes during a
  test, it attaches them to that test as `browser-exit` and prints a `[browser-exit]` line. `signal=SIGKILL` is a
  kill from outside, such as the OOM killer; a non-zero `exitCode` with no signal is the browser exiting on its own.
  WebKit runs behind a launcher script (`pw_run.sh`), so its kill shows as `exitCode=137`, and the line adds "the
  browser behind the launcher script ended on SIGKILL".
  Specs that import `@playwright/test` directly do not get it.
- **Triggered by:** seen once in 270 runs of `divider-never-collapses.spec.ts` "quick flick" [gecko], 3 s after a fresh
  Firefox launch, in a session sandbox (2026-12-18). Not reproduced in 210 runs under load here or 185 more by the
  reporter, and absent from 10 nightly runs.
- **Removable when:** Playwright includes the exit code and signal in a disconnect error's browser logs.

## On Playwright's Firefox under load, `page.goto('about:blank')` can wait for a `load` that never comes

- **Symptom:** `page.goto: Timeout 40000ms exceeded`, log line `navigating to "about:blank", waiting until "load"`, on the `gecko`
  project, when the page being left is still loading. The failure picture and the trace show that the blank page is there. Seen
  once, in `studio-saved-slide.spec.ts` (ten rounds of #4897, 2027-01-01); 0 of 800 such navigations here, under load.
- **Cause:** the driver passes on the page's own `load` event and nothing else. When that one message is lost, nothing asks again.
  Why it was lost is not known. A Firefox whose driver never sends it for a blank page fails the same test 3 of 3, with the
  same error at the same line.
- **Fix:** ask only for what the test needs, that the old page is gone: `page.goto('about:blank', { waitUntil: 'commit' })`. It
  passes 3 of 3 in that same Firefox.
- **Removable when:** the driver checks `readyState` after a navigation, as it does for a tab's first blank page.

## On Playwright's Firefox, typing over a selection can leave the Studio's editor empty

- **Symptom:** a `gecko` test selects all in the deck editor and calls `keyboard.insertText(deck)`. The editor ends up empty, and
  a later step fails (`studio-warm-offline.spec.ts`, "a diagram never rendered online draws offline": `none svg=false`). Seen in
  3 of 192 such steps on a loaded machine.
- **Cause:** over a selection of several lines, CodeMirror deletes the selection at `compositionstart`, and the Studio re-renders.
  The browser then writes the text into the page, where CodeMirror reads it in a microtask. Firefox's driver sends all these
  events from one script, so no microtask runs between them, and React's, queued first, can go before CodeMirror's. React's effect
  dispatches to the editor (here the completion sources, `Editor.tsx`), and an update drops page changes CodeMirror has not read.
- **Real keys do not meet it:** they come one by one, and CodeMirror has read each before React can run. Tried in Firefox on Linux
  with key presses from the system, accents composed with a dead key included, while editor updates came all the time: 0 of 144
  lost. The same updates lost the text every time they came right after `beforeinput`, where the Studio sends none.
- **Fix:** `setCodeEditorContent` (`docs/e2e/studio-fixture.ts`). It deletes, waits for an empty editor, then inserts: with no
  selection nothing is dispatched at `compositionstart`. It uses only the keyboard, so it also works offline.
- **Still typing this way:** `filo-undo.spec.ts`, "Filo measures every kind of history step", which needs the replace to be one step.

## A regex that matches in Chromium returns NO MATCH in WebKit on a multi-megabyte string (a `data:` URL)

- **Symptom:** In Safari or any iPhone browser, a photo pasted into the Studio as a `data:` URL never gets its
  size read: the `image` slide keeps the Clean floor, the live preview looks almost right (its fallback box is the
  wide one), and the PowerPoint and LibreOffice exports ship a different layout with a bigger photo box and a
  bigger file. No error, no warning. Chromium and Firefox are fine.
- **Cause:** JavaScriptCore's regex engine (Yarr) gives up on a quantified GROUP that it must backtrack into,
  once the group repeats a few hundred thousand times, and returns `null` instead of throwing. Measured in
  Playwright's WebKit: `((?:(?!&#39;|&quot;)[^'")])+)` (one lookahead per character) fails from 0.5 MB;
  `((?:[^"\\]|\\.)*)` (an alternation per character) fails between 0.5 and 2 MB. V8 matches both at 7 MB. A
  plain character class (`[^'")]+`) matches at 7 MB in both, in under 60 ms.
- **Fix:** never run a per-character group over a payload that can be a picture. Match the payload with a plain
  character class and cut it afterwards with `indexOf`, or scan it with `indexOf` outright:
  `lib/core/image-aspect.js` (`BG_URL`) and `lib/core/css-url.js` (`firstCssUrl`). Both keep the old regex as
  the oracle in their unit tests, fuzzed, so the scan answers the same.
- **Triggered by:** `docs/e2e/export-photo-size.spec.ts` on `webkit-tablet` (the slide's `data-img-bucket` stays
  unset); `engineering/decisions/2026-11-03-pictures-at-drawn-size.md` has the measurements. A unit test cannot
  catch it: Node is V8.
- **Removable when:** never for code that runs in a browser; JSC's backtracking limit is a design choice.
## A second `--disable-features` switch silently re-enables everything the first one disabled

- **Symptom:** a code package that should draw reports "did not draw this slide: it did not load: code sandbox:
  Timed out after waiting 30000ms", on about one render in two under CPU load and now and then on an idle
  machine. Only when the CLI runs as root (the cloud sandbox), and only with the OS sandbox on.
- **Cause:** Chromium honors only the LAST `--disable-features` (and `--enable-features`) on its command line.
  `launchAsUser` in `lib/core/os-sandbox.js` builds its arguments by hand, puppeteer's `defaultArgs()` then
  `SANDBOX_LAUNCH_ARGS`, so our `--disable-features=Prerender2,…` replaced puppeteer's
  `--disable-features=…,IsolateSandboxedIframes`. With that feature back on, the package's
  `<iframe sandbox="allow-scripts">` runs in a process of its own, and puppeteer 23.11 loses the frame's context
  when the iframe's target attaches before puppeteer has recorded the frame: its `Page.frameAttached` handler
  awaits a promise before it records the frame, and `ws` delivers several messages from one socket read with no
  turn between them, which happens more often under load. Every `frame.evaluate` then waits 30 s for a context
  that lives on another session. `puppeteer.launch` merges the switches itself, so the non-root path was fine.
- **Fix:** `mergeFeatureSwitches` in `lib/core/os-sandbox.js` folds every copy into one switch each.
  Measured with the real launch: the iframe ran out of process on 10 of 10 opens before and 0 of 10 after, and
  `frame.evaluate` hung on 24 of 60 opens under a 12-thread CPU burn before and 0 of 60 after. puppeteer 25.17
  does not lose the context either (0 of 40); the CLI moved to it on 2026-11-13 for its security advisories. The
  merge stays: Chromium still honors only the last `--disable-features`, whatever puppeteer does.
- **Triggered by:** `test/integration/export/code-package-door.test.js` (approved package "must have drawn") and
  the npm-plugin and plugin-fence integration files, which run in the same sandbox;
  `test/unit/core/os-sandbox-feature-switches.test.js` holds the merge.
- **Removable when:** never: any hand-built Chromium command line has to merge its feature switches.

## Chromium 153 serializes `background-position: right 10px bottom 5px` as `calc(100% - 10px) calc(100% - 5px)`

- **Symptom:** the contrast probe (`tools/check-slide-contrast.js` `PROBE`) reads a gradient tile placed with
  the four-value keyword form as absent: white behind text Chromium paints on black.
  `test/integration/invariants/contrast-probe-gradient.test.js` "a 4-value position, inside the tile" fails on
  the sandbox's Chrome 153 and passes on CI's puppeteer Chrome 131.
- **Cause:** the computed `background-position` shorthand keeps the keywords on 131 and writes `calc()` on 153.
  The probe parsed the shorthand's keywords and skipped any `calc(`.
- **Fix:** read the longhands `background-position-x` / `-y`, which are a percent, a length or a `calc()` of the
  two on both builds, and sum the terms.
- **Removable when:** never; read a longhand, not a shorthand's serialization, whenever a build can rewrite it.

## `setContent(…, { waitUntil: 'networkidle0' })` times out on a document that fetches nothing

- **Symptom:** "Navigation timeout of 30000 ms exceeded" from a page built with `setContent`: every run of
  `test/integration/parity/viz-black-render.test.js` on Chromium 153 (the Reading-view page, the second `setContent`
  on one page), and `web-ref-beacon` under load (sixty host pages at once). Swallowed by a `.catch`, it shows up as
  pure time instead: the bench's export tier paid the full 60 s per page on slow runners, and perf-nightly's
  engine-perf job ran past its 45 min limit (runs 50307881866, 50318146841; the head arm took 28 min, not 8).
- **Cause:** `networkidle0` is a quiet period, 500 ms with no connection, so it is a duration that load can stretch,
  and on Chromium 153 a second `setContent` on the same page never reported network idle at all. On Chrome 158 even
  a first `setContent` misses it now and then: 1 page in 6 on an idle 4-core sandbox, every page when pinned to one
  busy core. `networkidle2` misses it too.
- **Fix:** a document with only inline content waits for `load`; one that does fetch waits on the thing it fetches
  (`test/helpers/page-settle.js`, `test/helpers/request-log.js`). A `setContent` page cannot take
  `page-settle.js`'s ledger, which installs through `evaluateOnNewDocument`; follow `load` with the work the page
  still owes, as the bench's `loadInlinePage` does (fonts, then the deferred graph draws).
- **Removable when:** never; `networkidle0` stays a duration.

## On a worker-controlled Studio page, Playwright's Firefox click hangs past its timeout

- **Symptom:** `locator.click: Timeout 15000ms exceeded` on Firefox (the `gecko` project), on a Studio page the
  service worker controls (`serviceWorkers: 'allow'`). The log ends at "performing click action". The button is on
  screen and enabled, and the same spec passes on Chromium. Seen in `studio-export-offline.spec.ts` on the Share
  sheet's buttons: 8 of 10 runs, on `main` and with that PR's fix alike.
- **Cause:** on a controlled page Firefox re-inserts the live preview frame on each write (`docs/src/lib/srcdoc-write.js`),
  and Playwright's Firefox frame tree does not follow a re-inserted frame (the entry above). A pointer action waits on
  that tree and never completes. `locator.focus()` then `Enter`, and `locator.dispatchEvent('click')`, failed in the
  same spec too.
- **Fix:** click from inside the page and wait for the outcome, not the click:
  `await expect(button).toBeEnabled(); await button.evaluate((el) => { setTimeout(() => el.click(), 0); });`, then wait
  on the signal the click produces (a download, a dialog). A button that is drawn twice as a sheet mounts needs its
  mounted copy (the Share rows carry `data-demo`). `studio-warm-offline.spec.ts` uses the keyboard on the editor for
  the same reason.
- **Removable when:** Playwright's Firefox driver follows a re-inserted frame, or the preview stops re-inserting.

## A reload of the Studio on WebKit under load leaves a lazy panel on its loading shell for good

- **Symptom:** after `page.reload()`, a lazy panel (the Library) stays on its inert loading shell and a wait on its
  real content times out (`getByTestId('library-import-input')`). Only on `webkit-phone` under load
  (`--workers=4`): 2 of 120 runs of `docs/e2e/drive-auth.spec.ts`, 2026-12-11. The trace shows the panel's chunk
  answered 200, and several of its static imports never answered at all.
- **Cause:** the reload lands while the previous document's idle warm-up (`studio-warm.ts`, `warmPanels`) is still
  fetching chunks, and WebKit hands those in-flight module fetches to the new document, which then never completes
  them. Two fixes that do not work: a second page in the same context broke the phone's Menu-to-Library path in 10 of
  120 runs, and `waitForLoadState('networkidle')` before the reload never ended on Gecko, whose Studio keeps a
  request open.
- **Fix:** load the Studio again in a new browser context carrying the same storage
  (`browser.newContext({ ...the project's device options, storageState: await context.storageState() })`, routes
  re-attached), which shares no in-flight fetch with the old document. `reopen()` in `docs/e2e/drive-auth.spec.ts`:
  120 of 120 under load afterwards.
- **Removable when:** WebKit stops handing in-flight module fetches across a reload, or the Studio's warm-up gains a
  signal a test can wait on before reloading.

## WebKit scrolls a ProseMirror pane to the page's old selection on `view.focus()`

- **Symptom:** on WebKit only, picking slide 41 of 60 on the Studio's rail left Compose on slides 59 and 60; the
  preview and the rail said 41. The reveal had framed slide 41, then the pane jumped to the end of the deck.
- **Cause:** ProseMirror's `view.focus()` focuses the editor first and writes its own selection to the page after.
  WebKit, on that focus, scrolls the scroller to the selection the page still holds (here the deck's end), even with
  `preventScroll: true`. Chromium and Gecko leave the scroll alone. Measured with a `scrollTop` setter trace on
  webkit-tablet, 2026-12-18: the reveal set 15113, the focus moved it to 22102.
- **Fix:** `focusInPlace` in `ComposeView.tsx` puts the pane's `scrollTop` back after the focus, on every path that
  frames a slide and then focuses (the reveal, the mount). Guard: `docs/e2e/compose-width-anchor.spec.ts` on
  `webkit-tablet` picks slide 41 first.
- **Removable when:** WebKit honors `preventScroll` on a contenteditable whose page selection is elsewhere, or
  ProseMirror writes the selection before it focuses.

## A Studio reload right after a first visit never fires `load` in Safari (the service worker's cache backlog)

- **Symptom:** in a fresh Safari profile, a `/studio/` reload made soon after the first visit (the iOS present probes
  reload right after a 4K photo import) stays on the boot placeholder, and safaridriver's navigation returns 408 after
  its 180 s pageLoad. A later reload, or the same steps in a profile that already cached the site, pass. Intermittent:
  how long the backlog lasts depends on the runner. Playwright's Linux WebKit does not show it.
- **Cause:** `docs/public/sw.js` `put()` listed the whole cache (`cache.keys()`) after every put, to evict stale hashes
  and trim to the cap. A first Studio visit puts about 417 assets, so ~417 listings of a growing cache queued. WebKit
  runs a cache's operations one after another, so the reload's cache-first `caches.match` waited behind all of them.
  Reading the caches in the page right after the import waited 83 s (#4296, harness job 2).
- **Mitigation:** puts share one sweep per cache (`sweep()` / `sweepCache()` in `docs/public/sw.js`); a burst of 400
  puts lists the cache at most three times (`docs/src/lib/sw-version-evict.test.ts`). After the fix, the same read
  after the reload took 597 ms and the fresh-profile arm passed (#4296, harness job 3). Never list a cache per put: a
  cache operation in a fetch handler is paid by every request behind it.
- **Triggered by:** any first visit that caches many assets, then a navigation soon after: the iOS present probes'
  first arm (`docs/scripts/ios-safari/run.mjs`, present-landscape and present-memory).
- **Diagnosing it:** never read Cache Storage before the reload you are testing. The read waits out the same
  backlog, and the reload after it passes for the wrong reason (#4296, harness job 2). A page's resource-timing buffer
  holds 250 entries, and a Studio load fills it, so a "requests still pending" list read from a full buffer means
  nothing. `feybonPresentReceive` raises it, but entries dropped before that stay dropped.
- **Removable when:** never: the sweep is how the worker should batch its housekeeping.
- **Commits:** ba6f001 (fix), c21285f (failure paths).

## A first visit's Studio looks ready on iOS but never hydrates (module fetches queued behind the worker's writes)

- **Symptom:** in a fresh Safari profile, open `/`, then `/studio/` at once (the iOS probes' `studioPage`). The
  pre-paint shell shows the toolbar, the rail and a blurred slide, but the island never hydrates:
  `astro-island[ssr]` is still there after 150 s, with no `feybon-studio-tab-deck`, no marks and no preview frame.
  The chat-storage probe then reports "no feybon-studio-active after 150 s". Seen in about half the CI runs of
  `ios-safari-chat-storage-iphone` (2026-12-20 and 21); never on the warm harness, never in Linux WebKit.
- **Cause (in the iPhone Simulator, 2026-12-21, a red on main's `sw.js` shows the worker in control, the island's
  entry chunk loaded at 2.1 s and its imports each taking 146 to 160 s, run 50783576300; that they waited behind Cache
  Storage writes is inferred from the serializing model and the fix's 9 of 9 green runs, #4425):** `/` registers `sw.js` on `load`; its activate claims `/studio/` while that page is still loading. From
  then on each `/_astro/` and `/playground/v/` module goes through `cacheFirst`, which asked `caches.match` before
  fetching and queued a put after. WebKit runs Cache Storage operations one after another, so each read waited behind
  every earlier put, and a chain of imports paid that queue at every level. #4296 cut the sweeps; the per-put
  writes still sat in front of every cold read.
- **Mitigation:** while a put a cache-first miss started is under way (`coldWrites` in `docs/public/sw.js`), a
  cache-first or stale-while-revalidate request for a URL the cache does not hold goes straight to the network. The
  worker knows what the cache holds (`storedHere`) from one listing of each cache-first cache, started at its first
  cache-first miss and queued ahead of that miss's put (so ahead of every cache-first put; a navigation's or a
  revalidation's put can still be ahead of it), then from each put and each eviction (`forget`). A warm visit
  with no miss never lists (a listing is slow in WebKit). A URL the cache holds is read from it, so
  the zero-hit reload holds (`e2e/pwa.spec.ts`) and a restarted worker does not fetch its warm set again. Offline, or on
  a non-ok answer (an old deploy's chunk the origin now 404s), a request that skipped the cache falls back to it
  (`cachedOr`). That fallback, and a read of a URL the cache holds, can still wait behind queued writes; on a first
  visit that is rare, because the module map asks for each URL once. The order is held by
  `docs/src/lib/sw-cold-reads.test.ts`, against a fake Cache Storage that serializes as WebKit does (one queue for all
  caches: whether WebKit also orders PAGES behind ASSETS is not tested).
- **Triggered by:** any first visit that loads a page while the worker is still caching the one before it.
- **Diagnosing it:** the chat-storage probe's first step prints the page's boot state on a red: `unhydrated`, the
  worker's control, the navigation's timing, whether the island's module loaded, and the slowest `/_astro/` fetches.
  A screenshot of the pre-paint shell looks like a booted Studio; check `unhydrated` before reading anything else.
- **Removable when:** WebKit runs Cache Storage reads beside writes.

## A Studio page opened after another hid never finishes opening its vault on iOS (an unfinished IndexedDB write)

- **Symptom:** on iPhone only, the next Studio page stalls in the vault open. The iOS present-memory probe's 4K
  re-import, for example, sits on the previous deck for 150 s with no toast. The page's marks stop after
  `vault:opfs-dir`, with no `vault:meta`, and no Web Lock is waiting.
- **Cause:** IndexedDB runs a readonly transaction only after every earlier readwrite on the same store has finished,
  from any connection in the origin. The page before had started a readwrite on the vault index's `meta` store as it
  hid: a deck promotion takes `nextSeq`, and `deviceId`'s `metaOnce` writes on a first save. iOS froze that page (often
  into the back-forward cache, `persisted: true`) or tore it down before the write finished. The next page's
  `getMeta('blobBacking')` then waited behind it for good.
- **Mitigation:** a hidden page starts no `meta` write of its own (#4314):
  - `metaOnce` reads first and writes only when the value is missing (`docs/src/lib/vault/idb-index.ts`);
  - `DeckVault` promotes nothing while its page is hidden (`hidden`), and the page's return promotes;
  - Drive sends on return, not on hide (`docs/src/lib/drive-sync/engine.ts` `onVisibility`).

  Never start an IndexedDB readwrite from `visibilitychange` (hidden) or `pagehide`. Do it on the way back, or before.
- **Triggered by:** any write a page starts as it hides; a reload or a second tab opened soon after.
- **Diagnosing it:** to reproduce off the device, use Linux WebKit with a persistent profile. Have a second page hold a
  readwrite on `meta`: chain `onsuccess` back into another request synchronously, not with `setTimeout`, or the
  transaction commits. Use `webkit.launchPersistentContext`, because Playwright's default ephemeral WebKit refuses
  OPFS, so the vault falls back to IndexedDB and the timing differs.
- **Removable when:** never: a frozen page can always hold an unfinished transaction.
- **Commits:** 16e6dd3 (`metaOnce`), 38326ce (hidden pages and Drive), on #4314's branch.

## The Linux desktop app prints a 16:9 deck cropped on A4

- **Symptom:** in Feybon Studio Desktop on Linux, the Print drawer's print (a hidden frame's `window.print()`)
  comes out on A4 or Letter portrait with both sides of every slide cut off, slides run together across pages,
  and dark slides print with a black background and a white corner on page 1.
- **Cause:** WebKitGTK (2.52, 2026-12-13) prints on the paper its GTK print dialog starts with. It ignores CSS
  `@page` size and margin, prints a landscape GTK page setup as blank pages, does not break pages between flex or
  grid items, and paints any CSS-filtered box solid black (the finish's blurred clear layer). Two traps for a fix:
  a `print` signal handler that calls `print()` itself prints the main frame, not the iframe that asked (only the
  default handler prints that frame); and the slide's own 1% (`--_sec-1cqi`) is a pixel stamp for the screen
  box, so a slide resized for paper keeps screen-sized type.
- **Fix:** the Print drawer no longer prints an HTML page in the app. Every layout builds the designed PDF (the
  handout grid, `buildHandoutPdf`) and opens it in the system PDF viewer (`openPdf`), whose own print path
  paginates correctly (owner, 2026-12-15). #4138 first tried a paper hand-off to the GTK dialog with fluid print
  CSS; it printed whole slides but not the designed page, and was removed. To drive the app in this container:
  `cargo install tauri-driver`, `apt-get install webkit2gtk-driver`, then plain WebDriver HTTP on port 4444 with
  `tauri:options.application` set to `/usr/bin/feybon-studio`; click Share sheet items with a WebDriver element
  click and wait until their spinners are gone.
- **Removable when:** WebKitGTK honors `@page` size and pagination in print and prints filters; then an HTML
  print could open the dialog directly again.

## Playwright cannot scroll a pane by finger on mobile WebKit, and one CDP scroll gesture can do nothing

- **Symptom:** an e2e spec that scrolls an editor "as a reader" fails before it asserts anything. On
  `webkit-phone`, `page.mouse.wheel` throws "Mouse wheel is not supported in mobile WebKit". On a fresh
  `tablet-touch` page, `Input.synthesizeScrollGesture` with `gestureSourceType: 'touch'` leaves `scrollTop` at 0,
  while the same gesture as a mouse scrolls.
- **Cause:** Playwright's mobile WebKit has neither a wheel nor DevTools input, so no API makes a real finger
  scroll there. The synthesized touch gesture's first run on a new page did not reach the scroller (measured
  2026-12-18; a second run on the same page did scroll). The cause was not found.
- **Fix:** on Chromium with a touchscreen, drag with raw `Input.dispatchTouchEvent` points, and rest the finger
  with a few repeated `touchMove`s at the end so the drag ends without a fling. On mobile WebKit, dispatch
  `touchstart` and `touchmove` on the scroller and move `scrollTop` by script, and label it emulation: a real
  iPhone's finger scroll stays UNVERIFIED (#23). Both live in `readerScroll`, `docs/e2e/studio-scroll-sync.spec.ts`.
- **Removable when:** Playwright gains touch scrolling for WebKit, or the synthesized gesture is shown to work
  on a fresh page.

## The same screenshot clip shoots a different strip in puppeteer and Playwright after a scroll

- **Symptom:** a pixel test that scrolls an element into view and then shoots a clip around it finds the
  right pixels in WebKit and Firefox (Playwright) and nothing, or the wrong strip, in Chromium (puppeteer).
- **Cause:** puppeteer measures `screenshot({ clip })` from the document's top-left; Playwright measures it from
  the viewport's. Before any scroll the two agree, so the bug shows only on content below the fold.
- **Fix:** read `window.scrollX/Y` with the rect, and add it to the clip on puppeteer only.
  `test/integration/export-nightly/guide-dot.test.js` (`misses(page, documentClip)`) does this.
- **Removable when:** the test drives every engine through one library.

## A visited link never shows its `:visited` color in a headless capture

- **Symptom:** a test or a render opens a page after visiting a link's target, and the link still shows its
  unvisited color. `getComputedStyle(a).color` reports the unvisited color too.
- **Cause:** three causes, each enough on its own (measured 2026-12-19, link-color work on #4345):
  - `getComputedStyle` always reports the unvisited color. This is a browser privacy rule, so only pixels show
    `:visited`.
  - Playwright's default `chromium.launch()` runs the old headless shell, which never paints `:visited`.
  - Chromium partitions visited history by the page the link sits on, so going straight to the target URL
    does not mark a link on another page.
- **Fix:** launch with `channel: 'chromium'` (new headless mode) in a `launchPersistentContext`. Click each link
  from the page under test, `goBack()`, then screenshot and read the pixel colors.
- **Removable when:** Playwright's default headless mode paints `:visited`.

## Two animations that end in one stalled frame fire `animationend` in either order

- **Symptom:** an e2e that asserts one closing node outlives another (a sheet's 400 ms overlay hold
  over its 300 ms box hold) passes alone and fails under 4 workers. A `MutationObserver` sees the
  overlay leave first. WebKit does this often under load; Chromium does it now and then.
- **Cause:** a long main-thread stall makes both animations fall due in one rendering step. The
  engine dispatches both `animationend` events in that step, in an order it chooses, and each
  Radix portal unmounts on its own event. Nothing is drawn between the two, so the user never sees
  the order.
- **Fix:** assert what the user sees: count frames with `requestAnimationFrame` and check that the
  overlay never leaves in an earlier frame than the box (`docs/e2e/sheet-reversal.spec.ts`, "a
  closing sheet stays until its slide ends"). Prove the check can fail by shortening the overlay's
  hold below the box's. Seen on #4379, 2026-12-20.
- **Removable when:** never; it follows from how browsers batch animation events.

## A faint gradient bands on a real laptop but every sandbox render is smooth

- **Symptom:** a soft finish glow shows rings on a Windows laptop (Firefox or Chrome, GPU drawing) and in
  Present, yet every headless capture of the same slide looks smooth.
- **Cause:** headless Chromium draws in software and dithers gradients; the GPU paths on a real machine do
  not, so a glow spanning about 30 of 256 shades rounds into wide steps. Two fixes that look obvious fail:
  a grain layer drawn over the gradient (layers blend into an 8-bit target one at a time, so the steps are
  already there), and a picture with a 2×2 dither pattern (a scaled or half-pixel-off redraw, which Present
  does, averages the pattern back to the undithered value).
- **Fix:** draw the glow as a picture with random grain (lib/runtime/glow-bake.mjs), and judge banding only
  on the real device or with a model of the redraw, never from a headless screenshot.
  `engineering/decisions/2026-12-21-finish-banding.md`. Seen on #4437, 2026-12-22.
- **Removable when:** headless Chromium stops dithering gradients, or GPU paths start.

## Engine CSS cannot select attributes on the preview page's `<html>`

- **Symptom:** a rule such as `:root[data-feybon-live-media] …` in engine CSS never matches in the Studio
  preview, though the attribute is on `<html>`.
- **Cause:** the preview's CSS packer rewrites `:root` to mean the slide, so the selector asks the slide for
  an attribute only `<html>` carries.
- **Fix:** gate in the runtime, which can read `document.documentElement`, and mark the slide instead
  (the glow bake sets `data-glow-baked` on the finish layer). Seen on #4437, 2026-12-21.
- **Removable when:** the packer stops rewriting `:root`.

## Playwright WebKit's tap reaches a link inside a `pointer-events-none` preview frame; a real iPhone's does not

- **Symptom:** a touch e2e on `webkit-phone` or `webkit-tablet` taps a link on the Studio preview or Present slide
  and the link's own click runs, inside the frame. The box around the frame is `pointer-events-none`, so on a real
  iPhone, and on Chromium with a touchscreen, the tap reaches the pane under it and never the frame (#4533).
- **Cause:** Playwright's WebKit delivers `touchscreen.tap` to the frame's element under the point and does not
  apply the parent's `pointer-events: none` to it (seen while building #4533, December 2026). Not seen on a real device.
- **Fix:** handle a link tap on both paths so they reach the same result: the pane hit-tests the tap
  (`docs/src/playground/link-press.ts`), and the frame's guard (`lib/core/frame-agents.mjs` `linkGuardAgent`) asks
  the page for the same bubble, held to one rule by `tapShowsAddress` and its 32-case table in
  `test/unit/core/link-open.test.js`. Assert the result (the bubble, nothing opened before Open), never which path
  took the tap. A WebKit pass then still says nothing about the iPhone's own path: that stays UNVERIFIED (#23).
- **Removable when:** Playwright's WebKit honors a parent's `pointer-events: none` for a tap into a frame.
