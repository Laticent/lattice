---
status: in-progress
summary: >
  The 16 contribution points plugins use fall into six standard patterns: grammar, data provider, service, check,
  slot and figure. One rule splits the figure pattern in two: a library that needs a layout engine to measure text
  draws a DEFERRED figure (a placeholder now, an SVG string later, from a locked page); every other library draws an
  IMMEDIATE figure inside the render. Mermaid is the one plugin whose export breaks the pattern: it finds its fences
  with its own readers of the source before the engine parses. The proposal moves Mermaid's export onto the host path function-plot
  already uses (read placeholders from the rendered page, draw in the locked page), makes that path manifest-driven,
  moves the preview's flicker protection from Mermaid into the shared host, and retires `bake`.
---

# Standard plugin patterns, and a deferred figure the host finds for the plugin (2026-11-06)

**Answer.** Every plugin contribution is one of six patterns, and each pattern has one shape: what the plugin is
handed, what it returns, when it runs and where. The owner asked two questions that this note settles for figures:
**what does a drawing plugin return, and is drawing synchronous?**

- **What it returns:** markup as a string. An immediate figure returns HTML or SVG from the render. A deferred figure
  returns `{ svg, alt }` or `{ error }` from `draw`. Both drawing paths already return a string today (§2).
- **Synchronous or not:** reading the deck is always synchronous. Drawing is synchronous unless the library needs a
  layout engine to measure text, because then it must run in a locked page, and reaching another page is a message
  and a wait. That is the cost of the wall, not of the library (§3).
- **Who finds the figures:** the engine, always. A plugin is handed its fence's content; it never scans Markdown.
  Mermaid's export is the one place that breaks this today, and §4 fixes it.

This builds on the Hollywood contract (`2026-11-01-plugin-contract-hollywood.md`): the host calls, the plugin is
handed a frozen `ctx`, and walls and sanitizers are the host's, chosen from what the plugin declares it outputs.
Nothing here changes that contract. It names the patterns the contract already serves and closes one hole in it.

## 1. The six patterns

Mapped from every `lib/plugins/*/*.manifest.json` against the host code that calls each point (schema:
`lib/plugins/plugin.schema.json`, 17 points; 16 have a user, `returns` has none).

| Pattern | Contribution points | The plugin is handed | It returns | Runs | Users today |
|---|---|---|---|---|---|
| **Grammar**: teach the parser a syntax and render it | `syntax`, `fences`, `codeRenderer`, `inline`, `highlight` | the token's content and attributes (a `state` facade for `syntax`) | an HTML string; on a throw the host degrades to `degradesTo` (`lib/plugins/host.js:91-102`) | engine render, synchronous | math, code, anima, function-plot, mermaid, avatars, checks, icons, pills, sparks, video |
| **Data provider**: tables the host reads, no plugin code at render | `data`, `providers`, `registers`, `meta` | nothing; the host reads the table | data | build time, or a lazy read on first use (`lib/core/plugin-data.js:27-51`) | avatars, icons, video, callout, sparks, meta |
| **Service**: a function another plugin calls | `services` | the owning plugin's `ctx`, bound by the host | a value, or null when the plugin is off | when called, synchronous | avatars, checks, icons, mermaid, pills |
| **Check**: findings about a deck | `lint`, `diagnostics` | the deck (lint) or the render (diagnostics) | findings; an undeclared diagnostic id throws (`host.js:110-119`), an undeclared lint export is never installed (`tools/build-plugin-registry.js:129`) | lint, or render; synchronous and pure | video, function-plot, meta |
| **Slot**: fill a slot a layout declares | `extensionPoints` | the section's HTML and a frozen `ctx` | `html \| {html, cls} \| null` | engine section transform, synchronous | chart-family |
| **Figure**: draw a picture from an author's text | `fences` (the placeholder), `hydrate`, `draw`, `bake`, `render.surfaces` | the figure's source and its slide context | immediate: HTML/SVG from the render; deferred: §3 | §3 | math, chart-family (immediate); function-plot, mermaid (deferred) |

