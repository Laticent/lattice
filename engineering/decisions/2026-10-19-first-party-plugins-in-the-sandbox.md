---
status: in-progress
summary: >
  Math, Mermaid and function-plot draw behind a wall for every CLI export, with byte-identical output and no extra
  browser: KaTeX in QuickJS-in-WebAssembly in the CLI's own process, function-plot in an isolated context of the
  export's own browser, Mermaid in the locked page. D-A closed itself (the wall is synchronous, so the library API uses
  it too); the live previews will use the code door's existing frame pool (D-B, owner 2026-10-20).
---

# First-party plugins in the sandbox: math, Mermaid and function-plot (2026-10-19)

## 1. The answer

The owner's rule is that a plugin renders in the sandbox and the host sanitizes what it returns, with no first-party
exception. This comes from the threat-model note `2026-10-16-npm-plugin-threat-model.md` §6: rows 3 and 4, and decisions 14 to 16. The
owner's second rule (2026-10-20) is speed: **starting a browser to get there is not allowed.** For the CLI both now
hold. Every first-party library that draws from an author's text runs behind a wall, and what it returns is checked or
sanitized before it reaches an export:

| Plugin | Before | CLI now | The wall |
|---|---|---|---|
| math | KaTeX inside the CLI's own Node process | KaTeX in QuickJS, compiled to WebAssembly, in the same process (`lib/core/katex-wall.js`) | WebAssembly: nothing but its own memory; 128 MB, 5 s, 256 KB of stack |
| function-plot | `function-plot.js` inside the page that holds the whole deck, for the PDF, PNG, PPTX, `--player` and `--read` | a locked page in a fresh context of the export's own browser (`lib/export/locked-figures.js`); the capture page loads no copy. The plain `.html` keeps the library and its zoom (decision 16) | a synthetic origin, every other request refused, a strict CSP, no network |
| Mermaid | `mermaid.min.js` on a `file:` page with `--no-sandbox` | the locked page (`lib/plugins/mermaid/shared/render-worker.js`), in the bake's own browser, which `main` starts too (no added launch; `followups.d/2800-p3-mermaid-bake-one-browser.md`) | the same, plus Chromium's OS sandbox where the machine allows it |

Every export the change touches is byte-identical to the one before it, so there was nothing for the owner to sign
off. The live previews (decision 15) are not moved yet; that is §5.

## 2. Why the first cut was replaced

The first cut (2026-10-19) ran KaTeX and function-plot in the code sandbox's own browser, launched for the purpose. It
was secure and byte-identical, and it cost a browser: +1.3 s on every math deck and +0.8 s on every export with a plot
(`math-form-frame.md` went from 3.1 s to 4.4 s). The owner's answer was that a browser start is not an acceptable price
(2026-10-20), so the question became whether Node could be fast and secure on its own. Measured, for 80 formulas:

| How KaTeX runs | Time | A wall? |
|---|---|---|
| in-process (`main`) | 75–140 ms | none |
| a Node worker thread | 150–220 ms | no: it can be killed on a timeout, and reaches what Node reaches |
| **QuickJS in WebAssembly** | **~250–300 ms**, ~125 ms of it loading once per process | **yes** |
| the locked browser page | ~1,300 ms | yes |

Mermaid and function-plot need a real layout engine to measure text, so they stay in a browser, but no longer one of
their own: the export already starts one to take its picture.

## 3. How each one works

**math.** `math.render.js` requires `lib/core/katex-wall.js` where it required KaTeX, and nothing else in the engine
changed. The wall loads synchronously (`new WebAssembly.Module` and `Instance` handed to emscripten's
`instantiateWasm`; quickjs-emscripten 0.31.0, the last release whose factory can finish without an `await`), so the
library API's `render()` stays synchronous and needs no fallback. Three limits:

- **memory:** the build imports its WebAssembly memory, so the instance gets one with a hard 128 MB maximum. QuickJS's
  own `setMemoryLimit` cannot be the limit: this build has no `malloc_usable_size`, so it counts nothing (2 GB of
  strings went through a 64 MB setting). Memory bombs stop in under 0.6 s; a 70×70 matrix still typesets.
