# Gotchas — Memory profiling (perf-torture / CDP)

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## A CDP/DevTools memory profile shows a "leak" that vanishes off-inspector

- **Symptom** — `perf-torture` (or any HeapProfiler-based measure) reports a rising
  retained heap — often realm scaffolding (`NativeContext` / `FunctionTemplateInfo`)
  — that a real user's browser never actually accumulates. (The Playground
  light/dark toggle read **361 KB/lap** this way; the truth was ~16 KB/toggle.)
- **Cause** — the verdict trends `JSHeapUsedSize` after `HeapProfiler.collectGarbage`,
  a V8 GC that does **not** force Blink's detached-context disposal. A detached iframe
  REALM stays counted across the CDP GC even though a real idle GC reclaims it. The
  retainer walk bottoming out at native `V8PerContextData` / `gin::ContextHolder`
  Global handles does **not** distinguish "pinned forever" from "detached, awaiting
  reclamation." Tell: retainedHeap RISING while `documents`/`frames` are flat.
- **Mitigation** — re-measure WITHOUT a heap client:
  `performance.measureUserAgentSpecificMemory()` (own GC; needs COOP:same-origin +
  COEP:credentialless → `crossOriginIsolated`). baseline → drive N× → measure →
  idle ~30 s → measure; recovers on idle ⇒ reclaimable, not a leak. perf-torture flags
  realm-class growth `⚠ … UNCONFIRMED` and points here (`tools/perf-torture/README.md`
  §Limits; the realm-class gate in `engine.mjs` `realmClassGrowth`).
- **Triggered by** — any theme/mode change or navigation that rewrites an iframe
  `srcdoc` (mints a fresh realm), measured under CDP.
- **Removable when** — never; it's inherent to HeapProfiler vs. real GC. Confirm off-CDP.
- **Commits** — `3d59f1dc` (retraction), `af37dd64` (gate). Deep dive:
  `engineering/decisions/2026-07-20-playground-theme-toggle-not-a-leak.md`.

## A heap retainer walk names `<DevTools console>` / `ScriptStateProtectingContext` as the holder

- **Symptom** — `--retainers` (or a DevTools retainer path) reports the holder of a
  leaked object as `<DevTools console>` or `blink::ScriptStateProtectingContext`, not
  an app structure — so you can't name the real culprit.
- **Cause** — the inspector retains console-logged / `evaluate`-returned references, so
  a nearest-GC-root BFS lands on the inspector's own refs when they outrank the real
  app holder. The retainer graph is inspector-contaminated for *naming*.
- **Mitigation** — use the right tool for the leak class. For a LISTENER leak, don't
  walk the heap: patch `EventTarget.prototype.add/removeEventListener` via
  `page.evaluateOnNewDocument`, tally net `(type @ target)` + first add-site, drive the
  cycle, report net-positive keys. (Magnitude caveat: add-*calls* over-count vs. live
  listeners — the browser dedups identical, transient targets GC; trust the
  `JSEventListeners` counter for size.)
- **Triggered by** — any Puppeteer/CDP-driven heap-snapshot retainer walk.
- **Removable when** — never while measuring through an attached inspector.
- **Commits** — `6a6b8c28`. Deep dive:
  `engineering/decisions/2026-07-21-studio-compose-listener-leak.md`.

## perf-torture says `RISING` but memory isn't leaking (JIT warmup)

- **Symptom** — a cycle's `retainedHeap`/`peakHeap`/`heapTotal` reads `RISING` at low
  `--k`, but it's not a real leak.
- **Cause** — V8 JIT warmup: the growers are `code:system/*`
  (`FeedbackVector` / `BytecodeArray` / `TrustedByteArray` / instruction streams),
  which accumulate as hot paths tier up and then plateau.
- **Mitigation** — confirm at `--k 40`: a warmup's Sen slope **decays** (often goes
  negative) vs. k=15 → plateau, not a leak. Trust the non-`code` signals
  (`JSEventListeners`, `nodes`) judged against the flat idle control, not the raw heap.
- **Triggered by** — any short (`--k ≤ ~15`) run over a JIT-heavy path (editor toggles,
  full re-renders).
- **Removable when** — never; inherent to short-run heap measurement.
- **Commits** — `6a6b8c28`. Example:
  `engineering/decisions/2026-07-21-studio-compose-listener-leak.md` (compose/insert).