`styles` is not a pattern of its own: it is the token-only CSS every pattern may ship (12 plugins), merged at build
time (`build-css.js`).

**"Data provider" is the existing name** for the second row: the schema already calls `meta` one. The four points
share one property that matters for security and speed: no plugin code runs during a render. `data` is bulk read-only
data a kernel reads through `ctx.data()` (Node reads it synchronously; a browser fetches it as a script only for a deck
that uses the plugin). `providers` is a trust table (video hosts and id patterns) that only the host's matcher reads.
Neither fetches during a render; the one asynchronous provider path is a TikTok short link resolved in the browser on
tap (`docs/src/playground/video-overlay.js:92`).

## 2. What a figure plugin returns today

| Plugin | Library needs a layout engine? | Preview | CLI export (PDF, PNG, PPTX, player) |
|---|---|---|---|
| chart-family (28 kinds) | no, our own code | drawn **inside the render**: `transformSection(html, ctx)` splices an inline SVG (`lib/plugins/chart-family/chart-family.dispatch.js`). The kernels a deck uses load first (`docs/src/lib/ensure-charts.ts`) | the same kernels, the same render |
| math (KaTeX) | no, it only computes | inside the render | KaTeX in QuickJS compiled to WebAssembly, in the CLI's own process (`lib/plugins/host-katex-wall.js`); the call returns before the next line runs |
| function-plot | **yes** | the engine emits a placeholder; `hydrate` draws it in the page or the sandboxed draw frame | **the host reads the placeholders from the rendered capture page** and runs the same `hydrate` in a locked page (`lib/export/locked-figures.js`), sanitizing each drawing with the slide sanitizer |
| mermaid | **yes** | the engine emits the source as a code block; the runtime's pass draws it in the sandboxed draw frame and gets an **SVG string** back, sanitized with the diagram profile (`lib/core/sanitize-diagram-svg.mjs`) | **`bake` finds fences itself**: a line walker over raw Markdown (`lib/plugins/mermaid/shared/mermaid-fences.js`) plus a markdown-it pass for fences in a quote or list (`nested-fences.js`); it draws each in a locked page, and pastes the **SVG string** into the source before the engine runs (`lib/plugins/mermaid/mermaid.bake.js`) |

So both deferred plugins already return a string, and three of the four export paths already let the engine find the
figure. Mermaid's export is the exception, for history rather than need: the bake predates the plugin contract (it was
`lattice.js`'s `preprocessMermaid`, moved unchanged in phase D of `2026-09-27-plugin-system.md`).

## 3. Immediate and deferred figures

**The rule:** a figure is **deferred** when its library needs a layout engine to measure text, and **immediate**
otherwise.

Every library that draws from an author's text runs behind a wall (`2026-10-19-first-party-plugins-in-the-sandbox.md`).
There are two kinds of wall, and the kind decides the timing:

| Wall | Has a layout engine? | Reaching it | Holds |
|---|---|---|---|
| none (our own code), or QuickJS in WebAssembly in the same process | no | a function call: the answer is back before the next line | chart-family, math |
| a locked page (export) or the sandboxed draw frame (preview): a separate browser context on an opaque origin, no network | yes | a message, then a wait | mermaid, function-plot |

So "deferred" is not a property of the plugin's taste; it is forced by the wall. An immediate figure never flickers:
the first frame the browser paints already holds it. A deferred figure needs the protections in §5.

**The deferred-figure contract** (the proposal):

1. **Render, synchronous.** The engine parses the deck once. For each fence or inline kind the plugin declares, it calls
   the plugin's renderer, which returns a **placeholder**: an element carrying a stable id, the source and the slide
   scope (palette, orientation, size). The plugin never scans Markdown; the engine found the figure.
