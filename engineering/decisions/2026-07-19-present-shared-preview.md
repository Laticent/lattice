---
status: shipped
summary: >
  Present mode rendered its own second DeckPreview iframe, so opening Present paid a cold
  srcdoc WRITE (~637ms local / ~2340ms on a slow phone) before the first slide showed
  (navigation was already a ~2ms patch — only OPEN was slow). Eliminated the second iframe:
  ONE hoisted DeckPreview lives at the studio root in a position:fixed host, positioned
  ("portal-by-positioning", never reparented — moving an iframe reloads it) into whichever
  SLOT is active — the editor pane's slot, or Present's slot when open. Opening Present from
  compose is now a warm PATCH/no-op (0 renders). A first "prewarm the second iframe" attempt
  was KILLED by an adversarial trio (second ~560KB palette iframe resident all session; theme-
  audition double-writes; invisible Anima loops) and dropped. The reshape's own trio confirmed
  the core sound (independently reproduced: open = 0 writes, exactly one iframe.live, nav still
  patches, editor flow unregressed, 818 tests) and caught two seam defects — both fixed:
  a Fabricate-exit that discarded unsaved fabrication work, and a snapshot-capture that could
  stamp a present-lens slide as an editor slide.
---

# Present — share ONE warm preview iframe with the editor

**Date:** 2026-07-19 · **Status:** shipped
**Trigger:** on-device (`lattice.style`) the Present HUD showed a red TOTAL/FRAME REBUILD
(~2340ms) on opening Present, while the rest of the app was sub-second (the cold-load program,
`2026-07-19-preview-bundle-hljs-common.md` + `2026-07-19-defer-editor-hydration.md`).