## WebKit's memory keeps rising as a grid recycles iframes, with nothing on the page

- **Symptom** — a windowed grid of preview iframes is doing its job (few frames alive,
  the count flat), and resident memory still climbs the longer you browse. On iOS the tab
  is eventually discarded and reloads. Chromium shows none of it.
- **Cause** — WebKit does not reclaim a torn-down iframe document. Measured in isolation,
  five cycles of "create 16 engine frames, destroy them all, idle 12s", each reading taken
  with ZERO frames alive: Chromium 170 → 86 → 87 → 79 → 78 MB (flat), WebKit 149 → 230 →
  282 → 401 → 442 MB (monotone). The cost is per document ever CREATED, so a window that
  recycles harder pays MORE, and no budget can help.
- **Mitigation** — stop destroying documents. Hold a fixed pool of frames and re-point
  them: `docs/src/components/studio/preview-pool.tsx`. Re-pointing is nearly free because
  `single-slide-render.ts`'s render signature excludes the markdown, so the same iframe and
  realm are patched (WebKit over five swap rounds: recreate 175 → 603, re-point 197 → 213).
  Throttle the re-points — one arriving while the previous write is in flight falls through
  to a full `srcdoc` write and mints the realm you were avoiding.
- **Triggered by** — any grid that mounts and unmounts preview iframes as you scroll.
- **Removable when** — WebKit reclaims detached documents. Not a bug we can fix.
- **Commits** — deep dive:
  `engineering/decisions/2026-09-13-gallery-preview-memory.md` §4c.

## A 4K slide frame costs memory at its own size, not its on-screen size (WebKit)

- **Symptom** — Present on a `size: 4k` deck reloads the iPhone tab, at once on Play with captions and Guide on.
  Chromium shows a fraction of the cost, and Linux WebKit never reaches a limit.