2. **Draw, asynchronous.** The host collects the placeholders from what the engine produced and calls
   `draw(job) → Promise<{ svg, alt } | { error }>` in the wall the manifest's `draw` block names. `job` is the
   placeholder's source plus the serializable slide context (the Hollywood `draw-*` projection). `svg` is a string,
   because a string crosses every wall (frame, locked page, worker, Node) and can be cached by source and scope. `alt`
   is the text the narrator and screen readers read.
3. **Write, by the host.** The host sanitizes `svg` with the profile the manifest's `output` names (`svg-diagram` →
   `sanitizeDiagramSvg`, anything else → `sanitizeSlideHtml`, as `docs/src/lib/preview-draw-host-impl.ts:96-100`
   does), and writes it into the placeholder. On `{ error }` it shows `degradesTo`.
4. **Who waits.** The preview shows the placeholder and swaps the drawing in (§5). The export waits for every drawing
   before it writes the file, so an exported slide is never half-drawn.

## 4. The change: Mermaid's export finds its fences through the engine

**Today:** find fences in the source with the plugin's own readers → draw → paste SVG into the text → the engine reads the result.
**Proposed:** the engine renders → the host reads Mermaid's placeholders from the capture page → draws each in the
locked page → sanitizes → writes. This is `locked-figures.js`'s flow, which function-plot already uses.

Steps:

1. **Make `locked-figures.js` manifest-driven.** Today it names function-plot (`NAME = 'function-plot'`, `:42`). It
   becomes the host's deferred-figure driver for every plugin whose manifest declares a `draw` block and
   `surfaces.pdf: "figure"`. (function-plot's manifest says `player: "figure-baked"` although this module serves
   `--player` too, `locked-figures.js:2-3`; slice 2 corrects the manifest so the driver can key on it.) reading the placeholder selector, the library and the output kind from the manifest.
2. **Move Mermaid onto it.** Mermaid's `surfaces.pdf` and `surfaces.player` change from `figure-baked` to `figure`.
   The per-slide band and palette come from the placeholder's section (the rendered page already knows the slide),
   which removes `ctx.slideAt(offset)` and `paneOrientations` from the bake's needs. The image-set export's re-bake
   hook (`ctx.state.rebake`) becomes a re-draw of one placeholder in another band.
3. **Delete the raw scanner from the draw path.** `mermaid.bake.js` and the `bake` call in `lib/plugins/host-bake.js`
   go. `bake` then has no user and is retired from the schema, unless the owner wants it kept for a future plugin
   (question 2).
4. **Move the other readers of `mermaid-fences.js` onto model ranges.** Five read Mermaid fences from source today:
   the narrator (`lib/core/chart-narration.js`), `slide-speech.js`, `web-ref-readers.js`, Mermaid's exported
   `fences(markdown)` service (`lib/plugins/mermaid/mermaid.services.js:12`, whose callers move with it) and the
   host's "uses mermaid" check (`lib/plugins/host-grammar.mjs:213`, which only decides whether the plugin loads). Each moves to the deck model's
   fence ranges (`docs/src/lib/segno-markdown`), so narration, speech and the security scan agree with the drawing.
   The URL scan (`mermaidRemoteRefs`) keeps over-reporting by design: it may read every fence-shaped block, because a
   false alarm is the safe direction (§7).

**What moves in exported bytes.** Only shapes where the scanner and the engine disagree today:

- a fence inside an HTML block (`<div>` … `~~~mermaid` … `</div>`): the engine reads HTML, so no diagram; today's
  line walker matches it (checked: `matchMermaidFences` returns the fence, markdown-it with `html: true` returns the
  block as HTML), so the export draws one. After: no diagram, matching the preview. Fences in a blockquote or a list
  are already drawn by the export since 2026-10-18 (`nested-fences.js`, `followups.d/2739-p7`), so they should not
  move.
- anything else the corpus differential finds.