- **time:** QuickJS's interrupt handler stops a formula after 5 s, and the result is read under the same deadline, by
  `getString` and `getProp` only: `dump` would run getters and `toJSON` inside the wall with no deadline.
- **stack:** QuickJS's own, 256 KB, so runaway recursion fails inside. Node's own stack is the tighter bound for a
  formula: one nested about 100 deep overflows it at 1 MB as at 256 KB, surfaces as a `RangeError` from the
  WebAssembly, and is caught like any failure.

A formula that hits one, or fails inside in any other way, shows its source, and the whole WebAssembly instance is
dropped and rebuilt (~125 ms) before the next, because QuickJS asserts when a runtime that hit a limit is freed piece by
piece.

**Where the wall differs from KaTeX in Node.** Only past those limits: a formula nested ~100 deep, or one that takes
more than 5 s inside the wall (a 100×100 matrix; the wall typesets ~10× slower than Node on heavy formulas, so a
50×50 matrix takes ~2.4 s). KaTeX in Node typesets those; the wall shows their source.

**The output check, not a re-spelling.** parse5 (the spec parser a browser's parse agrees with) reads each result, and
every node must be on `KATEX_VOCABULARY`: the tags, attributes and style properties KaTeX's own source emits with
`trust` off. KaTeX nests MathML inside `<mi>` and `<mo>` (`\bmod`, `\coloneqq`, `\stackrel`), which the HTML parser
files in the HTML namespace, so those MathML names are accepted there too, as the inert unknown elements they are;
refusing them sent such a formula to the full sanitizer, which deleted its accessible copy (the checker found it).
A sweep of every command name in KaTeX's source, in seven argument shapes, both display modes and all three output
modes (43,170 typesets) is refused nowhere. `href`, `src` and the elements that carry them are not on it. A result that passes keeps its bytes, so
exports do not move; one that does not goes through the full slide sanitizer (DOMPurify on jsdom), loaded only then,
because jsdom alone costs ~0.75 s.

**function-plot.** `lattice.js` serves the capture page a copy of the export without the library (`capturePageOf`), and
the plugin's hydrator is marked `drawnByHost`, so its placeholders wait. The export opens a plotter in a fresh context of
its own browser while the capture page loads (`openPlotter`), so the setup is off the critical path. `awaitPluginFigures`
then:

1. reads each placeholder's config and drawn size;
2. draws every plot in the locked page by running the plugin's own `hydrate` on placeholders rebuilt in the same order,
   at the capture page's pixel ratio, so the seeded ids and d3's half-pixel offsets come out the same;
3. writes each drawing back through `WRITE`, which sanitizes it with the slide sanitizer as it inserts it. The sanitizer
   runs in the capture page (`SANITIZER`: DOMPurify in a closure, one global function), where DOMPurify parses into an
   inert document of its own; a separate sanitizer page cost a renderer process and ~150 ms.

What the one-browser rule gave up: the capture browser launches with `--no-sandbox` on every platform, so the plots'
locked page no longer has Chromium's OS sandbox under it, where the first cut's own browser did on macOS, Windows and
an unprivileged Linux. It keeps every other wall, and it is more confined than `main`, where function-plot drew inside
the capture page itself. `followups.d/2800-p2-capture-browser-os-sandbox.md` gives the whole capture browser that layer.

**The sanitizer, kept byte-exact.** For Mermaid, `sanitizeKeeping` (`lib/packages/code-door-worker.js`) keeps the
drawing's own bytes only when the same markup, parsed in that page, serializes to exactly what the sanitizer returned.


### 3.x The manifest `draw` section: a plugin chooses the frame (owner decision, 2026-10-21)

The owner asked whether every plugin is handled the same and whether a future plugin can choose the sandboxed draw frame, and ruled that this could not wait for a follow-up. The frame was wired to Mermaid and function-plot by name in about ten files. It is now driven by the manifest. In-tree plugins only (a zip or npm plugin cannot declare `draw`; `lib/plugins/resolve.js` `checkDraw` checks it for the build, and `refusePluginCode` in `lib/packages/code-shape.mjs` refuses it on a zip).

```json
"draw": { "frame": { "library": "inline" | "esm", "unsafeEval": false, "usesHydrate": false, "preload": [] }, "host": false, "shim": false }
```

| Role file | What it is | Runs in |
|---|---|---|
| `<name>.draw-frame.js` | `draw(job, env)`; self-contained text, hashed into the frame's script | the sandboxed frame |
| `<name>.draw-host.mjs` | `prepare(job, env)` before the frame (fonts) and `finish(raw, env)` after it (sanitizer profile); default is the slide sanitizer | the page |
| `<name>.draw-shim.mjs` | `createShim(host, doc, css)`, a stand-in for the library global (`css` is the CSS reader the runtime hands in, Segno P5); required for `render.exec.hydrate: "pass"`, forbidden for `"browser"` | the preview frame |

`tools/build-plugin-registry.js` turns these into `draw-frame-libraries`, `draw-host-adapters`, `draw-shims`, `draw-kinds` and `draw-warm` `.generated.mjs`. The kernel (`lib/packages/draw-frame-core.mjs`), the host (`docs/src/lib/code-packages/draw-host.ts`, `preview-draw-host-impl.ts`), the warm-up (`render-engine.ts`) and the preload skip read those tables, so `lib/` and `docs/` name no plugin. The markup the frame returns is written by ONE sink, `ctx.drawInto` in `lib/plugins/host-browser.mjs` (HARD RULE #22 census). The frame's `env` gives an adapter `lib, box, faces, px, token, hydrate`.

**Proof.** A throwaway third plugin (`spark-probe`, an inline library, an adapter, no shim) was added by files and a manifest alone. In the real Studio it drew in one sandboxed `iframe[data-lattice-draw-frame="spark-probe"]`, `kinds` listed it, only the host fetched its library and no `script[src*=spark]` was in the preview. It was deleted afterward. `test/integration/export/draw-frame.test.js` keeps a generic third-kind arm in real Chromium.

**D2 B, deck fonts.** The host forwards a deck's or palette's faces to the frame when they are engine-folder URLs or well-formed `data:font/(woff2|woff|ttf|otf);base64,` URLs (700,000 characters each, 8 data faces, 2,000,000 in all). Real Studio test: `docs/e2e/draw-frame-fonts.spec.ts` (frame node boxes within 1 px of the in-page baseline with a Playfair `data:` face; a plain serif gives boxes more than 2% different). Measured gap without it: Playfair about −5.7%, Shantell −4.7%, Caveat +11.4%, Outfit and JetBrains about 0.

## 4. Evidence

| What | Result |
|---|---|
| math, every shipped formula | 91 formulas × 3 output modes, byte-identical to KaTeX in Node, and every one passes the output check as it is (`test/unit/core/katex-wall.test.js`) |
| math, the wall | inside it `require`, `process`, `fetch`, timers and `WebAssembly` are undefined; a loop stops at 5 s, 1 MB buffers, strings and one 512 MB string each stop in under 0.4 s, recursion stops at once, and the next formula typesets |
| math, the CLI | `math-walled.test.js`: the `.html` holds KaTeX's own typeset, `KATEX_IN_PROCESS=false`, one browser (the layout check's) |
| Mermaid, every gallery and fixture diagram | 32 / 32 SVGs byte-identical; PDFs of `examples/mermaid-diagram-surface.md`, `dark-diagram-fills.md`, `mermaid-init-merge.md` identical |
| function-plot | PDF, PNG and `--player` of `examples/plugin-system-phase-b.md`, `math-form-frame.md`, `marp-export-fidelity.md` identical to `main`'s; PPTX but its timestamp; the plain `.html` differs only by the runtime's `if (h.drawnByHost) continue;` and its comment |
| one browser | `function-plot-locked.test.js`: the PDF export launches one browser; `--player` two, the second being the player prune pass's own, as on `main` |

## 5. Open for the owner

**D-A. The library API with no browser.** Closed by §3: the wall is synchronous, so the library API, the docs build
and the CLI all typeset behind it. There is no in-process fallback and no exception.

**D-B. The previews (decision 15). Decided (owner, 2026-10-20): the existing pool.** "Don't give each their own
iframe. Use the available pool we already have." Math, Mermaid and function-plot run in the Studio and the Playground
through the code door's own sandboxed frames (`docs/src/lib/code-packages/door-run.ts` `frameFor`, `runner.ts`), the
ones a zip plugin already runs in, and come back as drawings the host sanitizes. No frame per library.

The design step the previews PR starts with: that pool runs a package in a WORKER inside the frame, which has no DOM.
KaTeX's `renderToString` needs none, so math fits as it is. Mermaid and function-plot measure text in a layout, so they
need the pool's frame document (or a DOM the worker can measure with) rather than its worker, without loosening the
frame's policy. Measure the preview latency before and after, at 1440, 820 and 390 px.

### D-B findings: what the pool cannot do as it stands (2026-10-20, read from the source)

The previews PR starts from what the three libraries need and what the pool gives. Read from source, not yet built:

| | Draws today | Needs | The pool's frame gives |
|---|---|---|---|
| math | KaTeX in the host page, called synchronously by `render()` through `lib/engine/katex-browser-stub.js`; the slide frame gets finished HTML | no DOM, no layout | a worker with no DOM: enough |
| Mermaid | inside the un-sandboxed, same-origin preview frame, loaded by `lib/runtime` (`host-browser.mjs` `ensureLibrary`) | a laid-out DOM, the deck's fonts, `mermaid.initialize` per palette | no DOM, `font-src data:` only |
| function-plot | the same frame, same loader | a laid-out DOM, d3, `getBoundingClientRect`, and `'unsafe-eval'` (it compiles each expression, as `lib/export/locked-figures.js` says) | no DOM, no `'unsafe-eval'` |

Three facts follow, and each one collides with a line of the brief ("no new frame kind"; "math fits as it is"):

1. **Math is synchronous in the engine and the pool is not.** `math.render.js` calls KaTeX inside `render()`; a frame answers by `postMessage`. Moving math into the pool means a two-pass render (the engine leaves a placeholder, the door fills it), as the fence door does, and the engine's display-math reflow (`data-math-reflow`) reads the typeset. That is a change to the engine's math path, not a change to the door.
2. **Mermaid and function-plot cannot run in a worker.** They need the frame's own document: a second document in the pool (same `sandbox="allow-scripts"`, no `allow-same-origin`, the library inlined and named by hash, about 3 MB for Mermaid). That is a new frame kind in the sense of a new document, though not a new boundary.
3. **function-plot cannot run under `sandboxCsp`.** Its sibling document needs `'unsafe-eval'`, as the CLI's locked page already grants it. Whether that loosens "the frame's policy" is the owner's call.

An alternative for math alone that keeps `render()` synchronous and starts no browser: load the CLI's QuickJS-in-WebAssembly wall (`lib/core/katex-wall.js`) in the page. It needs a browser loader for the wasm (the file uses `fs` today) and an awaited load before `render()`, which `ensure-katex.ts` already does for the KaTeX script. It is byte-identical to the CLI and walls the library, but it is not the existing pool, which D-B decided.

**Not built in this session.** The owner was away and D-B is a decided item whose premise these facts change, so the build waits on the ❓ card (`followups.d/2800-p1-preview-sandbox-pool-fork.md`).

### D1 decided: A, the pool plus a draw frame (owner, 2026-10-20), and the design that follows

The owner chose option A: previews go through the pool, with a second frame document for the libraries that need a screen. It rides PR #2822, one commit per slice. The spike that fixed the numbers (headless Chromium 131, a `sandbox="allow-scripts"` frame, a strict policy with one hashed inline script):

| | Opens | First draw | Later draws | Notes |
|---|---|---|---|---|
| Mermaid (3.1 MB of script) | about 2,000 ms | 200 ms | about 50 ms | no `'unsafe-eval'` needed; the parent cannot reach into the frame |
| function-plot (199 KB) | about 70 ms | about 45 ms | about 30 ms | **refused without `'unsafe-eval'`** ("Refused to evaluate a string as JavaScript") |

So the owner's pick includes `'unsafe-eval'` in the function-plot frame's policy, and only there. The frame stays a sandboxed, opaque-origin document with no network, storage or reach into the Studio. Opening a Mermaid frame per render, as the worker pool does, would cost about 2 s each time, so **draw frames stay open for the page's life** (they hold first-party library code only, never a deck's or a third party's, so the carry-over that made the worker pool per-render does not apply).

**The seam already exists.** The CLI export draws figures from outside the page: `hydrate-script.js` marks a hydrator `drawnByHost`, its placeholders wait `pending`, and `lib/export/locked-figures.js` reads them, draws and writes the result back. The preview does the same through a host the Studio and Playground install on the page (`window.__latticeDrawHost`, read through `win.parent`), so a deck, which cannot run script in the preview, cannot spoof it. Where no host is present (every export and the plain `.html`), the runtime keeps loading the libraries as today.

**Pieces.**
1. `docs/src/lib/code-packages/draw-host.ts`: opens the frames, fetches each library from beside the runtime, checks its SHA-256 against the manifest's pin before inlining it (the frame runs it by hash), serves `draw(kind, job)` and closes nothing until the page does.
2. Preview runtime (`lib/plugins/host-browser.mjs`, the Mermaid pass, `function-plot.hydrate.js`): with a draw host, send `{config, size}` out and write the answer back; no library `<script>` in the deck page.
3. Output: function-plot's drawing goes through the slide sanitizer, as the CLI's `WRITE` does. Mermaid's carries `<foreignObject>` labels and a `<style>`, which the slide sanitizer deletes, so it gets a diagram profile, accepted only if every gallery diagram passes byte-identical (the CLI check was 32 of 32). A diagram that does not pass falls back to the provenance census (HARD RULE #22 shape 4).
4. Math: the engine leaves a placeholder and the door fills it from KaTeX in the pool worker (a two-pass render, the fence door's shape). The display-math reflow (`data-math-reflow`) reads the typeset, so it moves with it.

**Slices.** (1) draw host and frames, no consumer; (2) function-plot; (3) Mermaid; (4) math; (5) the preview stops loading libraries, then the trio on what ships. Each slice leaves every preview working.


### Slice 3 built: Mermaid through the draw frame (2026-10-20 to 2026-10-21)

**Shape.** The runtime's Mermaid pass is untouched. `lib/plugins/mermaid/mermaid.draw-shim.mjs` is an object with the library global's shape (`initialize`, `render`, `mermaidAPI.getDiagramFromText`), installed by the plugin host's loader (`ensureLibrary`) where the library would have landed, when the embedding page's draw host offers the kind (`kinds` in `docs/src/lib/preview-draw-host.ts`). `lib/plugins/draw-shims.mjs` names the stand-ins by plugin, so `lib/runtime` names no plugin (`runtimePluginNames` stays at its budget). This kept the render queue, the per-palette `initialize`, the SVG cache, the gantt turn and the settle cap exactly as they were.

**The diagram profile** (`lib/core/sanitize-diagram-svg.mjs`, HARD RULE #22 both channels): the slide profile with `<style>` and `<foreignObject>` admitted; each surviving sheet passes `sanitizeStyleText` and loses any `@import`. **It changes none of the 48 diagrams** in the corpus (the 32-diagram system-design deck, the plugin fixtures, the diagram gallery), compared as parsed-and-serialized DOM in real Chromium (`test/integration/export/draw-frame-mermaid.test.js`). The test is not vacuous: it requires the figures to hold both a `<foreignObject>` and a `<style>`, and a second arm shows a script, a handler, an `@import`, a `</style` terminator, an iframe in a label and a `javascript:` link all removed. So the provenance-census fallback was not needed.

**What did not cross the boundary, and what replaced it.** `bindFunctions` is a closure and cannot cross `postMessage`. Tooltips are text in the SVG (`title` on `g.clickable`), so a plain hover binder replaces the library's. A gantt's links are read in the frame (`db.getLinks()`) and sent with the drawing. A click callback is not offered; at `securityLevel: 'strict'` the library's callback path returned early anyway. The deck's fonts: the frame's policy names the engine's font folders and the frame loads the faces itself, from the HTTP cache the preview page already filled.

**Also fixed on the way:** the preview's frame builders no longer `<link rel="preload">` the library when the page's host offers Mermaid, and the Studio's Webpage bake frame is excluded from the host (`playerBake`, read without consuming the export-settings block: `readExportSettings` REMOVES the block, and an early read lost `pluginsOff` and the overflow marker for the whole page), so a bake takes the in-page path and its bytes stay the CLI's.

**The performance story, because the first cut was wrong and the root cause is worth keeping.**

| First diagram in a fresh Studio page (headless Chromium) | Time | Main thread busy |
|---|---|---|
| In the page (the original path) | 1774 ms | 1586 ms |
| First cut: the 3.1 MB single file inlined in the frame's `srcdoc` | 2209 ms | 2036 ms |
| Now: Mermaid's ES modules loaded by URL (3 runs: 1475, 1345, 1279 ms) | 1366 ms | 1257 ms |
| A prose deck with no diagram, for the floor (3 runs) | 885 ms | |

The first cut cost about 1.0 s and I turned Mermaid off (the owner: "this is really bad performance"), then went looking for the root cause with a CPU trace instead of guessing. The trace: `ParseHTML` 591 ms against 8 ms (the page's parser tokenized 3 MB of script text in the `srcdoc`) and the bundle evaluated as one 350 to 500 ms task (which is also what the in-page path did, and is jank today). Spikes in real Chromium fixed the options: an inline `srcdoc` opens in 716 to 750 ms; a tiny `srcdoc` that receives the text and sets it as a script's `textContent` 554 to 576 ms; a same-site frame loaded by URL with the single file 465 to 505 ms; Mermaid's ES build loaded lazily by a sandboxed URL-style frame **ready in 89 to 104 ms, first draw about 100 ms, later draws 22 to 45 ms, parent main thread blocked at most 50 ms**; a frame on a different site 13 to 48 ms (isolated by the browser). A `blob:` script measured the same as inline, so streaming parse was never the lever.

**Security of the module-loaded frame**, measured, not assumed: the policy names the exact directory (`script-src 'sha256-<boot>' 'sha256-<importmap>' <dir>/`), not `'self'` (the whole site); `connect-src 'none'`; no `'unsafe-eval'`; fonts from the engine's two font folders only. An import map's `integrity` pins the SHA-256 of all 82 modules: a chunk altered after the map was written is refused by Chromium ("Failed to find a valid digest in the 'integrity' attribute") and the frame never starts; a browser without import-map integrity ignores it and relies on the policy's directory and the build-time tree pin (`lib/plugins/payload-path.js` `treeSha`, refreshed only by `npm run vendor:plugins`). The single-file bundle was pinned by a runtime SHA-256 check before it was inlined; that runtime check is gone for Mermaid because the host no longer fetches the library, and the two pins above replace it. function-plot (199 KB) stays inline and keeps its runtime pin.

**Decided (owner, 2026-10-21): no second web address.** About 480 ms of the first diagram is above the prose floor, all on the one main thread. A frame on a different SITE would run in another process (13 to 48 ms of parent-thread blocking measured, against 330 to 590 ms for a same-site frame) and would also get its own HTTP cache and service worker, but it needs a second host (a second registrable domain, or a `*.github.io` / `*.pages.dev` project). The owner ruled that out, so the frame stays on this site, and what follows from it is accepted: the frame's modules are fetched again on each page load, an offline Studio falls back to the page's library after the first failed draw, and a CPU-bound diagram can still freeze the tab. Any future gain has to come from inside this site (fewer or smaller modules, earlier fetching, doing less work per draw). Math still draws in the page.