## Root cause
`PresentOverlay` rendered its OWN `DeckPreview` (a second engine iframe), so opening Present
mounted it fresh → a cold `srcdoc` write (parse the 563KB palette CSS + boot the runtime in a
new iframe): ~637ms local, ~2340ms on the device. Navigation was already a ~2ms patch — only
the *open* was slow. The Studio already had a warm preview iframe (the editor's inline one);
Present spun up a redundant second.

## The rejected first attempt (prewarm) — recorded so it's not re-tried
"Prewarm the second iframe" (render it hidden after idle so open is instant) was implemented,
then KILLED by the adversarial trio: a second always-mounted `DeckPreview` holds a second
~560KB palette iframe resident all session (memory on the exact low-end phone this targets);
theme/palette/mode/finish edits drove a hidden *uncoalesced* background WRITE (doubling a hot
Studio interaction); and an Anima `scene` on the warmed slide played its rAF loop invisibly
behind the editor. The reshape avoids all three by construction — there is no second iframe.

## The reshape: one hoisted shared preview
Because relocating an `<iframe>` in the DOM RELOADS it, the shared iframe host NEVER moves in
the tree. It is a `position:fixed` sibling of the studio root, repositioned to overlay whichever
SLOT is active ("portal-by-positioning"):

- **`use-shared-preview-slot.ts`** (new controller): measures the active slot's
  `getBoundingClientRect` and writes `top/left/width/height/visibility` to the host; re-measures
  via `ResizeObserver` (slot + root) + window resize + capture-phase scroll, rAF-debounced (so it
  can't double-fit against `scaleFrame`'s own observer); synchronous pre-paint first placement on
  every slot switch; suspends during split-drag; explicit hide-when-parked (Fabricate / mobile
  edit pane / collapsed); a dev-only assertion warns if a transformed/`contain` ancestor ever
  appears (that would break `position:fixed` — Crux A).
- **StudioShell** hoists the ONE `DeckPreview` at the studio root (always mounted → warm in every
  path incl. Fabricate); the editor pane renders an empty `editorSlotRef`; Present publishes its
  current slide upward (`onPresentSlide` → `presentPreview`), and the host's `sample` is
  `presentOpen ? present slide : editor slide`. **`mermaid` is unified** to `hasMermaid(shown slide)`
  for both surfaces (the old Present hardcoded `mermaid={false}`, which under one shared iframe
  would flip the frame signature and force a write on open). Palette/theme/mode/extraCss were
  already identical across both.
- **PresentOverlay** renders an empty `slotRef` + its chrome as three layered `fixed` siblings
  (backdrop z-100 · shared host z-101 · chrome z-102 `pointer-events-none` with per-control
  `pointer-events-auto` and a transparent slide region so taps reach the host). Present's `idx`
  lazy-inits to `startIndex` to kill a one-frame slide-0 flash.

**Why no write on open:** the frame signature (`single-slide-render.ts` — palette|mode|geom|mermaid|
extraCss|extraTheme) is invariant across the editor→Present switch: same slide (`startIndex =
activeFullIndex`), unified mermaid, same palette props, and **geom is the engine's intrinsic slide
box, not the slot size** — the slot-size difference is absorbed by `scaleFrame`'s CSS transform.
So the render either no-ops or patches (~2ms). Closing reverts sample + retargets the controller
to the editor slot → a re-fit, not a write.

## Adversarial trio on the reshape diff (HARD RULE #25) — core sound, two seam fixes
Red team + Munger inversion + independent checker, on the actual diff. **Core independently
reproduced** (real `docs/dist`, 4× CPU): open Present = **0 renders** (byte-identical), exactly
one `iframe.live` on open/nav/close, navigation all patches, editor mode-flip write intact
(~512ms), lint+typecheck clean, **818 unit tests pass**. Two defects in the seams the reshape
added — **both fixed and re-verified**:

1. **Fabricate-exit → data loss (MUST-FIX, fixed).** An earlier `openPresent` did
   `setView('compose')` to force a *global* iframe count of 1, which unmounted `<Fabricate>` and
   discarded its unsaved in-progress work (layout CSS, AI-generated drafts, palette edits — all
   in un-persisted `useState`); Escape landed in compose, not back in Fabricate. Root cause: the
   "exactly one `iframe.live`" acceptance metric was mis-specified — the real invariant is one
   warm *deck* preview (the shared host), which holds regardless of Fabricate's separate specimen
   iframes, and Present's z-100 backdrop covers Fabricate anyway. Fix: `openPresent` just opens;
   Present overlays Fabricate and Escape returns to it with state intact. Verified: Fabricate
   stays mounted under Present and is visible again on close.
2. **Snapshot-capture pollution (fixed).** `captureLastSlide` was re-pointed to the shared host
   but still stamps the *editor's* slide index; firing on `pagehide`/`visibilitychange` while
   presenting would bake a present-lens slide into the editor's boot snapshot. Fix: a
   `presentOpenRef` guard — skip capture while Present is open.

## Verification (real built `docs/dist`, 4× CPU) — and the honest tradeoff
- **Open Present from compose (the common path): 0 writes, exactly 1 `iframe.live`.** ✓
- **Navigation: patches only.** Close: no write, reverts to the editor slide. ✓
- **Fabricate: stays mounted under Present; Escape returns to it** (data-loss fix). ✓
- **Open Present *from Fabricate*: ~2 writes**, not 0 — because keeping Fabricate mounted means
  Present opens with Fabricate's *live-editing* palette context, which differs from the parked frame,
  so the shared preview reconciles. This is an accepted tradeoff: the common compose-open is warm
  (the win), open-from-Fabricate is a rare ⌘K path, and even there it's far better than the old
  cold-write-*every*-open — and it costs no data. Data integrity over shaving a rare-path write.
- Gates: lint + typecheck clean; 818 studio/DeckPreview unit tests pass.

**UNVERIFIED (HARD RULE #23):** real-device wall-clock of the Present-open on iOS; real
touch/gesture swipe over the slide (pointer-events layering is correct by construction and matches
the prior same-origin-iframe contract, but not exercised on a touch device). Wants an on-device look.

## Post-merge-candidate seam fix — parked host must hide with `opacity`, not `visibility`
Caught on the PR's preview deploy (not the harness): `preview → Present → exit → edit` left the
slide **painting over the code editor** (you could see the slide but type through it into the
Markdown). Root cause is a CSS-cascade footgun the reshape introduced. The controller parked the
shared host with `visibility:hidden`, but the live engine iframe sets its **own** inline
`visibility:visible` (single-slide-render's about:blank white-flash gate) — and a descendant's
explicit `visibility:visible` **overrides** an ancestor's `visibility:hidden` (per CSS), so the
iframe kept painting; the host's `pointer-events:none` is why taps fell *through* to the editor.
The harness masked it by asserting on the *host's* computed visibility (`hidden` ✓) instead of the
*iframe's* effective paint. Fix: park with `opacity:0` (multiplies down the subtree, a child
**cannot** override it) alongside the existing `visibility:hidden`; `opacity` — unlike
`display:none` — preserves layout, so the frame stays full-size and warm and the mobile edit-pane's
per-keystroke renders keep hitting a real box, exactly as the reshape was verified. This was a live
bug on **every** parked surface (mobile edit pane, Fabricate, desktop collapsed-preview), not just
the Present round-trip. **Verified** (real built `docs/dist`, puppeteer): the iframe's effective
opacity is **0** when parked (mobile edit pane AND desktop collapsed-preview) and **1** when active
(start / Present / Write); a mobile edit-pane screenshot shows only Markdown, no slide bleed; 87
DeckPreview/Studio/Present unit tests pass; lint + typecheck clean.

### Adversarial trio on the fix (HARD RULE #25) — confirmed correct, one residual closed
Red team + Munger inversion + independent checker, each driving the real built Studio. **Core
confirmed sound**: red team couldn't break it across 7 surfaces (incl. the React-clobber test — a
constant `opacity:0` in the JSX means React's diff skips it on re-render, so the controller's
imperative `1` survives); the checker independently reproduced every claim (effective opacity 0
parked / 1 active, mechanism line-verified in `single-slide-render.ts`, 87 tests, `build:check` +
typecheck clean, no dist drift); Munger confirmed `opacity:0` is the most-robust mechanism and that
the two alternatives are each ruled out by a real constraint — `display:none` zeroes `host.clientWidth`
so `scaleFrame` fits against a 0-box (corrupts the warm frame), and `content-visibility` establishes
`contain`, which breaks the `position:fixed`-fills-viewport invariant (Crux A). **Two lenses
converged on one residual, now fixed**: the parked host set `opacity:0` but React kept
`pointer-events:auto` whenever `presentOpen` — so in the withheld-lens Present state (`presentOpen`
true but `presentActive` false → the host parks) an INVISIBLE host could still capture clicks over
Present's "unavailable" card (a pre-existing pointer-swallow the opacity fix otherwise *improved* by
hiding the bleed, not a regression). Closed by making the controller the sole owner of
`pointer-events`: `none` whenever parked, `auto` only for the live Present slot, `none` for the
editor slot (click-through by design). The host's React `pointerEvents` is now a clobber-safe
constant `'none'`, matching how `opacity`/`visibility` are already handled.