Every shipped deck is measured before and after: `npm run identity:check -- --strict` for the engine's HTML, and
`npm run regress` (pixel diff of each deck's exported PDF) run on `main` and on the branch in the same sandbox, so
golden drift that exists on both cancels out. The owner signs off on a demo deck rendered in dark and light (Quality
Bar: export bytes).

## 5. Flicker belongs to the host

The preview protects a Mermaid diagram from flicker in three ways, all inside `lib/plugins/mermaid/mermaid.hydrate.js`:

1. a cache of finished drawings keyed by source and slide scope (`mermaidSvgCache`, `:1055`), replayed in the same
   microtask as the swap that brought the slide in, before the browser paints (`settleFenceFromCache`, `:624`);
2. the outgoing drawing held on screen while the new source draws ("hold the ink", `:672-710`);
3. CSS that hides a fence still waiting to be drawn (`mermaid.styles.css`).

Before them, an author saw 10 painted frames of source per keystroke (`2026-09-05-diagram-fence-flash.md` §3). The
shared host (`lib/plugins/host-browser.mjs`) has none of the three: it has the settle state machine, the budget timer
and `releaseFigure`. So function-plot, the other deferred plugin, does not get them.

**Proposal:** the three protections move into the host, keyed by the same `(scope, source)` pair, and apply to every
deferred figure. A future deferred plugin then cannot ship without them, and Mermaid's hydrate loses about 150 lines.
Whether function-plot flickers on a keystroke today is **UNVERIFIED**; the first slice measures it on the real
Playground before and after.

## 6. Order of work

**One PR for all four slices, one commit per slice** (owner, 2026-11-06), each slice measured on its own:

1. **Host flicker protections** (§5), with function-plot as the second user. Preview only; no export bytes move.
2. **A manifest-driven deferred-figure driver** (§4 step 1), function-plot only. Byte-identical exports, proved by the
   corpus differential.
3. **Mermaid onto the driver** (§4 steps 2–3). Export bytes move on the shapes in §4; owner sign-off with dark and
   light renders before merge.
4. **The other `mermaid-fences.js` readers onto model ranges** (§4 step 4), then delete `mermaid-fences.js` and
   `nested-fences.js`.

## 7. Questions for the owner

1. **The six pattern names** (grammar, data provider, service, check, slot, figure; figures split into immediate and
   deferred). Adopt them as the vocabulary for plugin docs and the scaffold (`lib/packages/new-plugin.js`)?
2. **Retire `bake`** once Mermaid leaves it, or keep it in the schema with no user? Recommendation: retire it. A
   contribution point that rewrites the deck's source before the parse is the hole this note closes, and a future
   plugin that wants it should argue for it in review.
3. **The flicker protections in the host** (§5), so every deferred figure gets them. Recommendation: yes, as slice 1.
4. **`returns`** has no user (it was added for npm plugins, `2026-10-16-npm-plugin-threat-model.md` decisions 10–12, §6 and §6.1). Out of
   scope here; noted so the catalog is complete.

### Owner decisions (2026-11-06)

1. **Yes:** the six pattern names are the vocabulary for plugin docs and the scaffold, with figures split into
   immediate and deferred.
2. **Yes:** `bake` is retired once Mermaid leaves it.
3. **Yes:** the flicker protections move into the shared host, as slice 1.
4. **Noted:** `returns` stays out of scope here.
5. **All four slices land in one PR**, one commit per slice; slice 3's export bytes still need the owner's sign-off on dark and light renders before merge.

## 8. Not verified

- Whether function-plot flickers in the preview today (§5).
- The full list of decks whose export bytes move in slice 3; the corpus differential produces it.
- Whether `lib/export/marp-bundle.js` and `marp-fidelity.js` scan source for fences: a grep matched them, unread.
- The ~150-line estimate for Mermaid's hydrate shrinking is a reading of `mermaid.hydrate.js`, not a measured diff.

## 9. Progress (one PR for all four slices, branch `claude/d2-deferred-figures-x06qzv`)

**Slice 1 — the host's flicker protections (done).** `lib/plugins/figure-scope.mjs` holds the slide scope key (moved
from Mermaid, handed to its pass as `ctx.scopeKey`); `lib/plugins/host-browser.mjs` `settleSwap` remembers and holds a
deferred figure's drawing in the swap's microtask. Real Studio, function-plot slide, blank frames per 6 keystrokes: in
the heading 16/19/15 → 0/0/0, in the plot's config 24/25 → 0/0/0. **Mermaid keeps its own cache and hold** (owner,
2026-11-06): its cache carries replayable binders (tooltips, gantt links) that cloned nodes cannot, and a host
"re-attach" hook would have one user. Details: `2026-09-05-diagram-fence-flash.md` §9. **The memory's palette rule:**
a remembered drawing must take its colors from page CSS, because a restyle replays it without redrawing; a plugin that
bakes a computed color into its drawing needs a palette signature in the memory key before it may use the memory
(function-plot complies through `function-plot.styles.css`; found by the HARD RULE #25 inversion lens).

**Slice 2 — the export draws through the preview's path (done).** §4 step 1 planned a manifest-driven version of
`locked-figures.js`'s own read-draw-write loop. Building it found a shorter road: the preview's draw frame already runs a
**per-plugin draw adapter** from the manifest (`lib/plugins/draw-frame-libraries.generated.mjs`, the frame kernel
`lib/packages/draw-frame-core.mjs`), which is §3's `draw(job)` already built. So the CLI no longer has a figure loop:

1. the capture page keeps each host-drawn plugin's real `hydrate` (`lib/plugins/hydrate-script.js` `hostDrawn`), so the
   plugin builds its own draw job and calls `ctx.drawInto`, exactly as in the Studio;
2. the page's draw host (`lib/export/locked-figures.js` `exportDrawHostScript`, installed before the page's scripts run)
   sends the job through one exposed function to a **locked page that runs the plugin's own draw-frame document**
   (`openDrawPage`: the same adapter, hash-pinned script policy and reply check as the preview; the library checked
   against its pinned SHA-256), at the capture page's pixel ratio, remembered per job for re-navigations;