- **Cause** — a slide frame is laid out at the slide's own box (3840x2160) and shrunk with `transform: scale()`
  (`single-slide-render.ts` `scaleFrame`). Drawing the frame flat costs about what an HD frame does. But WebKit gives
  anything COMPOSITED inside or on that frame (an opacity animation, `will-change`, the frame's own fade) a buffer sized
  by the frame's own box times the screen's pixel density squared. Measured in Playwright WebKit (WPE, `launchServer`
  and its own child processes, a 393 CSS px wide page at DPR 3, one iframe scaled to fit), two runs each: one
  `will-change: opacity` element (30% x 30% of the slide) inside a 3840x2160 frame **+1,142 / +1,152 MB**, inside a
  1280x720 frame **+141 / +148 MB**; the same frame with nothing composited +11 to +16 MB either way (checker, PR #3304,
  `.scratch/mem/m.js`). An earlier entry here said +123 MB at 4K and about 0 at HD; its element size was not recorded
  and the figure did not reproduce. An opacity animation on the iframe element +40 MB; the same animation on a
  display-sized wrapper 0. WPE does not accelerate opacity transitions INSIDE a frame and iOS does, so `will-change` is
  WPE's stand-in for an iOS fade. `zoom` on the iframe element instead of `transform` is no fix: WebKit lays the child
  out in a 393px viewport and the frame keeps its 3840px box in the page, unlike Chromium and Firefox.
  **Sharpness does not follow the box.** An HD layout drawn at 3x density matched a native 4K layout at 3840 px: the
  same text and icons, with line weight the only difference (fixed-px rules, 2026-11-20). So the canvas only has to be
  as big as the pixels the screen shows.
- **Mitigation** — two layers. (1) Lay a 4K deck out on HD wherever the screen shows the slide at 2,560 device px or
  fewer across: `lib/core/screen-canvas.mjs` `screenCanvas`, applied by `single-slide-render.ts` (the `size:` line
  rewritten with `withSize`, re-rendered when a resize crosses the line) and by the exported player (`lpCanvas` in
  `lib/export/player-core.mjs`, which switches the box and the slide's `--_sec-1cqi` together). A 4K display presenting
  full screen keeps 4K. This is the fix that holds against content: author CSS and future layouts can still make
  layers, and at HD each costs about an eighth. (2) Keep compositing out of slide frames anyway: the frame fades through
  its display-sized slot (`frameSlot`, `fadeInSlot`) with its own opacity set in one step; Present hides the editor's
  preview (`display: none`, StudioShell `presentOpen`); Guide steps its dims' opacity in script; the Underpainting brush
  carries no standing `will-change`. `docs/e2e/present-frame-memory.spec.ts` and `player-screen-canvas.spec.ts` hold
  them. Measure WebKit memory per browser (`launchServer` and its child processes), never with a machine-wide `pgrep`:
  another session's WebKit swings a sum by hundreds of MB. There is no memory signal to detect instead: iOS Safari has
  no `navigator.deviceMemory`, `performance.memory` or `measureUserAgentSpecificMemory`.
- **Triggered by** — anything animated or `will-change` inside a slide document, or on the slide's iframe, on a deck
  larger than the screen.
- **Removable when** — WebKit sizes a transformed subframe's layers by their on-screen size.
- **Commits** — PR #3304 (2026-11-20).

## Moving a rendered iframe in the DOM blanks it

- **Symptom** — a preview iframe that was painting goes blank (and re-renders from cold)
  after code that only re-parents it — a tile moving between containers, a list
  re-ordering, a portal.
- **Cause** — per the HTML spec, removing an iframe from a document discards its nested
  browsing context; re-inserting it loads the source again. There is no "move" that
  preserves the document.
- **Mitigation** — never reparent a live preview. Keep the frame in one container and
  REPOSITION it (absolute offsets inside the scroll content), which is why the pool's
  frames live in a layer rather than inside the tiles they show.
- **Triggered by** — `appendChild` / `insertBefore` / React re-keying a subtree that
  contains a live iframe.
- **Removable when** — never; it is the specified behavior.
- **Commits** — `engineering/decisions/2026-09-13-gallery-preview-memory.md` §4c.

## Memory grows with every edit, held by a `useCallback` or by a short slice of the deck

- **Symptom** — the JavaScript heap climbs by about the deck's size, or more, for each edit and never comes back. A heap
  snapshot shows many past texts of the deck, and the walk from one of them passes `closure ← Context ← closure ← Context`
  many times over, or ends in a `sliced string`.
- **Cause** — three ways to keep the past, all found in the Studio (#4609):
  1. **Two remembered callbacks that change at different moments.** A closure keeps every value that ANY closure of the
     same render reads, not only its own. If `a` changes with the text and `b` when lint lands, `a` keeps the render that
     holds the last `b`, which keeps the render that holds the `a` before it, without end. Correct dependency lists do not
     help.
  2. **One promise that never settles, shared.** Each `.then` on it stays as long as the promise does, with all it holds.
  3. **`text.slice(…)` kept in a cache or a history.** From 13 characters up, V8 keeps the whole string behind the slice.
     A map keyed by slide text does the same (#4687): use `slideMemo` (`docs/src/lib/slide-memo.ts`), which keeps the last
     deck only.
- **Mitigation** — (1) make one of the two hold nothing: a plain function when nothing memoized receives it, a function made
  outside the render function from the values it needs (`posterKeys`, StudioMap.tsx), or a stable callback that reads a ref.
  (2) Make a new promise each time. (3) `structuredClone` the slice before you keep it (`unsliced`, `lib/filo/patch.ts`).
  A Yjs doc keeps the string you insert too, so copy that as well (`applyLineDiff`, `lib/vault/deck-doc.ts`).
  `docs/e2e/studio-edit-memory.spec.ts` counts the whole decks in the heap after 24 more edits; add a case there for a new
  surface that stays open while the author types. A leak in kept slices needs a unit test with `heapHeld`
  (`lib/heap-held.test-helper.ts`): that spec types single letters, too short to show it in undo, and its fixture keeps
  decks in localStorage, so the vault does not run.
  When you write that unit test, count in whole decks and expect up to one: V8 keeps the last text a regular expression
  read. Node holds a string from `Buffer#toString` outside the heap from 1 MB up, so a bigger one proves nothing.
- **Triggered by** — `useCallback`s with different dependencies in one React view that stays mounted while the deck changes.
- **Removable when** — never; it is how closures and V8 strings work.
- **Commits** — PR #4658 (issue #4609), PR #4714 (issue #4687).