## Follow-ups (logged, #18)
- The positioning controller re-measures on slot/root *size* + scroll, not pure *position* shifts
  between switch boundaries — a narrow residual (Crux A bars transform-based ancestor motion; most
  pane toggles change the slot's own size). Low risk; noted.
- Open-from-Fabricate's reconcile write could be eliminated by pre-syncing the parked frame to
  Present's palette, but it's a rare path and not worth the coupling.
- **A parked preview iframe stays in the accessibility tree and tab order** (trio finding). A loaded
  `iframe.live` re-asserts its own `visibility:visible`, so the host's `visibility:hidden` can't pull
  it out of the a11y tree or focus order — Tab from the editor can land on a parked "Live deck
  preview" frame. This PRE-DATES the reshape (the second Present iframe had the same property) and is
  off the path of the opacity fix (#18), so it's logged, not fixed here. The clean fix is to gate the
  child iframe's own `visibility` / `aria-hidden` / `tabindex` when its host parks (couples the
  controller across the iframe boundary — deferred). Low severity: a duplicate of already-visible
  content, no data risk.
## Update 2026-12-20: links open in Present

Present's slide was a poster: its card stayed `pointer-events-none` so taps fell through to the gesture layer, and
in-slide links did nothing there "by design". The owner reversed that half: "go with C3, yes to links in Present"
(2026-12-20, confirmed through the command center). The card stays `pointer-events-none` and the gesture layer keeps
every swipe and pinch; it now also hit-tests a tap into the frame and opens a link by #4352's rule, and a link tap does
not toggle the controls. The video-bridge lightbox still does not fire in Present. Record and measurements:
[2026-12-20-preview-link-taps.md](./2026-12-20-preview-link-taps.md).