3. the answer is sanitized in the capture page (`SANITIZER`, the slide sanitizer, as before) and written by the host's
   one sanctioned sink (`drawInto`, HARD RULE #22). The old `WRITE` sink and its read loop are gone;
4. which plugins this covers comes from the manifests (`hostDrawnKinds`: a `draw` section with an inlined library), not a
   name in `lattice.js`. When the HOST fails (its locked page cannot open, or breaks while drawing) the figures export
   showing their source with one warning, as before; when the PLUGIN fails (a bad config) its error text shows, as
   before. The host's `drawInto` now writes only a string, so a draw host settles a released figure itself by answering
   `null`. (The first cut released only on a failed open; a page that broke mid-draw baked `functionplot error: Protocol
   error…` into the PDF with no warning. The maker-checker found it; test/unit/export/export-draw-host.test.js pins it.)

**The maker-checker on all four slices** found no security or correctness defect blocking merge, and two regressions,
both fixed: the crash path above, and a remembered drawing replayed at its OLD SIZE when a slide's box changed width
without its scope changing (function-plot bakes `cfg.width || rect.width` into the SVG). The memory key now carries the
placeholder's size, so a different box is a miss and the figure is drawn again
(test/unit/plugins/figure-memory.test.js).

**The adversarial trio (HARD RULE #25) on the shipped diff.** The red team found a third regression in slice 2: the
figures of a kind queue on ONE locked page, and each carried the plugin's 4 s PREVIEW budget from the moment the page
hydrated, so a slow plot, or a fast one queued behind it, exported as source where the pre-D2 export (drawing in Node,
bounded by the 90 s render watchdog) drew it, sometimes with no warning. Fixed: a host-drawn figure's budget is the
watchdog's again (`hostDrawnBudgetMs`, lib/plugins/hydrate-script.js; `HOST_DRAW_SETTLE_MS`, lattice.js), the settle
barrier closes one that never draws and says so, and a drawing that answers after the barrier writes nothing. Also
fixed: the preview frame's 8M-character limit applied to the export (a 300k-sample plot baked an error; the CLI's limit
is now `CLI_MAX_DRAW_CHARS`), the pixel ratio the capture page passes is clamped and the draw memo bounded, and the
figure memory's key carries the pixel ratio. The red team's decks now export byte-identical to `main` (80 plots; a
300-term plot; four 400k-sample plots, 18,220,820 bytes on both), and a heavy plot ahead of a light one shows its own
error while the light one draws, as on `main`. The inversion lens's findings are in the fence paragraphs below.

**A checker on the trio's fixes** found the new warning named the wrong line under `--print` and `--size` (the CLI
rewrites the front matter before the bake; `bakeDeck` now takes `authorSource`), gave a blank-line fix where it does not
work (a `<pre>`, `<script>`, `<style>` or `<textarea>` block runs to its closing tag) and fired on an opener inside a
comment or another fence; all three fixed, with tests. A figure's own timer now sits past the whole watchdog, so the
barrier's counted warning always comes first. The known cost: a figure whose locked page never answers holds the
barrier for the watchdog less 10 s (80 s by default), per barrier pass, where a preview budget would have closed it in
4 s; that is the price of drawing the slow figures `main` drew, and `LATTICE_RENDER_WATCHDOG_MS` sets it.

**Evidence: byte-identical exports.** Three function-plot decks (`examples/plugin-sandbox-tour.md`,
`math-form-frame.md`, `plugin-system-phase-b.md`) exported to PDF, PNG and `--player` HTML before and after: 32 files,
all identical. (A first comparison showed 4 bytes moved in one deck: a Mermaid gantt's `today` line, which moves with
the clock between runs hours apart; old and new code exported back to back are identical.) A second run of the old code
was identical too, so the comparison has teeth. Tests: test/integration/export/function-plot-locked.test.js (draw, 2x
pixel ratio, sanitize, release, the real CLI), test/integration/export/draw-frame.test.js (the preview's frame and the
CLI's locked page agree byte for byte), test/unit/plugins/hydrate-host.test.js (the capture page's job goes through the
draw host and never a library in the page).

**Slice 3 — Mermaid's export draws the fences the engine parses (done; `bake` not yet retired).** The host hands a bake
its plugin's fences as the ENGINE parses the source (`ctx.fences()`, lib/core/plugin-fences.mjs: the engine's own block
grammar, lib/core/boundary-parser.mjs). Mermaid's bake reads them instead of its line walker (`mermaid-fences.js`) and
its second markdown-it pass (`nested-fences.js`, which imitated the math block by counting `$$` lines). What moves:
a fence inside an HTML block or a `$$` block is no longer drawn (the engine reads HTML or math there, and the preview
never drew it; the old export drew the `<div>` one, clipped), and a closed fence whose body holds `***` is drawn. Evidence:
all 43 decks in the repo with a Mermaid fence exported to HTML before and after are identical once Mermaid's own random
ids are masked (gitGraph's id-less merge commits and the architecture diagram's icon ids differ between two runs of the
SAME code; shown on examples/cat-ink-tier.md); none of them holds a shape the two readers disagreed on.
`examples/mermaid-engine-fences.md` shows the change, rendered dark and light for the owner's sign-off.

**Slice 4 — every other reader of Mermaid fences reads the engine's parse (done).** `lib/core/plugin-fences.mjs`
`fencesOfPlugin(name, source)` is the one fence reader: the engine's block grammar plus the manifest's fence names. The
narrator (`lib/core/chart-narration.js`) and both gallery gates (`lib/cli/gallery-gate.js`, the Studio's
`docs/src/components/studio/library/gallery-gate.ts`) call it directly; they are host code, so they need no service from
the plugin. That left Mermaid's `fences` and `firstFenceBody` services with no caller, so they are gone, with
`mermaid.services.js`, its manifest entry, the line walker `mermaid-fences.js` and its test. `nested-fences.js` keeps
only the splice helpers the bake uses (`reprefix`, `blankLineAfter`). The fence-recognizer conformance table
(test/unit/core/fence-recognizer-conformance.test.js) now holds the EXPORT's reader to the engine: it found that a
tab-indented closer was being read as a closer (the engine counts the tab as four columns and runs the fence on), so the
reader decides "closed" from the token itself, not the last line's text.

**The gallery gates over-report on purpose.** They scan the engine's fences AND every fence-SHAPED block
(`fenceShapedMermaidBodies`, lib/core/fence-shaped-bodies.js, a leaf of its own so no eager bundle carries it): one inside an HTML block, an unclosed one. Nothing draws those
since slice 3, so their URLs are never fetched, but a security gate does not admit a gallery on a reader's word that a
block is inert; a false alarm is the safe direction (test/unit/core/gallery-remote-refs.test.js keeps its HTML-block
cases).

**What "the export draws what the preview draws" covers, and what it does not.** The export draws every Mermaid fence
the engine parses. Two shapes the PREVIEW still draws are not exported as diagrams, because the runtime finds figures by
the class substring `code[class*="language-mermaid"]` and the engine's parse does not call them Mermaid fences: a
` ```mermaid-x ` info string and a raw `<pre><code class="language-mermaid">` written as HTML. Both close when the bake
retires and the export finds figures in the rendered page (followups.d/3052-p2-retire-mermaid-bake.md). The bytes slice 3
moved, a fence folded into an HTML block, are no longer silent: `bakeDeck` warns with the line
(`foldedFenceLines`, lib/core/plugin-fences.mjs), since a deck exported only from the CLI would otherwise lose a diagram
without a word (HARD RULE #25 inversion lens). No committed deck but the demo holds one (4,227 Markdown files scanned).

**`bake` is not retired.** Mermaid still inserts its pictures into the source before the engine renders. Retiring it
means drawing after the engine, in the capture page, and the capture page does not run the runtime's Mermaid pass that
palettes each diagram for its slide's band: that is a redesign of the export's diagram path, recorded with its reason
(followups.d/3052-p2-retire-mermaid-bake.md). Owner decision 2 stands; Mermaid has not left `bake` yet.

## 10. Retiring `bake`: what it supplies, and the slices left (2026-11-06, branch `claude/plugin-patterns-d2-ghtybq`)

**The trace.** Every CLI output reads ONE variable the bake produced. `bakeDeck` returns `preGlossaryMd`
(lattice.js `const { source: preGlossaryMd … } = bakeDeck(…)`); `rawMd = appendAutoGlossary(preGlossaryMd)`; the engine
renders `rawMd` into `htmlDoc`, which becomes `cleanDocHtml`, is written to `outHtml` and is loaded as the capture page.

| Output | Reads | Leans on, from the bake | Runtime on its page? |
|---|---|---|---|
| PDF, PNG raster, PPTX/ODP | the capture page | the spliced SVG: its slide's band (light, dark, or print under `--print`), sankey collapse, `labelDiagramSvg`'s name, unique `lattice-mmd-N` ids | no (the runtime script is stripped; the page gets the host's hydrate script and the draw host) |
| image set | the capture page | the same; `--image-mode print` turns the print band on | no |
| image set, cross-scheme look | `REBAKES` (`ctx.state.rebake`) and `.mermaid-svg[data-mmd-idx]` | the index the bake stamps, `bakedBand(idx)`, `render(idx, { band, palette })` re-drawing one figure from the definitions the bake kept | no (a scratch page) |
| image set, standalone SVGs | `REBAKES`' `figure` + `indexAttr` | `.mermaid-svg > svg` and its index | no |
| `--html` | `outHtml` | the baked SVG IS the shipped bytes, written before any page loads | no |
| `--player`, `--read` | the flattened capture page | `[data-lattice-figure] > svg` (the bake's open tag), `state.motionTagger` run on each copy | no |
| `--fluid` | `toFluidViewer(cleanDocHtml)` | the baked SVG in the shipped bytes | **yes**, the runtime is inlined |
| Marp bundle | nothing: it ships Mermaid and the runtime, and draws at view time | none | yes, at view time |
| narration, `.vtt`, speech, glossary | the chart narrator reads a fence-intact source on purpose; `acronymSpokenMap`, `lexiconMap` and the glossary read `rawMd`, which holds the baked SVG's text | — | — |

Two facts the follow-up note had wrong, corrected here: **there is no light/dark SVG pair** (`.mmd-light`/`.mmd-dark`
survived only in two stale comments in lattice.js, rewritten here; each fence is drawn ONCE, in its own slide's band, and no output recolors a diagram at
view time), and the "extract standalone svgs" step belongs to the image set, not to PPTX.

**What a post-render draw has to supply** (each already exists in the PREVIEW's pass, `mermaid.hydrate.js`, which
requires the same `shared/` modules the bake does): the slide's band, look and hand face read from the live section;
portrait and per-pane reorientation; id isolation, sankey collapse and the figure's name; the overlong-label refusal and
the per-diagram fallback; the motion roles; and a finish before every capture (the settle barrier). What the pass does
NOT supply, and the slices must: the bake's figure markup (`.mermaid-svg`, `data-lattice-figure`, `data-mmd-idx`), which
the player, the image-set look and `tools/check-diagram-labels.js` read; a re-draw of one figure in another band from
Node (the image-set look); and `--html`'s bytes, which today exist before any page draws.

**The slices.**

1. **The locked page opens a module-loaded frame (done, this branch).** `lib/export/locked-figures.js` `openDrawPage`
   serves Mermaid's ESM graph from its own origin: only the files the registry's integrity map names, each checked
   against its SHA-256 before it is served (and again by the browser, through the import map); the frame's `failed`
   reply is a failed open at once; the frame takes the export's size limit (`CLI_MAX_DRAW_CHARS`), as the inline frame
   does. Evidence: test/integration/export/draw-frame.test.js `MODULES` draws a flowchart in the CLI's module frame
   byte-identical to the inline (UMD) frame the same test file builds; a checker drew 14 diagram types there, each
   loading its own lazy chunk, and saw a chunk left off the map refused. Equality with the PREVIEW's own module frame
   (draw-host.ts `esmDocument`, sandboxed, with font folders) is **UNVERIFIED**: no test builds that document. No export bytes move: `hostDrawnKinds` still excludes a
   module-loaded kind, so Mermaid still draws through its bake.
2. **A capture-page driver for Mermaid's pass.** A bundle of the pass and its draw shim (`mermaid.draw-shim.mjs`)
   driven by a small boot/run loop, with `window.__latticeExportDrawHost` standing where the preview's
   `parent.__latticeDrawHost` stands; the export host finishes a Mermaid answer with `mermaid.draw-host.mjs` `finish` and
   the diagram sanitizer (`draw.output: "svg-diagram"`), not the slide sanitizer it uses for function-plot today. The
   readers of the bake's markup move onto the pass's (`.mermaid` beside the source `<pre>`), or the pass stamps the
   same marker; `check-diagram-labels.js` moves with them.
3. **`--html` and `--fluid` write the drawn page**, serialized after the settle barrier, instead of `cleanDocHtml`
   written before any page loads; `--fluid` decides whether its runtime ships drawn figures or draws live.
4. **The image-set look re-draws through the same host**: Node builds the look's palette with `buildDiagramTheme` and sends
   one job per figure to the locked page; `REBAKES` goes.
5. **Delete `bake`** (`mermaid.bake.js`, `host-bake.js`, `BAKE_SERVICES`, the schema's `bake`, `render.exec.bake`),
   with the 43-deck PDF differential run on `main` and the branch in one sandbox, the speech/glossary maps checked for
   the SVG text that leaves `rawMd`, and the owner's dark and light sign-off (Quality Bar: export bytes). Tier 3: the
   adversarial trio on the shipped diff.

Slices 2 to 5 move export bytes together (the figure's markup and its drawing page change at once), so they are one
reviewable unit with one sign-off; slice 1 is the part that can bank alone. `followups.d/3052-p2-retire-mermaid-bake.md`
carries them.
