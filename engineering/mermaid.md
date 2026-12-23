# Part 5: Mermaid Diagram Integration

## 5.1 Diagrams in Markdown

Write a fenced ` ```mermaid ` block — or a `~~~mermaid` one, which CommonMark treats as
the same thing and so does the engine. That is the whole authoring surface — the
engine owns the render on both paths, and neither one is Marp's built-in Mermaid:

````markdown
<!-- @meta{diagram} -->

## How signals move from input to decision.

```mermaid
flowchart LR
  A[Input] --> B[Process]
  B --> C{Decision}
```
````

| Path | Who renders | When |
| --- | --- | --- |
| PDF / export (`lattice.js`) | the engine's own Mermaid render worker, one batched child process (it replaced a per-diagram `mmdc` shell-out — `lib/plugins/mermaid/shared/render-worker.js`) | build time, pre-rendered to inline SVG |
| Live preview (`dist/lattice-runtime.js`) | `mermaid.render()` in the browser | on the live DOM, in the Playground / Studio / marp-vscode¹ |

¹ **marp-vscode only at preview security = Disable.** Its webview carries
`script-src 'nonce-…'` and the deck's own script tags do not carry that nonce, so at the
DEFAULT level neither Mermaid nor this runtime executes at all — the fence simply stays as
the author wrote it. Measured on a real VS Code preview; the whole reading is in
`engineering/decisions/2026-09-05-diagram-fence-flash.md` § 8, including a live defect on
that host (at Disable a fence reaches `rendered` with an empty container).

**Both fence characters, on both paths.** markdown-it emits `class="language-mermaid"` for
a tilde fence exactly as it does for a backtick one, so the preview has always rendered
either — but the export's substitution was backtick-only until 2026-09-06, and a
`~~~mermaid` fence therefore rendered in the preview the author was working in and printed
as raw source in the PDF. Both callers then read one walker
(`lib/core/mermaid-fences.js`): the substitution, and the NARRATOR, which speaks a diagram
slide from the same fence it renders. **Since 2026-11-06 neither walks lines:** the export's bake
receives the fences the ENGINE parses (`ctx.fences()`), and the narrator reads the same list
(lib/core/plugin-fences.mjs `fencesOfPlugin`), so both see every fence the engine parses. Two preview-only shapes remain:
the runtime matches `code[class*="language-mermaid"]`, so it also draws a ` ```mermaid-x ` fence and a raw
`<pre><code class="language-mermaid">` written as HTML, and the export draws neither (they close when the bake
retires, followups.d/3052-p2-retire-mermaid-bake.md). A fence the engine folds into an HTML block draws in neither, and
`bakeDeck` warns with its line (lib/core/plugin-fences.mjs `foldedFenceLines`).
The walker described below is deleted (engineering/decisions/2026-11-06-plugin-patterns.md §9).

It walks lines rather than matching a regex, because a regex got five things wrong that only
became reachable once tildes were recognized — a longer closing run left a stray `~` on the
slide, a fence shown inside another fence was drawn as a picture, an INDENTED fence was not a
fence at all (so a diagram written under a bullet printed as source), an indented CLOSER let
one substitution swallow two slide separators, and a fence commented out was rendered into the
speaker notes. All five driven on the real CLI. What the walker recognizes is checked against
what the engine ACTUALLY emits: up to three spaces of indent is a fence, four is an indented
code block, and an HTML comment is not markdown.

What no SHIPPED deck sees is any change at all: measured against the pattern it replaces over
every tracked markdown file, four files move — three DOCS that were substituting their own
teaching examples, and the demo deck this change adds, whose tilde and indented fences are the
point. That proves no regression and nothing more: apart from that deck, nothing here indents
a Mermaid fence or writes one with tildes, so there was nothing for it to find. The hazard
arrives with the decks written after this, which is what the unit arms are for.

**The `.html` player takes a third step past either path: it BAKES the diagram.**
The player sanitizes its slide DOM (`sanitizeSlideHtml`), and that sanitizer bars
the two things a Mermaid SVG leans on — the `<style>` mermaid injects into it, and
`<foreignObject>`, which is where *every* node/edge/cluster label lives (HTML
smuggled into the SVG namespace: the mXSS shape we keep shut, HARD RULE #22). So
before assembly each diagram is flattened into a self-styled SVG whose labels are
native `<text>` (`flattenSvgStyles(svg, win, { foreignObjectLabels: 'text' })`,
`lib/plugins/chart-family/shared/standalone-svg.js`), driven by the CLI's own
player capture and by the Studio's `bakeDeckSections`. Charts are deliberately NOT
flattened — they are token-driven and the player ships the CSS that drives them, so
freezing their computed colors would pin them to the export-time scheme and kill both
the player's light/dark toggle and Read·Article's `figure.chart-frame` recolor.
Mermaid has no such dependency: it bakes its colors at render time either way.

The Studio's webpage export has one extra beat the CLI does not need. `mmdc` has
already substituted an SVG for the fence by the time the CLI serializes, but the
browser render is still a raw `<pre><code class="language-mermaid">` — the runtime
inflates it, and the player ships no runtime. So the Studio mounts the deck in the
shared capture frame, waits for the plugin host's settle state (`data-lattice-settle`, which the
runtime writes on each fence) to settle, and
reads the settled sections back out. Skip that and the exported file freezes the
un-rendered form: raw Mermaid source on the slide, and a wall of it where Read·Article
should show the diagram.

**The bake's one invariant: ink and surface move together, or neither does.** The player
has a light/dark toggle, so every paint the bake writes is either *frozen* at the export
scheme or *following* (emitted as `var(--token)` when it equals that token's current
value). Mixing the two on one label is what makes a diagram illegible rather than merely
stale: `mermaid.css` re-themes label ink through
`.label tspan:not(.lp-own-ink){fill:var(--text-heading)!important}`, so a label's INK
follows the toggle whether or not the bake emits a token for it — only the SURFACE under
it can be frozen. Freezing a surface while its ink follows therefore *guarantees* the
divergence. Two corollaries, both learned by measuring:

- Every paint goes through one matcher (`followToken`). The label HALO — the `<rect>`
  `foreignObjectToText` writes under the words — was the one paint that bypassed it, and
  mermaid paints an edge label's halo from the slide canvas, so it froze at the export
  scheme while the ink above it followed: 1.09:1 on `seven-steps-problem-to-code`, 1.06:1
  on `deck-class-register`, after a toggle (#1635).
- When a paint under a label genuinely cannot follow (an author's own background matches
  no token), the label's ink is frozen to its bake-time literal and marked `lp-own-ink`,
  which takes the palette rule off it. Frozen-together is legible-but-stale; frozen-apart is
  invisible.

### How big the re-hosted diagram is (Read · Article)

**A diagram in an article is drawn at its natural size, not the band's.** The prose
projection lifts the bare `<svg>` out of the slide into a `<figure>`, and a slide's
instinct — fill the box — is the wrong one there: forcing the 1100px figure band onto a
two-node flowchart whose natural size is 238x67 draws it at 1100x310, with labels four
times the size of the body text beside it. Each article host carries the `<img>` contract
instead:

```css
figure svg[aria-roledescription] { width:auto; max-width:100% }
```

`width:auto` takes the diagram's own size; `max-width:100%` scales it DOWN to the column
when it does not fit, and never up. The host's `height:auto` and `max-height` (78vh) do
the same on the other axis, and `margin-inline:auto` centers whichever one binds.

**The viewBox is the universal dimension, so no per-family rule is needed.** A wide LR
flowchart runs out of column width first; a tall TB one runs out of height first and
shrinks proportionally — measured, a 141x976 chart draws at 113x780, not letterboxed
inside a full-width box.

**`width:auto` and not `width:100%`, because the natural size arrives in two shapes.** The
split is FLOWCHART-IN-THE-PREVIEW against everything else, not CLI against browser:
`lib/plugins/mermaid/mermaid.hydrate.js` sets `useMaxWidth:false` in `PREVIEW_ONLY_FLOWCHART`
alone, so a flowchart drawn in the live preview ships `width`/`height` attributes in px and no
inline cap, while every other family there, every family on the `mmdc` path, and every family in
the Studio's Webpage bake keeps mermaid's default `width="100%"` plus an
inline `style="max-width:<natural>px"`. `auto` reads both.

The selector is keyed on `aria-roledescription` because every Mermaid family carries it
(`flowchart-v2`, `sequence`, `stateDiagram`, `pie`, `class`) and our own chart SVGs carry
none — a chart is token-driven and must keep filling its band. `class` is not usable
(null on sequence and pie) and neither is the svg id (`lattice-mmd-N` on every path, which
also names the svg's internal ids).

The rule lives once per host — `#lp-article` in `lib/export/player-core.mjs`, `#lat-read`
in `lattice.js`, `.st-read-article` in `docs/src/components/studio/ReadArticle.tsx`
— and not in `mermaid.css`, because the Studio's pane ships no `lattice.css` at all and a
kernel rule at (0,1,2) loses to the other two hosts' generic figure rules ((1,1,1) and
(1,0,2)). `mermaid.css` § THE RE-HOSTED FIGURE carries the long form and the measurements.

**A long diagram stops shrinking at a floor and scrolls sideways.** The `<img>` contract
has no lower bound, so on a phone a wide LR flowchart kept shrinking: a 1409x67
eight-stage chart drew its 14px labels at 3.4px in a 390px `--read` export. The
prose-projection kernel (`diagramFigureAttrs` in `lib/transformers/prose-projection.mjs`)
now reads each diagram's viewBox and writes its natural width, floor width and aspect ratio
inline on the `<figure>`:

```html
<figure class="lp-figure lp-diagram" tabindex="0" style="--lp-fig-w:1409px;--lp-fig-min-w:1207.7px;--lp-fig-ratio:21.0299">
```

Each host computes the svg's width outright and lets the figure scroll:

```css
figure.lp-diagram { overflow-x:auto }
figure.lp-diagram[style] svg[aria-roledescription] {
  width: clamp(var(--lp-fig-min-w), min(100%, 78vh * var(--lp-fig-ratio)), var(--lp-fig-w));
  height:auto; aspect-ratio:var(--lp-fig-ratio); max-width:none; max-height:none }
```

The middle term is the column or the 78vh height cap, whichever binds first; the clamp keeps
the result between the floor and natural size. Past the floor the svg overflows and the
figure pans, never the page.

- **The floor is 12/14 of natural size.** Lattice's Mermaid labels set at 14px when the floor
  was chosen (15px since the design voice, §5.3), and 12px is
  the smallest label the owner accepted as legible (2026-09-24). It is a ratio, so a family
  with larger labels keeps its proportions.
- **Only a long diagram gets one: 2:1 or more, either way.** Panning a flat flowchart reads
  it in order. Panning a near-square pie shows a cut circle with its legend off-screen, which
  is worse than small labels, so a diagram between 1:2 and 2:1 gets floor `0px` and scales
  to the column exactly as before (measured: a 547x450 pie and a 650x371 sequence draw at
  342x281 and 342x195 at 390px, before and after). A tall TB chart's floor only lengthens the
  page: a 113x976 chart now draws at 97x837 with 12px labels, where the height cap drew it at
  76x658 with 9.4px labels.
- **Computed, not `width:auto` + `min-width`.** That pair was the first cut. WebKit resolves
  an auto-width svg against a `min-*` to the minimum, so on an iPhone 15 Pro profile a
  264x67 diagram that fits drew at its 226px floor. Chromium did not, which is why only a
  WebKit run caught it.
- **Focusable, like every `<pre>`.** A region that scrolls and cannot take focus cannot be
  scrolled from the keyboard (axe `scrollable-region-focusable`). The kernel cannot see the
  column, so every WIDE floored figure takes `tabindex="0"`. A near-square one has no floor
  and a tall one's floor is far narrower than any column, so neither scrolls sideways and
  neither takes a tab stop.
- **Paper cannot scroll.** Each host carries an `@media print` block that drops the floor
  (`width:min(100%, natural)`, `overflow:visible`), so a printed long flowchart fits the
  page whole, as it did before the floor. Measured: A4 print of a `--read` and a `--player`
  article, the 1409x67 chart at 746px and 730px, nothing cut.
- **No scroll shadow.** The cue is the diagram itself, cut mid-node at the column edge. A
  gradient scroll-shadow was tried and dropped: a background paints under the svg, so it
  showed only as a smudge below the nodes.
- **Each host declares the three properties with defaults** on `figure.lp-diagram`, and the
  kernel's inline values override them; the width rule is keyed on `[style]`, so a figure
  that somehow lost its inline values keeps the plain contract above. The declaration is
  also what keeps the ownership gate's dangling-token check from depending on the
  uncommitted `player-core.generated.js`.
- **The desktop cost.** At 1440 the article band is 1100px, so the 1409x67 chart, whose
  floor is 1207px, now pans about 100px where it used to shrink to 10.9px labels. A
  diagram whose floor fits the band is unchanged at desktop widths.

Layout contract, slots, and the anti-patterns:
`lib/layouts/diagram/diagram/diagram.docs.md`.

### What the slide shows while the diagram is still coming

Nothing — in a document that has promised to draw it. The fence is a conduit, never a
thing to read on a slide, so from the moment it enters such a document it paints no ink:

```css
[data-lattice-diagrams] :is(pre, marp-pre):not([data-lattice-settle]) > code[class*="language-mermaid"] { visibility:hidden; }
```

`visibility` on the CODE rather than `display` on the `<pre>`, because the `<pre>` is
already sized to the rendered diagram's slot — withholding only the ink leaves the slot
reserved, so nothing on the slide moves when the SVG lands (measured layout shift: 0).
The three settle-state rules beside it take over the moment the runtime tags the
fence; this one covers the window before that, which nothing did.

**`[data-lattice-diagrams]` is the load-bearing half, and it names the builder's commitment
to a drawer, not the runtime's boot mark.** Hiding a diagram's source is right only where
something is going to draw it, so the attribute is written by the BUILDER that loads the
runtime from a URL into a document holding a drawn fence (the runtime's plugin host then loads
Mermaid — the plugin's payload — beside it; until phase D's browser half the commitment was the
Mermaid `<script src>` the builder injected) —
`previewDiagramsAttr()` in `docs/src/playground/deck-preview.js`, called by the two
preview frames and the Stage window, and by nothing else. A document we did not assemble
(a hand-rolled Marp page, marp-vscode's own preview) never gets it — measured: no
`data-lattice-diagrams` on `<html>` in a real marp-vscode preview, at either security
level. **"And therefore keeps showing the source" is a step too far, and driving it is what
showed that**: this rule is not the only one that can hide a fence, and on that host at
security = Disable the older settle-state rule hides it anyway (§ 8 of the
fence-flash note). What the absent stamp buys is that the ANTI-FLASH rule cannot fire
there; so do the CLI export and the `.html` player builder, which is what keeps a
fence the CLI could not substitute readable rather than blank. **No document whose bytes
the author keeps stamps** — two build through this same `buildSrcdoc` with the runtime and
would otherwise, so both pass `diagrams: false`: the offscreen RASTER capture
frame (rasterized through `html-to-image`, which copies the COMPUTED style onto its clone,
so a `visibility:hidden` this rule applied is baked into the .pdf / .png / .pptx) and the
desktop VECTOR PRINT document (mounted off-screen and handed straight to `print()`). The
print PREVIEW cells beside it do stamp, correctly: those are watched. Which caller is
which is a census, not a convention — `deck-preview.test.js` fails on a `buildSrcdoc` call
site nobody has classified, because the print document was missed exactly once and three
documents said otherwise. Driven on the real Share → Webpage export with the bundle 404'd:
the exported `<html>` carries no `data-lattice-diagrams`. It has to be in the MARKUP, not
set by script at boot: the window this covers starts at the first paint of a full document
write.

**What that opt-out does NOT buy, and it was only found by driving it.** The same export
still showed an empty slot when Mermaid failed, through the OLDER settle-state
rule (which hid a tagged `<pre>` in every state but `error`): `bootstrap()` tags every
fence `pending` before it can know whether Mermaid will arrive — deliberately, since that
covers the load window — and nothing un-tagged them when the answer turned out to be
never. **Fixed in #2092, and the fix is the state below.**

### A label longer than 500 characters is refused

Mermaid renders labels through `marked`, and marked's lexer is super-linear on some short repeated
shapes: `[a](` repeated 2,000 times (8 KB) took 22.5 s in the marked 16.4.2 that Mermaid 11.14 ships,
44 KB took 88.7 s, and `*a ` repeated 8,000 times still took 8 s on marked 18, so upgrading does not
fix it. Deck text reaches it: a markdown string (``A["`**bold** text`"]``) goes to `marked.lexer` in
every diagram type, and mindmap, kanban and architecture send their plain labels there too. Once a
render starts, nothing in the live preview can stop it, so one pasted fence could freeze the Studio.

So both render paths refuse a fence with an over-long label before Mermaid sees it. The check lives
in ONE place, `lib/plugins/mermaid/shared/label-length.js`, and measures labels ACROSS lines, because
Mermaid's lexers let a label cross them:

- every `"…"` span, in every diagram type (a markdown string is one);
- in mindmap, kanban and architecture, also every bracket label (from `[` `(` `{` to the next closer)
  and every line. A long line in any other type is not a label (an xychart data row, an init
  directive) and is never refused.

The CLI bake (`runMermaidWorker`) degrades a refused fence to its source with a warning; the browser
pass (`renderDiagramJob`) shows the error box with the same message and never calls `mermaid.render`.
The longest label any shipped fence holds is 83 characters, so the cap is six times that.

| measured on a real CLI render (one-slide deck) | before | after |
|---|---|---|
| flowchart, one 8 KB markdown-string label | 26.7 s | 1.8 s (refused) |
| mindmap, one 16 KB label over 20 short lines (the checker's bypass of a line-only cap) | 16.7 s | 1.7 s (refused) |
| mindmap, 95 labels of `![a](` just under the cap (48 KB, the worst a fence can hold) | — | 5.8 s, drawn |
| a small diagram, for scale | 1.75 s | 1.75 s |

The last real row is the bound per fence; there is no bound per deck, so a deck of many such fences
costs that many times over, but no single label can stall a render for minutes.
`test/unit/mermaid/label-length.test.js` pins what is refused and marked's time at the cap, and
`test/unit/runtime/diagram-queue.test.js` pins that the browser queue never starts a refused fence.

### When Mermaid never arrives: `unavailable`

A fifth state, and the reason it exists rather than simply removing the attribute. **The
states are the plugin host's** (`data-lattice-settle`, lib/plugins/host-browser.mjs, since phase
D's browser half): the runtime writes them on the fence's `<pre>` beside
`data-lattice-hydrate="mermaid"`, so every capture — the Studio export, the CLI's barrier — waits
on a diagram through the one selector it waits on a plot with (`PENDING_FIGURES`). Until then
they were Mermaid's own `data-mermaid-state`, with `rendering` for today's `hydrating` and
`data-mermaid-final` for `data-lattice-final`.

| state | what it means | what the slide shows |
|---|---|---|
| *(untagged)* | the runtime has not reached this fence | nothing, under `[data-lattice-diagrams]` |
| `pending` | tagged, waiting for Mermaid or for its turn in the queue | nothing |
| `hydrating` | handed to `mermaid.render` | nothing |
| `rendered` | the SVG is in the sibling `.mermaid` box | the diagram |
| `error` | Mermaid parsed the diagram and rejected it | the source, plus a themed error block |
| `unavailable` | **Mermaid itself never became real** — a 404, a CSP block, a stub host | the source |

`giveUp()` in `lib/runtime/index.js` writes it, and it is the ONLY thing that does.
Un-tagging instead would have been wrong three ways, all of them silent: the anti-flash
rule above withholds an UNTAGGED fence's ink, so the source would have gone invisible in
precisely the documents that stamp; `wrapFences` skips a tagged `<pre>` and its selector
matches the defanged `language-mermaid-source` class, so the next pass would re-tag and
re-hide it; and the Studio's export capture reads the state to know a fence has SETTLED,
so a failed diagram would burn the bake's whole 12s budget before shipping the blank
anyway.

**Three arms decide when to give up, and the fast one is why the print document works.**
The Studio's desktop print path waits `load` + 450ms and never waits on diagrams, so a
release on the ten-second deadline would be far too late for it:

0. **The plugin host told us.** No Lattice builder writes a Mermaid tag any more: when a
   document holds a fence and no host wrote one, the runtime asks the plugin host for the
   library — the Mermaid plugin's `payload`, `mermaid.min.js`, fetched beside
   `lattice-runtime.js` (`ensureLibrary`). The runtime inserts that script at `DOMContentLoaded`,
   before the window's `load` — which waits for it — so a 404 fails it, and gives up, before `load` fires, which is what the
   print path needs (`test/integration/mermaid/mermaid-unavailable.test.js` reads the state AT
   `load`). A runtime with no `<script src>` (inlined) has nothing to load beside and keeps the
   deadline.
1. **The document already told us.** A host that writes its own plain `<script src>` for
   Mermaid *before* the runtime's tag (the Export-to-Marp kit does), so a markup-authored classic script that
   precedes ours has had its turn by the time we run — it ran, or it failed. One sitting
   there with nothing real on `window.mermaid` is a broken promise, decided synchronously
   on the first tick. The question is asked as **document position against our own
   `<script>`** (captured at module scope, where `document.currentScript` is still
   readable), *not* from `readyState` — which flips to `interactive` before deferred
   scripts execute, so an earlier version of this arm called a still-loading `defer` tag
   settled and released the fence while Mermaid was on its way. A document with NO such
   tag never promised anything and falls through to the deadline; so do `async` and
   `defer` tags, and so does an inlined runtime, which has no `<script>` to anchor to.

   **The residual, because it is real and unfixable from here:** a script inserted *by
   JavaScript* with `async = false` into `<head>` also precedes our tag and has *not* run,
   and no platform signal separates it from a parser-inserted one. Measured — same
   document, insert into `<head>` releases the fence, insert into `<body>` does not. No
   caller in this repo does that, and the damage when one does is bounded without extra
   machinery: driven on that exact document, the give-up fires and the diagram still lands
   (`state=rendered` at 1577ms for a Mermaid served at 900ms), because the runtime already
   re-runs on later DOM activity. A `load` listener that reclaimed directly was written,
   measured against that arm, changed nothing, and was deleted rather than shipped
   unproven.
2. **`MERMAID_WAIT_CAP` frames** — the responsive arm, unchanged.
3. **`MERMAID_WAIT_MS` on the wall clock** — because `requestAnimationFrame` is throttled
   in a backgrounded tab and does not run at all in a document nothing is painting, which
   describes both offscreen export frames. A frame budget that never advances never gives
   up.
**Giving up does NOT touch `data-lattice-diagrams`**, and the reasoning is worth keeping
because the opposite shipped for one commit. Dropping it looks right — it is the
document's promise that something will draw a fence, and the promise has just been
falsified. But the rule it gates cannot fire in any host that stamps: the preview cascade
scopes it to `article.lattice > section [data-lattice-diagrams] …`, which wants the
attribute *inside* a slide while it lives on `<html>`. So the removal protected nothing,
and nothing restored it. That scoping is a separate, pre-existing defect
(`engineering/decisions/2026-09-05-diagram-fence-flash.md`).

If Mermaid turns up late, `initAndRun` puts released fences back to `pending` — **after**
its `themeSettled` guard, and only for fences it can render. Reclaiming *is* hiding, so a
pass that reclaims and then declines to walk leaves a blank where the source was: with the
reclaim ahead of that guard, a host whose palette vars never resolve hid the fence on every
pass and rendered on none. And if the walk then *fails*, a reclaimed fence goes back to
`unavailable` rather than to `pending`, because a retry that will re-fail the same way is
not worth taking the author's source for.

Driven on both artifacts — the real Studio, Share → Webpage and Share → Print deck, with
Mermaid cut off at the network (`docs/e2e/mermaid-unavailable-export.spec.ts`), and on the
shipped runtime plus the shipped stylesheet in real Chromium
(`test/integration/mermaid/mermaid-unavailable.test.js`).

Two wrong versions of that gate shipped before this one, and both are worth knowing
because both looked right:

- **Ungated.** The rule matched anywhere the stylesheet did. The Mermaid bake (`mermaid.bake.js`)
  (`lattice.js`) substituted only ```` ```mermaid ```` at the time, so a
  `~~~mermaid` fence reached the exported HTML unsubstituted with the runtime stripped —
  and the author's only signal that the CLI never drew their diagram became an empty slot,
  in export bytes. (That substitution gap is closed now — see §5.1 — but the gate stays:
  the CLI can still fail to draw a fence for other reasons, and an empty slot is the wrong
  way to say so.)
- **Gated on `data-lattice-runtime`.** That is a name `lib/runtime/index.js` has always
  written on `document.documentElement` at boot, so the rule switched itself on in every
  document the runtime booted in — precisely the set it was meant to spare. On a host with
  the runtime and no Mermaid (the markdown-preview stub, a 404, a CSP block) a fence
  arriving after boot was hidden permanently.

Both were caught by an independent checker, driven, before merge.

**A diagram the runtime has already rendered comes back in the SAME TASK as the swap
that brought its slide in.** A host that re-renders a slide — the Studio on every
keystroke, marp-vscode on every edit — replaces the `<section>` wholesale, and the
fresh `<pre>` reaches `initAndRun` only through a 150ms-debounced observer. That
debounce is right for RENDERING (re-rendering a deck's diagrams per keystroke is
what it exists to prevent) and wrong for a diagram already sitting in
`mermaidSvgCache`: paying it 150ms late is what an author sees as the diagram
blinking back to its source. So `replayCachedFences` runs from the observer callback
itself — a microtask, before the frame that swap produces — tags the fences and
returns any SVG already held. Everything it cannot settle stays pending for the
debounced pass. It reuses the runtime's own cache and key, so a slide whose palette
differs misses here exactly as it misses there.

**And when the SOURCE changed, it holds the diagram already on screen.** A cached SVG can
only answer a fence whose source is byte-identical — which is every keystroke EXCEPT the
ones an author types into the diagram itself. For those the cache misses by definition, and
the slot used to show the raw source and then (after the rule above) nothing, for the ~200ms
the render takes. `adoptOutgoingDiagrams` runs straight after the replay, in the same
observer callback, and takes the outgoing `<svg>` out of the `MutationRecord`'s
`removedNodes` — the DOM the host just threw away is still reachable there — and MOVES it
into the fence that replaced it. The `<pre>` is left `pending`, so the debounced pass still
renders the new source over the top: the held SVG is a placeholder with a render already
queued, never an answer. It refuses five cases, because each would be a wrong diagram
rather than a slow one. The load-bearing one is THE HOST'S WORD: hold only on a swap the
host stamped `data-lattice-swap="in-place"` on `.lattice` before writing. Both preview hosts
replace slide DOM in ONE mutation, so from inside the frame an edit and a navigation to
another slide are identical — same node count, same fence count, same scope key — and only
the caller knows which happened. No stamp means no hold, so an untaught host (marp-vscode,
any embedder) gets an empty slot rather than a wrong diagram. The runtime reads the stamp
once and REMOVES it, so it can never describe a burst it was not written for.

**What the host has to prove is that the slide is the same, not that its POSITION is.** Both
hosts compared position first, and every operation that keeps a slide's index while changing
which slide is there was licensed to hold: deleting a slide (the active index is clamped, so
it does not move), reordering, restoring a checkpoint, opening a different deck of the same
length. The Studio's own Delete-slide button painted the deleted slide's diagram over its
replacement for 136ms. `lib/core/swap-kind.mjs` is the shared answer both hosts now ask —
`deckContextKey` + `swapKindForSlide` for the single-slide host, `sectionSwapKind` for the
filmstrip — and it asks what an edit actually is: **everything except the slide on screen is
byte-identical to the last render.** A deck of ONE slide compares nothing that way, since the
shown slide is the one excluded, so the host also supplies a `deckId`; without one, a
one-slide deck is an unknown. Anything that cannot be proved an edit is a reflow, which costs
a held diagram and never risks a wrong one.
A TEXT-SIMILARITY TEST WAS TRIED HERE AND IS WRONG: it scores shared BOILERPLATE, so all
twelve ordered pairs of `examples/mermaid-init-merge.md` — four slides whose whole point is
that one graph renders differently under different `%%{init}%%` lines — score 0.68–0.82 and
would each have held the others' ink.
Beside the host gate: a different NUMBER of fences either side, a different `diagramScopeKey`
(the slide's palette changed, so the held ink is the old band's), an arrival that is not
`pending` or whose slot already holds ink, and a document with no Mermaid (the same guard the
replay opens with — a held SVG nothing replaces is permanently stale).
Pairing is node for node, not flat across the record, and a record whose added and removed
node lists differ in length is refused outright: `patchSections`' other branch rebuilds the
whole filmstrip in ONE record, where a flat walk would let a fence inherit ink from another
slide whenever the counts happened to agree.

**A DONOR IS ANY FENCE WHOSE SLOT HOLDS INK, including one a previous hold filled.** That
chaining is what makes the feature work while somebody types. A hold leaves the `<pre>`
`pending` on purpose, so during a burst every keystroke after the first finds a placeholder
rather than a `rendered` fence — and while the rule was `rendered`-only, the hold covered
exactly one character and the slot was empty for the other 87% of the burst (62 of 71 painted
frames, typing 8 characters at 120ms on the built Studio). The rule existed to stop ink
travelling ACROSS slides, which the host stamp now prevents outright: a rail click is a
reflow and adoption has already returned, so chaining under `in-place` stays on one slide by
construction.

**One debounce, not two.** The 150ms buys coalescing — consecutive keystrokes collapsing into
one `mermaid.render` on a strictly serial queue. A second, shorter delay for a fence nobody
had seen yet was tried and cut: it was never gated on the swap kind, so it fired on
NAVIGATION and dispatched an eager render for every diagram slide reached from a non-diagram
one, leaving the slide the author landed on queued behind them. It bought 236ms → 207ms with
the blank-frame count unchanged at 10, which is nothing a viewer can see.

**The frame must not break the tag-at-once rule.** `runPass` used to call `requestMermaidLibrary()` and return; for an in-page load the load's arrival schedules the pass, but a draw frame answers `ready` immediately (it installs the stand-in synchronously), so nothing ran the pass and the fence stayed untagged, its source visible, until a later mutation. Measured on the built Studio with `diagram-flash-bench --scenario nav`: 99 painted frames of source on the first diagram, against 10 in the page. `runPass` now re-enters when the answer is `ready`; after: 11 source frames, 270 ms to the diagram (651 ms in the page), and `edit` / `edit-burst` still 0 source, 0 blank. `docs/e2e/draw-frame-preview.spec.ts` pins the tag within 1.5 s.

Numbers for all of it, the `--scenario edit` / `edit-burst` arms that measure the case a
cache cannot answer, and why the previous diagram was never held on any earlier build:
`engineering/decisions/2026-09-06-diagram-edit-holds-the-last.md`.

The key is why this took two attempts, and the trap is worth knowing:
`diagramScopeKey` reads the section's inline style, and the RUNTIME writes to that
style (`patchSectionGeometry` stamps `--_sec-1cqi`/`--_sec-1cqh`; a `logo:` deck gets
`--logo-*`). Touching it also makes the browser re-serialize the rest with a space
after every colon. So one slide produced two different keys either side of the stamp,
and the replay missed every time. The key now drops runtime-stamped properties
— on both halves: the style half (the geometry stamp, the deck-logo placement, the FIT
agent's scale) and the class half (the overflow / clip / fit / illegible watcher marks)
— and normalizes whitespace while **preserving declaration order**
(`normalizeScopeStyle`), which is also why a re-serialized section no longer misses the
cache on the ordinary path. Order is preserved rather than sorted on purpose: sorting
discards last-one-wins, so two styles resolving to different colors would share a key. Numbers, the
instrument (`cd docs && npm run bench:flash`) and the options not taken:
`engineering/decisions/2026-09-05-diagram-fence-flash.md`.

A hand-written `<div class="mermaid">` renders on NEITHER path and is a silent
no-op: the emulator's pre-pass matches fences only
(the mermaid plugin's bake, `lib/plugins/mermaid/mermaid.bake.js`), and the runtime picks up
`pre > code.language-mermaid` and treats a sibling `div.mermaid` purely as the
SVG *target* it inserts itself (`lib/runtime/index.js`). Earlier advice here to
prefer that div over a fence was wrong; use the fence.

## 5.1b A flowchart turns for a tall box — a portrait slide, or a tall pane

A `flowchart LR` (or `RL`) on a portrait slide is rewritten to `TB` (or `BT`) before Mermaid
lays it out, so a wide graph flows down the tall frame instead of shrinking into a strip
(`lib/plugins/mermaid/shared/reorient.js`). Every other diagram keeps its source.

A fence in a PANE turns for the pane's box, not the slide's. The engine stamps each
`<lat-pane>` with its own orientation, and both render paths read that stamp-shape:

- the CLI bakes fences before the engine renders, so the Mermaid bake (`mermaid.bake.js`) asks the engine
  (`paneOrientations` in `lib/engine/doors.js`, the same carve and box `renderPane` uses). The answer carries
  each pane's SOURCE LINES, and a fence takes the orientation of the pane whose lines hold it.
  A slide index would not do: `_focusSteps` rendered one slide as several sections (until
  2026-11-09, and `split: headings` still does), and a first cut that joined on slide index turned
  a wide pane's flowchart below one;
- the browser runtime (`fenceJob`) reads `data-orientation` off the fence's own `<lat-pane>`.
  The engine's stamp is the answer there too: the runtime re-stamps a SECTION from its
  measured shape (`stampOrientation`), never a pane, so a pane's fence does not follow a
  section re-stamp.

**Few panes are tall.** A diagram pane cannot go below 35% (a narrower one splits the slide),
and a 35% pane is portrait only under a bare headline: an eyebrow or a subtitle makes it
square, and a Key Insight, or an eyebrow and a subtitle together, make it landscape. The
direction follows the BOX's shape, not the diagram's, so a long chain in a near-square pane
stays small either way; a pane's diagram also still scales into its box, so its labels run
smaller than on a full slide (`followups.d/2376-p2-size-chart-viewbox-to-the-pane.md`). Demo:
`examples/panes-mermaid.md`.

**The type-floor probe reads Mermaid's labels.** Mermaid draws its labels as `<foreignObject>`
HTML, and Chromium scales that HTML with the viewBox like any SVG child. `probeFigureLegibility`
(`lib/core/overflow-probe.js`) sizes each label leaf as its computed `font-size` times its real
on-page scale (`getBoundingClientRect().height / offsetHeight`), so a diagram that shrinks its
labels under the floor gets the export's `⚠ TYPE FLOOR` line and, at
`--overflow-marker=author`, the "Text too small" tab, on a slide or in a pane. The panes in
`examples/panes-mermaid.md` measure 11.6–14.2px against a 7.2px floor and stay quiet; a tall
ER chain in a wide slot (`mermaid-sketch-labels` slide 5) measures 5.5px and is tagged. Only a
label with no laid-out box still reads "not measured".

**A pie's text is set in the diagram's own units, so the slot scales it.** `lib/plugins/mermaid/shared/mermaid-theme-map.js`
sets `pieLegendTextSize` to 20px and `pieSectionTextSize` to 22px. A Mermaid pie is 450 units tall and
the slide hands it a height, so on a `diagram` slide with a Key Insight callout (a 273px-tall pie on a
720px slide, scale 0.607) the legend draws at 12.1px and the wedge percentages at 13.4px. They were 13px
and 14px, which drew at 7.9px and 8.5px, barely above the 7.2px floor and well under the chart-family pie's
19px key labels. Mermaid spaces legend rows 22 units apart and offers no config for it, so 20px is the
largest legend size that keeps a clear gap between rows. Demo: `examples/mermaid-pie-legibility.md`.

## 5.2 Node Shapes Reference

| Syntax     | Shape             | Use For             |
| ---------- | ----------------- | ------------------- |
| `root`     | Default           | Auto                |
| `((Text))` | Circle            | Emphasis nodes      |
| `(Text)`   | Rounded rectangle | Leaf nodes / items  |
| `[Text]`   | Square            | Category nodes      |
| `{{Text}}` | Hexagon           | Root / group nodes  |
| `)Text(`   | Cloud             | Ideas / concepts    |
| `))Text((` | Bang              | Alerts / highlights |

Use different shapes for different hierarchy levels to aid visual scanning.

## 5.3e The node look — `drawing: sketch` reaches the diagram

A deck in `drawing: sketch` (or the legacy deck-wide `class: sketch`) bakes Mermaid's
native **hand-drawn** node renderer, so the diagram is drawn by the same hand as the
slide around it. Mermaid 11 bundles rough.js for this; the engine turns it on by
emitting `look: 'handDrawn'` in the init config.

`resolveDiagramLook` (`lib/core/diagram-look.js`) is the single answer, the sibling
of `resolveDiagramBand`. Like the band, it must be decided BEFORE mmdc runs: `look`
swaps the whole node renderer (`g.node > rect` becomes
`g.rough-node > g.basic.label-container > path`), so no later CSS rule can apply or
undo it. The rule, in precedence order:

1. **Texture wins.** A palette that routes categories through `--cat-N-texture`
   renders classic, always — see below.
2. **A slide naming a mode token owns its look.** `_class: no-sketch` opts one slide
   out of a sketch deck; `_class: sketch` opts one in on a plain deck.
3. **Otherwise inherit the deck** (`drawing:` first, then a deck-wide `class:`).

A deck that resolves to classic emits **no `look` key at all** rather than the
explicit default, so its directive stays byte-identical to what it emitted before
the look existed.

### Coloring a rough node — use `stroke`, not `fill`

A rough node **has no fill.** rough.js emits two paths, both carrying `fill="none"`:
the first is the "fill" (a bundle of stroked hachure lines), the second is the
outline. So the categorical cycle in `mermaid.css` paints rough nodes with `stroke`.
Both wrong turns look like a CSS typo and are worth knowing:

- setting `fill` on the parent `<g>` does nothing — the paths' own `fill="none"`
  attribute means there is nothing to inherit;
- setting `fill` on the paths turns each squiggle into a filled blob.

### Why texture palettes keep crisp shapes

On `a11y-*`, `onyx` and `concrete`, categories are told apart by **pattern**, not
hue — the M1 redundant-encoding channel (`engineering/textures.md`) that a
color-blind or monochrome reader depends on. A pattern paint-server sampled through
a 4px variable-width stroke reads as speckle, not a tile (the same reason the sankey
bands take no texture), so the channel cannot survive the hand look.
Measured on `a11y-deuteranopia`: four distinct tiles collapse to four grays 5% apart.

Rule 1 is therefore checked FIRST, ahead of the per-slide pin — a deck cannot opt
back in one slide at a time. Style does not outrank an accessibility affordance.
Those decks still get the hand type everywhere else; only the diagram shapes stay
machine-drawn.

### The type comes too, and it is a SEPARATE answer from the shape

Diagram **labels** render in the hand face on a sketch deck (#1674). That is not a
second sketch rule — `base.sketch.css` re-points `--font-body` to `--sketch-font-body`,
and the diagram map reads `--font-body`, so the type follows the token like everything
else on the slide.

The two answers come apart on purpose, and the split is worth holding on to:

| | hand SHAPE (`resolveDiagramLook`) | hand TYPE (`resolveDiagramHandType`) |
|---|---|---|
| `drawing: sketch`, ordinary palette | ✓ | ✓ |
| `drawing: sketch`, `a11y-*` / `onyx` / `concrete` | ✗ rule 1 | ✓ |
| `drawing: sketch`, `--print` band | ✗ rule 1 | ✓ |
| `_class: no-sketch` on a sketch deck | ✗ | ✗ |
| `_class: sketch` on a plain deck | ✓ | ✓ |

Rule 1 exists because a per-category PATTERN cannot survive being painted through a
hachure stroke — that is about the redundant-encoding channel and says nothing about
type. So a texture deck in `drawing: sketch` gets **hand labels inside machine-drawn
nodes**, which is what "those decks still get the hand type everywhere else" above has
always meant. `resolveDiagramLook` calls `resolveDiagramHandType` rather than
repeating rules 2 and 3, so the two cannot drift.

### Which families the hand SHAPE reaches — measured, not assumed

**EIGHT, not four.** This section said four (flowchart, state, class, ER) and named mindmap
among the families that "ignore `look` entirely". Both were wrong: `mindmap` and
`requirementDiagram` go through rough.js too, and Mermaid 11.17 moved `C4Context` across
(re-measured 2026-11-06, when the vendored Mermaid went from 11.14.0 to 11.17.2; the class
diagram's `aria-roledescription` also changed from `class` to `classDiagram`). Mermaid 12
moved `block` across (re-measured 2026-11-10, when the vendored Mermaid went from 11.17.2 to
12.3.0). Measured by rendering every
family twice, `look: 'handDrawn'` against the default, and counting rough nodes in the
output — `test/integration/mermaid/diagram-look-support.test.js` pins the result so the
list cannot rot again.

| honors `look: handDrawn` | ignores it |
|---|---|
| `flowchart` · `stateDiagram-v2` · `classDiagram` | `sequenceDiagram` · `gantt` · `pie` · `journey` |
| `erDiagram` · **`mindmap`** · **`requirementDiagram`** | `timeline` · `quadrant` · `sankey` · `xychart` |
| **`C4Context`** (since 11.17) · **`block`** (since 12) | `packet` · `architecture` · `gitGraph` |

**C4 relationship labels (2026-11-06).** Mermaid's `drawRels` places a label at the line's
midpoint plus half the label's own width and height, so labels drift into the target box or onto
the arrowhead. `mermaid.styles.css` cancels that offset (`transform-box: fill-box` with
`translate(-50%, …)`), lifts the label just above the line, and gives it a halo in `--bg`.
`drawRels` draws an optional `[technology]` line its font size plus 5px below the label, so with
one present the stylesheet lifts that line by the gap into the label's slot and the label one line
higher (a `:has(+ text)` rule). `test/integration/mermaid/diagram-look-support.test.js` fails the
day Mermaid fixes the offset itself (drop the translate then), changes the technology line's gap,
or moves the C4 palette keys. A label
whose line runs *behind* a box (a relationship that skips a row) still lands on that box; that is
the diagram's layout, fixed in the source.

Two entries in the right column look like they honor it and do not: `gitGraph` and
`architecture-beta` emit *different bytes* under `handDrawn`, but the difference is a
random commit hash and an Iconify element id respectively — no rough geometry. Anyone
re-deriving this table by diffing SVGs needs to count rough nodes, not compare bytes.

Everything in the right column stays crisp on a sketch deck until Mermaid migrates it —
but every family gets the hand TYPE. Not from one lever: `themeVariables.fontFamily` is
the global one, and it is joined by mermaid's separate TOP-LEVEL `fontFamily` and by the
28 per-block `*FontFamily` keys that c4 / journey / sequence / timeline read instead
(§5.3e). A sketch deck therefore speaks in one voice everywhere and draws by hand wherever
Mermaid can (#1674).

## 5.3f Where the preview draws a diagram (the sandboxed draw frame)

A live preview in the Studio or the Playground does not run Mermaid in the page that holds your deck. The preview frame
holds a **stand-in for `window.mermaid`** (`lib/plugins/mermaid/mermaid.draw-shim.mjs`) and the runtime's Mermaid pass
(`mermaid.hydrate.js`) runs unchanged on top of it: same render queue, same per-palette `initialize`, same SVG cache, same
gantt turn, same settle cap. The stand-in answers the three calls the pass makes (`initialize`, `render`,
`mermaidAPI.getDiagramFromText`) by sending the definition, the config for its palette and the page width to the embedding
page's draw host (`docs/src/lib/preview-draw-host.ts`, which lists the kinds it offers), which hands them to a **sandboxed frame**
(`lib/packages/draw-frame-core.mjs`; `sandbox="allow-scripts"`, an opaque origin, `connect-src 'none'`).

**The frame loads Mermaid's ES modules by URL; it does not inline the library.** The first cut inlined the 3.1 MB single file into the
frame's `srcdoc` and cost a fresh page's first diagram about 1.0 s more than drawing in the page (2.3 s to 3.4 s). A CPU trace named the
cause: the page's HTML parser tokenized 3 MB of script text (`ParseHTML` 591 ms against 8 ms) and the bundle then evaluated as one 350 to
500 ms task, which also blocked the main thread in the in-page path. Mermaid's own ES build (`mermaid.esm.min.mjs`) evaluates a 28 KB core
and imports the chunks a diagram type needs when it draws one (the first drawing's 23 preloaded files are 721 KB raw and 192 KB gzipped, measured in review). The
frame is a small `srcdoc` (two inline scripts: a boot module that imports the entry by its absolute URL, and an import map), its policy
names the ONE directory the modules come from (not `'self'`, which is the whole site) and the engine's font folders, and the import map's
`integrity` carries the SHA-256 of every module, which a browser that supports it enforces. The files are vendored
(`lib/plugins/mermaid/vendor/esm/`, 82 files, 3.1 MB, pinned by tree hash in the manifest like every other copy) and staged under
`frames/mermaid/` (`docs/scripts/sync-playground-assets.mjs`); the per-file digests and the first drawing's `modulepreload` list are
generated into `lib/plugins/draw-frame-libraries.generated.mjs`. A module loaded by an opaque-origin frame is a cross-origin fetch and needs
CORS: GitHub Pages (production) sends `Access-Control-Allow-Origin: *` itself, the Cloudflare previews read `docs/public/_headers`, and the
local dev and preview servers are set in `docs/astro.config.mjs` (with Vite's own CORS middleware off, which otherwise rewrites the
header on a 304 and breaks the next request from the frame).

What comes back is text from a frame that ran a library over an author's definition, so it is untrusted. The host sanitizes
it with the **diagram profile** (`lib/core/sanitize-diagram-svg.mjs`): the slide profile's rules, but `<style>` and
`<foreignObject>` admitted, because every Mermaid figure is made of them. Each `<style>` that survives passes
`sanitizeStyleText` and loses any `@import`. `test/integration/export/draw-frame-mermaid.test.js` draws 48 diagrams through the real
module-loaded frame (the system-design deck, the plugin fixtures and the diagram gallery), requires the sanitizer to change none of them,
requires the answer to equal the single-file bundle's byte for byte (random ids and an `<img>` label aside), refuses a changed module, and
shows a module outside the policy's directory is never even requested.

**What the stand-in replaces.**

| In the page, the library did | In a preview with a draw host, the stand-in does |
|---|---|
| measure text in the deck's fonts | the frame loads the font faces named in the config's `fontFamily` itself, from the engine's own font folders its policy names |
| bind a flowchart's or class diagram's tooltip | a plain hover binder over the `title` the library puts on each `g.clickable`; the tooltip takes the diagram's own palette rule |
| bind a gantt's `click` link | the frame sends the chart's links with its drawing (`db.getLinks()`), the host keeps `http(s)`, `mailto:`, `#`, `/` and `.` targets, and the binder opens one in place |
| run a click CALLBACK | nothing: at `securityLevel: 'strict'` the library's own callback path returned early |

**What does not change.** The CLI export, the plain `.html`, the player, `--fluid` and Export-to-Marp have no host page, so
they load the single-file library as always. The Studio's own exports (PDF, PNG, PPTX and the Webpage bake) draw in-page as well: each
capture frame sits in a `data-lattice-export="capture"` element (`createCaptureFrame`), and the runtime's draw-host lookup skips a frame
inside one, so what they bake is the library's own answer and not a sanitized copy of a frame's (a frame's policy allows no images, so a
node with an `<img>` label would size differently there).

**What the frame does not isolate.** In Chromium a sandboxed frame from the same site runs on the page's own thread. A definition that
is CPU-bound for a long time (measured in review: a 14.5 KB mindmap of 1,200 nodes blocked the page for 33 s, a 33 KB state diagram for 17 s)
freezes the Studio tab, and the host's 15 s timeout cannot fire until the work returns. The in-page library froze it the same way, so this is
not new, but the frame does not fix it either. Only a frame served from another site gets its own process (measured above), which needs a second host; the owner ruled that out (2026-10-21).

**When the frame cannot load.** The boot module imports the entry with a dynamic `import()` and posts `failed` if it cannot, so the host
learns at once instead of waiting out its 30 s open timeout. The host then drops Mermaid from the list of kinds it offers (`kinds` is read
on every pass), and the next preview frame loads the library into the page as it always did. A lazily imported chunk that fails (offline, or a
deploy removed the folder) closes the frame, because a browser keeps a failed import, so the next draw opens a fresh one.
The figure that was drawing when the failure hit shows an error until the next edit.

**What it does not get: the service worker and the HTTP cache.** An opaque-origin frame cannot register or use a service worker, and
Chromium keys its HTTP cache by the frame's origin, so the modules are fetched again on every page load (measured in review: a module served
`immutable` still reached the server on each of three loads). The in-page library came from the service worker's cache after the first visit.
The cold-cache numbers below therefore do not cover a returning visitor, and the offline Studio falls back to the in-page library only
after the first failed draw. A frame served from a second origin with `allow-same-origin` would get its own cache, service worker and
process; the owner ruled a second origin out (2026-10-21), so this stays as it is (see the decision note).

**What it costs and what it saves** (real Studio, headless Chromium, local preview build, 10 interleaved runs per path, medians with ranges;
editor change to first diagram): first visit 1414 ms (1268 to 1654) drawing in the page, 1342 ms (1082 to 1493) in the frame; returning visit
1112 ms on both; an edit redraw 652 ms (609 to 719) in the page, 670 to 825 ms (633 to 1139) in the frame. The spread in the frame's redraw is the
Studio's own deck-wide diagram check loading `mermaid.min.js` (857 KB, `mermaid-parse`) into the Studio page on the first edit in about
40% of runs; that load is there before and after this measurement. Since owner decision D1 A (2026-10-21) the check draws each diagram through the frame as an ordinary draw job and the page loads no Mermaid (the plugin's `check` role, `lib/plugins/mermaid/mermaid.check.mjs`, run by `docs/src/components/studio/plugin-checks-run.ts`); the numbers above predate that change. An earlier CPU trace of one condition (1779 to 1366 ms, prose deck 885 ms) overstated the first-visit
gain. The page warms the frame when a deck holds a fence, so it overlaps the preview's own start.
Typed edits, which are what a person feels (median keystroke in a diagram label, real Studio, headless Chromium, flat at 1, 5 and 20 diagrams): about 300 ms
drawing in the page and 390 to 410 ms in the frame, so the frame adds a constant of about +50 ms (about 17 to 30%). A V8 CPU profile over 8 keystrokes puts it on
the main thread in pieces: Mermaid's module build running a little slower than its minified bundle (~+11 ms), sanitizing the returned drawing (~+8 to 10 ms, the
sandbox's price) and frame, host and stand-in glue (~+15 to 20 ms). The frame shares the page's thread in headless Chromium's default build. With Chrome's `IsolateSandboxedIframes` and `--site-per-process` on, it ran in its own
process and a keystroke took 299 ms against 305 ms without (243 ms in the page), so the cost is the round trip, not contention for the thread. In a plain page
Mermaid's module build renders about 25% slower than its minified bundle (about 21 ms against 16 ms), which is the Mermaid share of the gap. Owner decision D1 B (2026-10-22)
asked for an optimization attempt; no change was found that pays for its risk (a font-rule cache would save about 2.5 ms and can go stale), so the cost stays. A whole-document replace re-renders the whole deck and grows with deck size in both modes, with or without diagrams.
What is left over the prose floor (about 480 ms) is the preview's own start and the first draw, all on the one main thread: only a frame
in another process would run in parallel (a frame served from a different site is isolated by the browser; measured 13 to 48 ms of
parent-thread blocking against 330 to 590 ms for a same-site frame), which needs a second host; the owner ruled that out (2026-10-21).

### Colors: the plugin's aliases of the palette's core

A palette declares no Mermaid color (token system 1.0, #3562). The plugin's document-level sheet,
`lib/plugins/mermaid/mermaid.global.css`, names each color it uses as a plain alias of one core role:

| Alias | Reads | Job |
|---|---|---|
| `--mermaid-stroke` | `--muted-mark` | node, actor and box outlines; axes |
| `--mermaid-line` | `--text-heading` | edges, arrows, connectors |
| `--mermaid-active` / `-mark` | `--warn-mark` / `--warn` | a gantt task in progress |
| `--mermaid-done` / `-mark` | `--mute-mark` / `--mute` | a finished gantt task |
| `--mermaid-critical` / `-mark` | `--fail-mark` / `--fail` | a critical gantt task |
| `--mermaid-today` | `--warn` | the gantt's today line |
| `--mermaid-note` | `--bg-alt` | a sequence note |
| `--mermaid-container` / `--mermaid-subcontainer` | a 5% wash of `--text-heading` over what is under it | a cluster, a state body / a box nested in one |
| `--mermaid-container-edge` / `--mermaid-subcontainer-edge` | `--muted-mark` / `--text-secondary` | their edges |
| `--mermaid-ticket` / `--mermaid-on-ticket` | `--bg` / `--text-heading` | a kanban ticket, an opaque card on its category column |
| `--mermaid-on-container`, `--mermaid-on-subcontainer` | `--text-heading` | their labels |

A gantt bar does NOT paint the three state aliases: `mermaid.styles.css` § GANTT gives every bar its
SECTION's pale fill and that category's edge, like any diagram's nodes, and shows status in the outline (done
dashed and lighter, active heavier, critical thick with bold text). The aliases still feed Mermaid's
`themeVariables`, so a host without the sheet keeps sensible solids. Words inside a bar are `--on-cat-pale`; a
label set outside its bar sits on the canvas and takes `--text-heading`. A palette may declare any `--mermaid-*` token to tune its diagrams; its `:root` loads after the plugin's and
wins. The sheet sits on `:root` because the PDF path resolves these offline from the bundle's `:root`
blocks. Print re-points each alias to its `--print-mermaid-*` gray. Decision:
`engineering/decisions/2026-11-27-token-system-1-0.md` §9.11; the gantt bars' section colors and outline
status superseded its gantt line (#3993).

## 5.3 Palette matching, and your own `%%{init}%%`

**Do not hand-copy palette variables into your diagram.** The engine already hands
Mermaid the whole set — 150-odd keys resolved from the active palette — on both
paths. Hand-copying freezes a snapshot of one palette: the diagram then ignores a
palette switch, a dark slide, and the print look.

**One map, two readers.** Which Mermaid variable is fed by which palette token is
decided once, in `lib/plugins/mermaid/shared/mermaid-theme-map.js`. Each path supplies only a
`readToken` — the section's own cascade in the preview, offline token
resolution against the palette text in the PDF path — and `buildDiagramTheme`
does the rest. Since #3666 S5 both readers are the HOST's, handed to the plugin as
`ctx.voice` (lib/plugins/host-voice.js): the plugin reads no token itself (`adapterReadsVoice`,
tools/check-ownership.js), and `test/integration/voice/voice-reader-parity.test.js` runs both real
readers on every palette, light and dark.

**The type comes from the design voice** (lib/palette/voice.js, since 2026-12-05). The map's
`fontFamily` is the voice's body face, and its four sizes are text roles, not px literals:

| Mermaid key | Voice role | `--fs-*` role | Laptop (1280 px) | Hall | Square (phone) | Story (phone) | Was |
|---|---|---|---|---|---|---|---|
| `fontSize` (every label) | `node` | `--fs-body-compact` | 17.9 px | 30.6 px | 41.4 px | 41.2 px | 15 px (`label`, `--fs-meta`) until 2026-12-07; 14 px before |
| `pieTitleTextSize` | `title` | `--fs-body-compact` | 17.9 px | 30.6 px | 41.4 px | 41.2 px | 18 px |
| `pieSectionTextSize` | `value` | `--fs-body` | 21.4 px | 32.1 px | 42.3 px | 47 px | 22 px |
| `pieLegendTextSize` | `key` | `--fs-body` | 21.4 px | 32.1 px | 42.3 px | 47 px | 20 px |

**Labels are one step above the slide's small labels, and every diagram fills its box** (owner, 2026-12-07: "make
the labels bigger"; 2026-12-08: "always fill the height"). A diagram fills its box, so its labels print at the label
size times its scale: at 15 px, the diagrams that shrink to fit (ER, class, ishikawa, C4) printed at 8-13.5 px.
Four changes, all measured on the 25-type audit deck at 1280 px:

- **The label role is `node`** (`--fs-body-compact`, lib/palette/voice.js), not `label`: ER 13.5 → 15.4 px, class
  16 → 18, ishikawa 11.5 → 13.7, radar 14.6 → 17.4. `label` (`--fs-meta`) stays for axis ticks and function-plot.
- **The fill, with no upscale cap.** The slide's fill rule sets the svg to the box's full height, or its full width
  when the full height would overflow it. Two caps were tried and dropped on 2026-12-08: 2 × the natural size in labels
  ("there is hardly any difference"), then 1 × (label-first), which left small diagrams small. Measured with the
  fill: block 70.9 px, kanban 32.7, flowchart 29.4, state 23.4. A 2× layout stage (`DIAGRAM_STAGE_WIDTH` 2304
  against 784) was tried and kept at 784: all 25 audit diagrams drew at identical sizes either way, because gantt
  and xychart, the only families that read their container, take slide-unit widths. `stampNaturalSize` still writes
  the natural size in labels (`--mmd-labels-w/-h`) for the read article's floor.
- **Slide-scale plots and per-type sizes.** Xychart (900 × 460) and quadrant (460 × 460) draw at about 1:1, as radar
  does, with their labels at the `node` size (12.5 → 17.4 px); C4's kinds and packet's field names take the same size
  (C4 median 8.7 → 12.5, packet 11.2 → 15.1). Demo: `examples/mermaid-label-size.md`.
- **The keys that ignore `fontSize`.** Gantt reads its own `fontSize` / `sectionFontSize`, set to the label size in
  `engineInitConfig`. Sequence copies the TOP-LEVEL config `fontSize` (Mermaid's 16) over its actor, message and note
  sizes on every draw, so the label size goes in that top-level key (16 → 17.9 px); `sequence.actorFontSize` never
  reached the page. gitGraph's commit and tag labels read the THEME
  keys `commitLabelFontSize` / `tagLabelFontSize` (Mermaid's default 10 px), mapped to the `label` role, one step under
  the branch names. A gantt's date ticks carry d3's `font-size="10"` attribute on the axis group and on each tick's
  text; a CSS rule makes both inherit the diagram size (gantt 10 → 17.9 px, gitGraph 10 → 15). A gantt also draws
  at the slide box's width (`gantt.useWidth: SLIDE_WIDE`, 1152 units): it lays out across its container, and the
  render worker's is narrower, so at its natural size the weekly ticks ran into each other. Its axis defaults to
  `%b %d` (`Jan 04`): Mermaid's `%Y-%m-%d` ran weekly ticks together even on main. An author's `axisFormat` wins.
- **Slide units grow with the label size.** The gantt width and bar and padding sizes, the xychart box and title and
  the quadrant box and type are tuned on the 1280 slide (`LAPTOP_NODE_PX`, 17.9) and multiplied by `labelPx / 17.9`.
  A square deck's labels are 41.4 px in a box no wider in px, so fixed boxes piled its gantt dates into one smear and
  stacked its xychart ticks; scaled, every shape lays out the 1280 drawing and the slide fits it. TYPE FLOOR on the
  audit deck: square 3 → 2, portrait 5 → 2 (journey and treemap remain; `followups.d/3981-p3-mermaid-tall-slide-type-floor.md`).
- **A gantt's axis labels neither repeat nor collide** (`finishGanttAxis`, shared/baked-figure.js, both hosts).
  Mermaid spaces ticks by the chart's span and prints every label, so `axisFormat %b` on weekly ticks read
  "Jan Jan Jan Jan Feb" and long labels (`%B %Y`, a roadmap's dates) ran together, on main too. Along each axis a
  label equal to the one before it is blanked, then a label that would overlap the last one kept. Ticks and gridlines
  stay. A first cut set `tickInterval 1month` on month-only formats instead; it crowded a 2.7-year roadmap with 33
  monthly ticks (checker, 2026-12-08), so it was replaced.
- **gitGraph commit ids** take `dominant-baseline: central`: Mermaid writes the text's baseline at its box's
  vertical center, so the id rode in the box's top half and, tilted 45°, read as beside its box.
- **Journey, kanban and architecture boxes in slide units** (2026-12-09). Their boxes are fixed in Mermaid units
  (journey tasks 150 x 50, kanban columns 200, architecture icons 80), so at `venue: hall` (30.6 px labels) a journey task
  cut "Export PDF" to "Export", a kanban card cut "Audit Mermaid" and an architecture label broke "Database"
  mid-word (the last two on main too). The boxes that hold text take `unit()` (journey width, height and
  `maxLabelWidth`, kanban `sectionWidth`, architecture `iconSize`); margins and gaps stay at Mermaid's, so a hall deck
  keeps part of its lift (journey 21.2 px, architecture 19.8, kanban 33.4 at hall, scaled to 1280; growing the margins
  too gave 18.8 / 16.9 / 33.4; owner, 2026-12-09). A 1280 deck is unchanged.
- **Class cardinality labels** (`#id .edgeTerminals { font-size: 11px }`) take 0.75 em and overflow their 11 px boxes,
  so a portrait class diagram drawn 1:1 no longer prints them at 11 px under its 13.5 px floor.
- **The read article's floor** is 12 px a label (`--mmd-labels-w × 12`), not 12/14 of the viewBox, so a slide-wide
  gantt floors at 772 px and fits an 820 px tablet column (prose-projection.mjs `DIAGRAM_FLOOR_PX`).
- **Still under the label size:** a diagram too tall for the slide shrinks to fit (ER, journey, timeline, C4,
  ishikawa, sequence); turning it sideways and suggesting `claim-hero` are separate changes.

Each px is what the slide's own `--fs-*` token computes to: the role's coefficient at the
shape's reference width (lib/typography/scale.js) × `--fs-scale` × the role's venue lift, with
the step read from lib/typography/venue-type.js, the table the CSS rules are generated from. So a
diagram's labels match the slide's labels on every deck shape, venue and `scale-*`
(`test/integration/voice/voice-type-parity.test.js` measures both). Square and story decks read
large because `phone` is their default venue. A token the palette lacks no longer paints black on the PDF path: the voice warns
`voice/missing-token` once and Mermaid derives that color itself. Before that, the two paths held separate copies of the same map
and 38 values had drifted apart. There is now **no sanctioned divergence at all**:
`fontFamily` was the last one and retired with #1674, and
`test/unit/core/diagram-theme-parity.test.js` compares every key with no exception set.

**They deliver it the same way, too, as of #1674.** Both paths set the palette on the
global config with `mermaid.initialize` and let Mermaid merge your in-source
`%%{init}%%` over it per render — which is where the guarantee below comes from. The
export used to be the odd one out: it shelled out to the `mmdc` binary, one process per
diagram, so its config could only travel *in* the diagram source and a hand-written
merge kernel spliced it in ahead of yours. It renders in a page the engine owns now
(`lib/plugins/mermaid/shared/render-worker.js`), so the kernel is gone and the merge is
Mermaid's own.

The mapping is `MERMAID_VAR_MAP` in `lib/plugins/mermaid/shared/mermaid-theme-map.js`, imported by
both paths. `test/unit/mermaid/mermaid-var-map.test.js` asserts every token it
names resolves in every self-declaring palette;
`test/unit/palette/diagram-ink-contrast.test.js` holds each ink key to AA against
the surface it is actually drawn on, per palette and per scheme.

### The non-text tier — strokes, edges, grid lines and axis rules

WCAG has two contrast floors and the engine gates both, in two deliberately
non-overlapping places. **Text** is `diagram-ink-contrast.test.js` at 4.5:1 (§5.3d).
**Graphics** — anything that carries meaning without being text — is
`diagram-nontext-contrast.test.js` at **3:1** (SC 1.4.11).

A shape is judged by **discernibility**, not by any single pair: it passes if ANY of
its three candidate edges clears the floor — fill vs canvas, border vs canvas, or
border vs its own fill. A node with an invisible border but a fill that separates
cleanly from the canvas is perfectly legible, and a gate that judged border-vs-fill
alone would condemn it and teach the next person to "fix" something that reads fine.
A LINE has no fill to fall back on, so it is judged on its one pair — against the
surface it is actually drawn on, which is not always the canvas (a quadrant divider
and a plotted point sit on a quadrant's own fill). The tables are in
`test/helpers/diagram-surfaces.js`, shared with `tools/audit-diagram-contrast.mjs`,
and are written out rather than derived from `MERMAID_VAR_MAP` for the same reason
the ink gate hard-codes its `SITES`: derive the pairing from our own map and a
mis-assigned key is simply re-judged against the tier it was mis-assigned to.

**`--mermaid-stroke` is the token this tier turns on, and it feeds fourteen keys** —
`primaryBorderColor`, `secondaryBorderColor`, `tertiaryBorderColor`, `nodeBorder`,
`actorBorder`, `labelBoxBorderColor`, `activationBorderColor`, `pieOuterStrokeColor`,
`taskBorderColor`, `tagLabelBorder`, `quadrantExternalBorderStrokeFill`, `border2`,
and both `xyChart` axis line colors. (`border2` is the weakest of the fourteen —
mermaid consumes it in exactly one rule, `div.mermaidTooltip`'s border, which cannot
exist in an export.) Every palette used to declare it as a flat,
mode-invariant literal (`#000000` on onyx, `#1F4A6E` on indaco), so on a dark canvas
it was a dark line on a dark page: 24 of 64 palette-modes had a flowchart node, gantt
bar, pie slice and sequence actor with **no discernible edge at all**, and the a11y
family sat at exactly 1.00:1.

**The fix was a re-curation, not a re-architecture, and `cuoio` is why.** It already
passed with a flat literal, because `#8B7E6D` is a genuine mid-tone that clears both
of its canvases (3.71:1 light, 4.74:1 dark) — where indaco's `#1F4A6E` banked 9.28:1
on light it had no use for and collapsed to 1.85:1 on dark. `lib/palette/derive.js` had
the right rule all along (`withChroma(withLightness(e.accent, 0.5), 0.09)` — lightness
0.5, a mid-tone); the hand-authored palettes were the drift. Twelve were retuned; only
`concrete` needed a `light-dark()` pair, because its light canvas is a mid-gray
`#B8B8B5` that no single value can bridge to a near-black dark canvas. **There are 14
values to curate, not 32: every `-dark` twin inherits its base's through `@import`.**

**`--mermaid-stroke` REACHES ONE NON-MERMAID SURFACE**, and re-curating it moved that
surface too: `state-chart` reads it for the node's leading accent edge
(`state-chart.styles.css`, `--state-node-stroke` / `--fill-ink` / `.state-node-accent`).
Measured in real Chromium, accent against the tile it sits on, the change is a trade
that is good in dark and costly in light — onyx 1.35 → 3.42 dark but 15.91 → 3.44
light; indaco 1.56 → 3.47 dark, 7.27 → 3.27 light. **No light context drops below the
3:1 floor, and every dark one rises toward it** (magnolia dark 1.02 → 2.59 is still
under, but far better than it was). The light accent is nonetheless three to five times
lighter than it was, which is a visible change to that layout and is called out here
because nothing else in the change mentions it.

**Curating a new palette's stroke:** pick a mid-tone in the palette's own hue that
clears 3:1 against BOTH its canvases, and reach for `light-dark()` only when the two
canvases are too far apart for one value — which, on this evidence, is rare.

**Three keys were reading the wrong tier**, and all three are the same shape as the
`gitBranchLabel` error (§5.3d) — a token curated for one surface, used on another:

| key | was | now | why |
|---|---|---|---|
| `gridColor` | `--mermaid-done` | `--muted-mark` | a pale gantt BAR FILL used as a LINE; 1.30:1 on 49 of 64 |
| `noteBorderColor` | `--mermaid-today` | `--mermaid-stroke` | the gantt TODAY MARKER's hue used as a note's border |
| `quadrantInternalBorderStrokeFill`, `quadrantPointFill` | `--cat-8-edge` | `--on-cat-pale` | a SIBLING of the quadrant fills, used ON them |

The first two undo a **documented value reuse** in `lib/base/base.tokens.css` group 3
("the grid borrows the `done` tone; the note border borrows the `today` highlight").
That dedup equated a SURFACE with a LINE, and the two have different floors — a fill
may sit a hair off the canvas, a line drawn on it may not. `doneTaskBkgColor` keeps
`--mermaid-done` and `todayLineColor` keeps `--mermaid-today`: the jobs those tokens
are named for.

**The numbers this tier reports are deliberately optimistic.** They are the baked
`themeVariables`. `mermaid.css` puts `stroke-opacity` below 1 on several strokes (the
radar graticule at 0.20, its axis lines at 0.5) and a translucent stroke blends toward
what is under it, so a pair passing at 3.05:1 can still render below the floor. The
gate never reports a failure that is not real; it can miss one.

### Which keys are levers — measured, and the answer is "all of them"

The folk answer is that Mermaid's `updateColors()` mixes colors out from under us, so
control is limited. That is testable: send a sentinel for every color key Mermaid
emits — alone, and again alongside the engine's full set — and see which come back.

```
mermaid emits            243 color themeVariables
Lattice sets             194
unused (a lever exists)   52
of ours, not in a bare base theme   3   (fontFamily, labelColor, labelBackground)
mermaid IGNORES            0   <- keys with no lever at all
our own keys overridden    0
```

The three headline numbers do NOT partition on their own, and the report prints the
missing term rather than leaving it to be re-derived: 243 − 52 = 191 shared, and
194 − 3 ours-only = 191. Two earlier defects in this census are worth knowing, because
both made it assert more than it had measured. Its color test matched only
`#`/`rgb()`/`hsl()`, so the nine keys mermaid states as bare CSS names were invisible
to it — including `gridColor` and `todayLineColor`, the two keys this page's own table
re-points, which the "honors all of them" claim had therefore never probed. And it
built our palette from a single repeated hex, which cannot detect a clobber that assigns
one of our keys FROM another — mermaid has two such assignments. Distinct per-key
sentinels now; the answer is unchanged, the method now earns it.

*(`node tools/audit-diagram-contrast.mjs --report levers`.)* **Nothing is clobbered in
either direction.** Mermaid's color maths is a *fallback for unstated keys*, not an
override of stated ones — so an off-brand color in a Lattice diagram is a token pointed
at the wrong tier or a key nobody named, never a knob Mermaid withheld. 34 keys are
stated for the first time in this pass (36 were tried; `nodeBkg` and `compositeBorder`
turned out to be inert in mermaid 11.14 and were dropped) (the stateDiagram set, the requirementDiagram
set, architecture's edges and group border, `venn1`–`venn8`, C4's `personBkg`, the ER
row bands, `border2`/`arrowheadColor`, `xyChart.dataLabelColor`), which is
where the stock-looking state, requirement, venn, architecture and C4 renders came from.

**Two things are genuinely outside `themeVariables`**, and are worth knowing before
hunting for a palette key that does not exist:

- **`sankey.linkColor` is a diagram CONFIG key, not a palette variable.** Its default is
  already `gradient`, so this was never the sankey's problem. The actual defect was
  that Mermaid paints every link through an inline `mix-blend-mode: multiply` — a
  light-canvas assumption that darkens toward the background, correct on white and
  catastrophic on a dark deck, where the whole flow rendered as a near-black smudge
  beside correctly-colored node bars. Overriding the blend alone is not enough: Mermaid
  appends `g.node-labels` BEFORE `g.links`, so under `normal` every band covers the labels
  it crosses (measured 3.32:1 in 2026-08; reverted, `decisions/2026-08-18-mermaid-non-text-contrast-and-levers.md`).
  The shared sankey pass (`shared/baked-figure.js` `finishSankeySvg`, both render paths)
  now moves the labels after the bands, strips the inline multiply, and classes each band
  `lattice-cat-N`, its SOURCE bar's category. `mermaid.styles.css` § SANKEY paints each band
  flat in that bar's pale fill at 75%, so a sankey looks like every other diagram: in dark the
  pale tier is the palette's jewel tone, which keeps the flows visible. The pass trims each
  band's width by 2 units (`SANKEY_GAP`) so the canvas shows between neighbors and a bar's
  outflows read as separate flows. Bars stay on the shared
  position cycle; labels keep the `--on-cat-pale` ink at the diagram's own font size (Mermaid
  writes `font-size="14"` on them).
- **The xy chart has no gridline and no plot-frame lever, and CSS cannot supply one.**
  `XYChartConfig` offers width, height, title sizing, data-label toggles and
  orientation — nothing that draws a grid. Verified against the rendered SVG: the
  chart emits `g.plot`, `g.bottom-axis`/`g.left-axis` (each with `g.axis-line`,
  `g.ticks`, `g.label`) and a single `rect.background`, and **no gridline elements at
  all**. A stylesheet can restyle elements; it cannot create them. Closing this needs
  either an upstream Mermaid feature or post-render injection in `lib/runtime`, which
  is a HARD RULE #22 markup sink and its own piece of work. The axis rules and ticks
  ARE now on-palette and clear 3:1, which is the part that was fixable here.

**A `subgraph` box is drawn entirely from the containment tier** — fill
`--mermaid-container`, boundary `--mermaid-container-edge`, label ink `--mermaid-on-container` (and
the `-subcontainer` trio one rung in). Not `--bg-alt`, which is the deck's *card*
fill; not `--mermaid-stroke`, which doesn't flip with color-scheme and so went
dark-on-dark; not `--on-cat-pale`, which is the *categorical* tier's ink. The distinction matters because a
cluster sits *behind* the categorical node fills and must not compete with them,
which is a different job from a card sitting on the canvas. `--mermaid-container` is
part of the 96-token per-palette contract, so every palette curates it (they differ
sharply — indaco `#E8F0F7`, concrete `#A8A8A8`). This only reaches PLAIN
clusters: a `.section-N` cluster (mindmap, timeline, kanban) is overridden to
`--cat-N-pale` by `mermaid.css`'s band cycle.

**A flowchart's nodes are one family, not a category cycle.** Sankey and treemap color
each node from the categorical palette by its position, because there each node IS a
category. That cycle used to reach flowchart nodes too, so a five-step process drew
five category colors, as if every step belonged to a different group; both blind judges
of the deck-presets Wave 1 round docked every preset for it (#3470). A flowchart node
(`svg[aria-roledescription="flowchart-v2"]`) now paints a pale `--accent` tint mixed into
`--bg`, outlined in `--accent` and inked `--text-heading`, so the whole diagram follows
the palette's accent and the color mode. State, ER, sankey and treemap keep the cycle. To
mark a category on a flowchart, the author says so with `classDef` / `style`, and sets
`color:` whenever it sets `fill:`: without it the label keeps the canvas ink, which is
pale in dark mode, so a pale author fill such as `fill:#fff7d6` reads at about 1.05:1 on
cuoio dark (`followups.d/3496-p2-flowchart-author-fill-without-ink.md`).

Legibility is **gated**, not assumed —
`test/unit/palette/containment-contrast.test.js` holds every palette in both schemes
to ink ≥ 4.5:1 on its rung and edge ≥ 3:1 on the fill it outlines. The fill is
deliberately a barely-there step from the canvas (it is a surface, not an accent),
which is exactly why the *boundary* is what has to carry the grouping semantic and
is what the gate measures. Curate a new palette's edge from its own stroke hue and
lighten it only as far as 3:1 demands; that keeps it on brand.

### Writing your own directive

An `%%{init}%%` of your own is fine and costs nothing — the engine's directive
goes in ahead of yours and Mermaid merges init directives in source order, later
winning. So you set what you name; everything you don't name keeps the palette:

````markdown
```mermaid
%%{init: {'flowchart': {'curve': 'linear'}}}%%
flowchart TB
  subgraph g["Group"]
    A["A"] --> B["B"]
  end
```
````

Renders with `curve: linear` **and** the palette's cluster fill, node fills and
label ink. Same for `layout`, `defaultRenderer`, per-diagram-type config, or a
partial `themeVariables` override — name `lineColor` alone and only `lineColor`
changes.

### One non-palette config, both paths (#1347)

`engineInitConfig` (`lib/plugins/mermaid/shared/init-directive.js`) holds the shared
**non-palette** options, and the preview builds its `mermaid.initialize` argument from
it rather than hand-rolling a second copy. It always claimed to be shared; the runtime
did not call it, so eight keys diverged with nothing watching — the `themeVariables`
gate of the day could not see them.

The one that bit was `flowchart.wrappingWidth`: 480 in the preview against Mermaid's
default 200 in the export. Wrapping width decides where a label breaks and a label
break decides the node's **width**, so the same deck laid its flowcharts out
differently on the two paths. Measured on one long-labeled node, exported:
`461.86 × 151` before, `741.86 × 88` after — narrow-and-tall becomes wide-and-short,
which is what the preview had been showing all along.

Now shared: `flowchart.wrappingWidth`, `flowchart.htmlLabels`, `markdownAutoWrap`, the
seven `quadrantChart` type sizes (preview-only before, so an exported quadrant rendered
its labels at Mermaid's much smaller defaults), and `c4.c4ShapeInRow` /
`c4BoundaryInRow` (export-only before, so a C4 diagram crammed one row live and fanned
across two in the export).

`DIVERGENT_CONFIG` is the enumerated exception set, and three of its four entries are
not choices at all. `securityLevel`, `startOnLoad` and `suppressErrorRendering` are on
Mermaid's own **secure-key list**, and its `sanitize` deletes them from anything that is
not `mermaid.initialize` — so the PDF path, whose config can only travel in a
`%%{init}%%` directive, structurally cannot state them. Putting them in
`engineInitConfig` would emit keys Mermaid silently drops and call it parity. (The
effective values agree anyway: Mermaid's default `securityLevel` IS `strict`.) The
fourth, `flowchart.useMaxWidth`, is a deliberate preview behavior — inside
`section.diagram` mermaid.css forces sizing with `!important` and the key cannot be
seen; outside one, flipping the export would change how every exported diagram is
constrained, which is a layout change rather than a parity fix.

**The Studio's player bake takes the export's config, and the export's box.** The Studio's
Webpage export draws its diagrams in a capture frame that runs the browser pass, and the frame
writes `playerBake: true` into its export settings block (`lib/core/export-settings.js`), which the
runtime hands the pass as `ctx.isPlayerBake()`. Only that field counts, not the block: an
Export-to-Marp bundle carries the block too, draws its diagrams live, and keeps the preview's
behavior. So the player bake:

- initializes Mermaid with `engineInitConfig` alone, without `PREVIEW_ONLY_FLOWCHART`;
- draws in a stage `DIAGRAM_STAGE_WIDTH` (784 px) wide outside the slide, the box the CLI's worker
  draws in (Puppeteer's 800 px viewport less the body margins; `render-worker.js` now states it).
  Mermaid sizes a Gantt from that box and measures an xychart's labels inside an svg scaled to it,
  so drawing in the slide gave a 1280-wide Gantt where the PDF has a 784-wide one;
- places that stage where the worker's box sits, `DIAGRAM_STAGE_OFFSET` (8 px) from the page's corner:
  the worker's bare page puts its `#container` behind an 8 px body margin, and an xychart measures its
  labels with `getBoundingClientRect`, in page coordinates, so a stage at (0, 0) rounded every label a
  few millionths apart and moved each position in the chart (`render-worker.js` states the margin).

The finishing string passes (`spacePieLegend`, `finishSankeySvg`, `finishGanttAxis`, `labelDiagramSvg`,
`stampNaturalSize`) run in both hosts on differently serialized markup: the worker hands them
`XMLSerializer` output, where an empty element is written `<rect …/>`, and the Studio hands them
Mermaid's own HTML-serialized string, `<rect …></rect>`. A pattern in them must read both forms
(`spacePieLegend` read only `/>`, so the Studio's pie key kept Mermaid's 22-unit rows).

The live preview keeps its own config and Mermaid's own temporary box. Two changes reach every
browser render, the preview included, because they change no pixel: the token reader hands Mermaid
a palette color as the palette writes it (a literal hex as written, and a `light-dark()` token as
the hex of the side the probe resolved, which is what the CLI's offline reader returns; Mermaid
writes a palette color into the drawing as it was handed over, so the probe's `rgb()` spelling made
the same wedge differ between the files), and the svg id is `lattice-mmd-N` with the
accessible-name floor applied (`shared/baked-figure.js`), as on the CLI. Measured with the Studio's
export against the CLI's `--player`, both on one Chromium build, across 25 decks: identical files
apart from the time stamp, the policy hashes and the `host` field
(`engineering/decisions/2026-10-16-player-as-library-audit.md` §11.9).

`test/unit/mermaid/init-config-parity.test.js` fails on an unlisted divergence, on a
sanction that no longer diverges, and on a Mermaid upgrade that takes one of those three
off its secure list (which would make it shareable).

**Both paths now use the deck's own body face.** A diagram reads `--font-body`, like
every other run of text on the slide, which is also how `drawing: sketch` reaches diagram
labels (§5.3e) with no sketch-specific code in the diagram path at all.

It was not always so, and the reason is worth keeping because it constrains anyone who
reintroduces a directive transport. The export used to bake `"JetBrains Mono",
monospace`: `sanitizeDirective`'s allow-list for directive-borne `themeVariables`
values (`/^[\d "#%(),.;A-Za-z]+$/`) has **no hyphen**, so a stack containing
`system-ui` / `sans-serif` was silently replaced with `""` the moment it rode in a
directive — and a blank font is worse than an absent one, because Mermaid then measures
labels in one face while the page renders them in another, clipping them mid-word.
Monospace was the only kind of stack that survived the filter, and its `monospace`
generic tail meant the fallback it was measured in had near-identical metrics. That
allow-list still governs any directive **you** write; it no longer governs the engine,
because the engine no longer writes one.

### Four families carry their OWN font key, and the global one does not reach them

`themeVariables.fontFamily` is global, and most families follow it. **C4, journey,
sequence and timeline do not.** Mermaid's config schema gives them per-element
`*FontFamily` keys — `c4.personFontFamily`, `journey.taskFontFamily`,
`sequence.actorFontFamily`, `timeline.taskFontFamily` and so on — each defaulted to
`"Open Sans"` or `"trebuchet ms"`, and those win for the elements they cover.

Left alone, that means a `drawing: sketch` deck renders a C4 context diagram with **33 of 34
labels in Open Sans** while every other word on the slide is hand-drawn. Measured, and
found by eye on an export before any gate noticed — the label census had been printing it
for a whole review round.

`engineInitConfig` now sets all of them from the same `--font-body` value. **C4 has
twenty-two**, not the six an obvious reading finds: every shape has an `external_` twin,
and systems/containers/components each have `_db` and `_queue` variants, so a first cut
that set six left every `System_Ext` label in Open Sans.

There is a **twenty-ninth** key, and it is not in a block: mermaid's own top-level
`config.fontFamily`, which is separate from `themeVariables.fontFamily` and does not
follow it. Setting it is not cosmetic — mermaid measures SEQUENCE layout with it, so a
sketch deck spaced its lifelines for trebuchet ms and then painted the messages in the
hand face: `price(lane, equipment, readyAt)` overran its own arrow and crossed the next
lifeline. Same measure/paint split as #1674's headline bug, one level up.

The list has to be enumerated in the kernel (it is pure and fs-free, so it cannot read
mermaid's schema), which means it can rot — so
`test/integration/mermaid/diagram-font-parity.test.js` derives the truth from the
installed mermaid and fails when a key it defines is one the engine does not set. That
derivation carries **no exemptions**: an earlier cut skipped a `venn.fontFamily` that does
not exist, an artifact of a parent-guessing heuristic that attributed the top-level key to
whichever block the bundle happened to declare last.

`tools/check-diagram-labels.js` catches the same defect from the other end, and it asks
the question against the deck rather than against a list of famous names: every label is
compared to `--font-body` on its OWN `<section>`, so a face that is merely wrong fails
exactly like `Open Sans` does, and a `_class: diagram no-sketch` opt-out is judged by what
that slide asked for. A fence whose author pinned a palette is exempt by fact, not by guess
— the emulator stamps `data-author-theme` on it.

**A warning about apostrophes in your own directive**, from the same measurement:
Mermaid runs a blanket `'` → `"` swap over a directive payload before `JSON.parse`, so
a single apostrophe in any value makes the payload invalid JSON and Mermaid's catch
drops **every** directive in the diagram — including the palette, leaving you with
stock `#ECECFF`/`#333333`. A hyphen only blanks the one value it appears in; an
apostrophe costs you the lot. Use double quotes.

The one thing that *does* stand the engine down is naming a Mermaid **palette** in
a `%%{init}%%` directive:

````markdown
```mermaid
%%{init: {'theme': 'forest'}}%%
```
````

Any palette name Mermaid actually resolves — `dark`, `forest`, `neutral`, `neo`,
`redux`, … — other than `base`, reads as an explicit opt-out, so the engine sends no
`theme` and no `themeVariables` and you get Mermaid's stock `forest`: off-palette by
definition, immune to a palette switch, and reported as "kept their own colors" by the
export's look re-bake. Reach for it only when you genuinely want a diagram outside the
deck's palette.

**The stand-down has to be all-or-nothing, and that is why it is a stand-down rather
than a merge.** The engine sets essentially every Mermaid theme variable, so a
half-hearted version — sending our variables and letting your `palette:` sit on top —
would leave the pin doing almost nothing, because ours would win for every key we set.
Measured with `theme: forest` on an indaco deck: standing down gives cluster `#cdffb2`
and node `#cde498` (forest's own), where sending the palette anyway gives `#E8F0F7` /
`#BCD5EC` (indaco's).

*(Mechanically this changed with #1674 and behaves identically. The export used to
implement the stand-down by emitting no `%%{init}%%` directive at all; it now passes
`omitPalette` to `engineInitConfig`, which drops `theme` and `themeVariables` and keeps
everything else. That is a small improvement on the old hole: a pinned diagram used to
lose `wrappingWidth`, `padding` and the quadrant/c4 sizes to Mermaid's defaults too.
Opting out of the palette is not opting out of the layout.)*

A name Mermaid does **not** resolve is not an opt-out. `theme: 'Forest'` (wrong
case), `theme: ''`, or a typo would leave you with no palette from Mermaid *and* no
palette from the engine — stock `#ffffde` — so the engine keeps the diagram
instead. Palette lookup is case-sensitive and exact on Mermaid's side.

**Two spellings the stand-down does NOT cover**, both pre-dating #1311 and both
re-measured under the new transport:

- **`%%{INIT: …}%%` in caps.** Mermaid's directive scanner is case-insensitive
  but its init-type filter is not, so Mermaid applies nothing from an uppercase
  directive. The engine matches that case-sensitively and sends the palette as if it
  weren't there — the palette lands, and your directive is ignored by both of us.
  Write it lowercase.
- **A palette set in YAML front matter** (`---\nconfig:\n  theme: forest\n---`).
  You get the deck palette, not `forest` — measured on the real export, cluster
  `#E8F0F7`. The stand-down reads the `%%{init}%%` spelling only. Use the directive
  form to opt out.

**The stand-down is still export-path-only** — a `palette:` pin exports stock and
previews on-theme. That gap is unchanged by #1674 and is not a transport problem: the
runtime configures Mermaid once per RUN of diagrams sharing a palette and renders the
run's fences concurrently against that one global config, so standing down for a single
pinned fence means re-initializing mid-run. Worth doing; it is a change to the preview's
render queue rather than to this file, and it is tracked separately.

Before #1311 the export was worse than any of this: ANY directive made it skip the
injected palette entirely, and the diagram silently fell back to Mermaid stock
(`#ffffde` clusters, `#333` label ink). If you are looking at an off-theme
diagram with a directive in it, that regression is what
`test/integration/mermaid/mermaid-init-merge.test.js` guards.

**`layout: 'elk'` works on the EXPORT and does nothing in the preview.** The directive
survives the merge on both. `@mermaid-js/layout-elk` ships inside mermaid-cli's bundle,
which the export's render page loads and the worker registers (as the CLI does); the
runtime bundle carries no elk at all.
So a diagram pinning elk lays out differently in the two places, and the preview is the
one that is wrong. Mermaid does not fail on an unregistered algorithm:
`getRegisteredLayoutAlgorithm` falls back to dagre with a `log.warn` you never see, so
the preview renders on-palette, laid out by dagre, looking like the directive worked.
Measured on Mermaid 11.14 — export `viewBox="4 4 324.92 70"` against dagre's
`viewBox="0 0 320.69 67"` on the same fence. Registering elk in the runtime bundle is
separate work from #1311.

---

## 5.3d Which ink goes where

Diagram text comes from **three** tokens, chosen by what the text sits on:

| site | token | examples |
|---|---|---|
| on a categorical **fill** (the pale band) | `--on-cat-pale` | node label, gantt bar, pie slice, sequence actor, band |
| on a categorical **mark** (the saturated band) | `--on-cat-edge` | gitgraph branch label |
| on the **canvas** (`--bg` / `--bg-alt`) | `--text-heading` | diagram title, pie legend, quadrant axis labels, gantt margin text |

The mark tier joined last (#1348). `gitBranchLabel0-7` sits on `git0-7`, which is
fed from `--cat-1..8-edge`, and was being inked with `--on-cat-pale` — ink curated
for the *pale* band, used on the saturated one, at 1.2:1 to 3.0:1 in every palette
and both schemes. `--on-cat-edge` already existed and is already gated ≥4.5:1
against every `--cat-N-edge`; nothing had ever pointed at it. Note the scope
honestly: this fixes the **baked** SVG. On a Lattice slide `mermaid.css` repaints
the branch chip with `--cat-N-pale` and its text with `--on-cat-pale` (both
`!important`), so the slide already showed a matched pair and is unchanged — the
baked values are what matters wherever our CSS does not ride along.

It used to be one token for the first and third. That is invisible on 27 of the 32 palettes,
where `--on-cat-pale` is declared as `var(--text-heading)` — and wrong on the
`a11y-*` family, which **pinned** its categorical tier to the light scheme (fixed
pale chips carrying the CVD textures) while the canvas still flipped. In a dark
context that gave `--on-cat-pale: #000000` on a `#000000` canvas: 1.00:1. Since
2026-12-12 the a11y chips and inks flip like every other palette's; the split
stays, because it is the right model.

**Flowchart edge labels are the exception, and they need CSS.** Mermaid paints
node labels and edge labels from a single rule (`.label text, span`), so no
themeVariable can serve both — a node label is on a chip, an edge label is on
`edgeLabelBackground`. `mermaid.css` re-pairs the edge label's ink with the
canvas, out-specifying Mermaid's ID-scoped rule.

`test/unit/palette/diagram-ink-contrast.test.js` holds each ink key to AA against
the surface it is actually drawn on, for every palette in both schemes. Its
`SITES` table — ink key → the themeVariable it lands on — is deliberately
hard-coded rather than derived from the map: derive it and the gate simply
re-judges a mis-assigned key against its new tier and stays green.

### Label baselines in WebKit

Mermaid centers a label by setting `dominant-baseline` on the `<text>`, or on a `<g>` above
it, and WebKit does not pass it down to the `<tspan>` lines or through the group. In Safari the
label paints about a third of a font-size high. `mermaid.css` fixes that with one rule, which
sets `dominant-baseline: inherit` on every `g`, `a`, `text`, `tspan` and `textPath` in a
mermaid root that carries no baseline attribute of its own. The rule names no mermaid class,
so a mermaid upgrade cannot leave it behind. Check it with
`node tools/audit-svg-baselines.mjs --deck lib/layouts/diagram/diagram.gallery.md`, which
needs WebKit installed. Measurements and the reasoning:
`engineering/decisions/2026-09-22-webkit-tspan-baseline.md` §8.

---

## 5.3c The subgraph box — corner, and what "padding" can and cannot reach

The cluster (`subgraph`) box is a **containment surface**: `--mermaid-container` fill,
`--mermaid-container-edge` border, `--mermaid-on-container` label ink. Its corner is
`--diagram-cluster-radius`, applied by `mermaid.css` as a CSS `rx`/`ry`:

```css
:is(section, figure) g.cluster:not([class*="section-"]) > rect {
  rx: var(--diagram-cluster-radius); ry: var(--diagram-cluster-radius);
}
```

Three things about that rule are load-bearing:

- **`border-radius` does nothing to an SVG `<rect>`.** Rounding is `rx`/`ry`, and
  Chromium accepts both as CSS geometry properties. Mermaid writes no `rx` for a
  flowchart cluster (`node.rx` is undefined for a subgraph), so there is no
  presentation attribute to fight and no config knob to use instead — CSS is the
  only lever.
- **One rule covers both render paths.** The mmdc SVG is embedded inline in the
  exported HTML, so the same bundle cascades onto it that the preview applies.
- **The value is in SVG USER SPACE, not `cqi`.** A geometry property is read in
  the diagram's own viewBox coordinates and then scaled by the fit, so a
  container-relative unit would land at a different size on every diagram. User
  space is also the right space: 14-unit type, 8-unit dagre margins and 1-unit
  strokes all live there, so the corner stays proportional to the box at any
  scale.

`.section-N` clusters are excluded — they are painted from the **categorical
band**, not the containment tier, and Mermaid already rounds them at `rx=5`.
Enumerated from rendered output, three things emit `g.cluster`: a flowchart
`subgraph`, a classDiagram `namespace` (so that rounds too), and kanban
(excluded). Timeline and mindmap emit none, and a stateDiagram composite carries
`statediagram-cluster`, a different class token.

**Padding — read this before reaching for `flowchart.padding`.**

| what you want | the knob | reality |
|---|---|---|
| space between a node's label and its border | `flowchart.padding` | works — `DIAGRAM_NODE_PADDING`, one constant, both paths |
| the cluster's own inset from its children | — | **hardcoded** `marginx/marginy: 8` on the sub-graph Mermaid hands to dagre. No config reaches it. |
| space between the subgraph title and its content | `flowchart.subGraphTitleMargin` | **do not use** — Mermaid grows the outer box but does not push a NESTED child cluster down with it, so the inner rect paints over the outer title |

`flowchart.padding` is a **node** inset despite the name. Raising it from 8 to 24
leaves cluster-minus-node constant at 70 × 100 user units — it grows the nodes,
and the cluster only follows because its children got bigger.

---

## 5.3b Which band a diagram is baked for

A Mermaid SVG **bakes** its colors: `themeVariables` are resolved to literal hex
before the shape reaches the page, so a later CSS restyle cannot recolor a node
label. The chip *underneath* it — the categorical fill, the texture, the canvas —
is live, per-section CSS. Ink and chip are two halves of one decision, and they
agree only if both halves answer the same question the same way.

`lib/core/diagram-band.js` **is** that question. `resolveDiagramBand({
frontMatter, slideClass, flagPrint })` returns `light` | `dark` | `print`, in this
precedence:

1. **Print wins.** Paper is ink-on-white — not a color scheme, so nothing about
   light/dark outranks it. `color-mode: print`, the engine `--print` /
   `--image-mode print` flag (which writes that key), or a per-slide `@meta{class=print}`.
   A color word in the deck-wide `class:` sets nothing (`lib/core/deck-class-register.js`).
2. **A slide that names a color-mode token owns its scheme.** `_class: light` on
   a dark deck renders light. "Names a color-mode token" is whole-token
   membership in `COLOR_MODE_TOKENS` (`lib/core/color-mode.js`) — the same test
   the deck-class propagation guard uses to decide what the section's class ends
   up being.
3. **Otherwise the slide inherits the deck.**

Rule 3 is the one that was missing (#1340). The emulator used to spell rule 2 as
*"did this slide name **any** `_class:`?"*, so `_class: diagram` — which says
nothing about scheme, and is how every layout is selected — forced light on a
`color-mode: dark` deck. The section genuinely was `.dark`; only the bake
disagreed.

**Only the PDF path calls it, and that asymmetry is the port, not a gap.** The
preview never resolves a band as such: it reads tokens through
`getComputedStyle(section)`, so CSS inheritance hands it whatever the section's own
classes resolved to, band included.

**Granularity — both paths are per slide (#1332 step 3).** The preview used to
configure Mermaid *once per document*, from the first `<section>`, so slide 1's
scheme was baked into every diagram in the deck: a light first slide gave slide 9's
`_class: dark` diagram light ink on a dark chip. That was the last surviving
instance of the #1326 bug class — chip is per-section CSS, ink is baked, and the two
were describing different slides. The reader now takes the section as a parameter
(`openVoiceReader(win, scopeEl)`, lib/palette/voice-reader.js, which the runtime hands the pass as
`ctx.voice(section)` since #3666 S5), which is all it takes: passing the right element in *is*
the fix, because inheritance already does the resolving.

Three things follow, and all three are load-bearing:

- **The palette is applied per BAND, not per diagram.** `mermaid.initialize` is
  global and `mermaid.render` takes no config, so per-slide themeVariables mean
  re-initializing between diagrams that resolve differently. Diagrams are grouped by
  the slide's cascade-context key (`lib/plugins/mermaid/shared/diagram-scope.js`) and the palette is
  built and applied once per group — one to three groups per deck, never one per
  slide. Rebuilding 166 variables per fence on a 150 ms debounce is what that avoids.
- **The renders are ordered against the config.** One promise chain, so
  `initialize` for band B cannot land between band A's render calls. Diagrams
  *within* a band still render concurrently, exactly as the whole deck used to.
- **The SVG cache is keyed by (scope, source), not source.** A source-only key was
  sound only while one palette served the deck; per-slide ink makes it hand slide 2
  slide 1's baked SVG, which is the same mismatch arriving through the cache.
- **An entry keeps a replayable binder beside the SVG.** The SVG string carries a
  flowchart's `click A "url"` link (an `<a>` drawn into it) but not the behavior Mermaid's
  `bindFunctions` attaches after the write: a flowchart tooltip's `mouseover` listener, and
  every gantt `click task href "url"`, which is a `click` listener rather than a link.
  `settleFenceFromCache` replays the binder, so a diagram the Studio's keystroke replay or
  the VS Code strip-and-restore hands back keeps both. Flowchart and class reuse Mermaid's
  own binder: their db is built fresh per render and, at `securityLevel: 'strict'`, they
  register no click callback. Gantt cannot: its db is one shared object and its handlers
  bind page-wide by id, so `rememberDiagram` re-parses the source to snapshot the chart's own links and
  `ganttLinkBinder` replays Mermaid's `window.open(url, "_self")` inside the target.
- **One gantt at a time, render to bind.** Mermaid serializes renders but starts the next
  one before the runtime binds the last, so with two gantts in a band the second parse
  emptied the shared db and the first chart lost its links on a fresh render. A gantt job
  now waits for the previous gantt job (`takeGanttTurn`); other types never wait. The match
  is the word `gantt` anywhere, in any case, because Mermaid strips a `%%{init}%%` directive
  before detecting the type and a stricter match missed `%%{init: …}%% gantt`. Measured on
  eight linked gantts in one band (Chromium, 7 runs each, load to every fence drawn): median
  1,131 ms with the turn and the link snapshot, 1,142 ms without. Mermaid already renders
  one at a time, so the turn adds nothing beyond noise.
- **Where a reader can actually click.** The Playground preview and the VS Code Markdown
  preview (at **Disable**, where scripts run) take real pointer events, and both are pinned:
  `docs/e2e/mermaid-cache-bindings.spec.ts` on Chromium, WebKit and Gecko (and taps on an
  iPhone-sized WebKit), and runs on VS Code desktop and code-server recorded in
  `engineering/gotchas/vscode.md`. The **Studio** preview and Present do not:
  `StudioShell` makes the slide box `pointer-events-none` so a swipe reaches its container,
  and hit-tests only video posters, code-copy buttons and collage photos back into the frame.
  So a Mermaid link or tooltip never fires there, by design. The e2e spec still drives the
  Studio, with events dispatched inside its frame, to pin that its hand-back keeps the
  bindings.
- **The cache is bounded**, least recently used out, at 256 entries: one is added per
  distinct (scope, source), which is about one per keystroke inside a fence, and nothing
  used to remove any. 256 is eight times the largest shipped deck (32 diagrams).
- The hand-back, the gantt turn and both match rules are pinned at the integration tier in
  `test/integration/mermaid/mermaid-cache-bindings.test.js`, and the turn by a queue cell in
  `test/unit/runtime/diagram-queue.test.js`.

**What per-band configuration costs.** Measured on the real Playground with a
20-diagram deck that ALTERNATES bands — the worst case, since every slide is a new run:
first render 936–948 ms before, 987–1013 ms after (+5–8%); the keystroke re-pass is
unchanged, because everything but the edited fence comes from the (scope, source) cache.
Re-measure with `node tools/bench-preview-diagrams.mjs` (needs the docs site running);
`npm run bench` cannot reach this path at all, since it drives the Node renderer and
there is no `getComputedStyle` there to be slow.

### The kernel drives; the paths supply capabilities (#1332 step 4)

Neither path assembles a palette any more. `renderDiagrams`
(`lib/plugins/mermaid/shared/render-diagrams.js`) walks the deck, resolves each slide's
`themeVariables` from the one map, and calls the path back:

```js
renderDiagrams(deck, { readToken, renderOne, scopeKey, beginRun })
```

A `scope` is whatever a path needs in order to read a token for one slide, and the
two hand in genuinely different things — the PDF path a resolved band
(`{ band, hand }` — the band decides the palette, `hand` whether `--font-body` resolves
through the sketch re-point the offline reader cannot see in the cascade), the preview
the `<section>` element itself.
`scopeKey(scope)` names the palette that scope resolves, so the palette is built once
per distinct palette rather than once per slide: the band string on the PDF path, the
section's class signature (`lib/plugins/mermaid/shared/diagram-scope.js`) on the preview. Two spellings
of "these slides paint the same", which is all the kernel needs.

There is **no `finishTheme` port**, and there is no key a path may differ on. Both
used to exist for one reason — `fontFamily`, which could not survive mermaid's
directive sanitizer on the export — and #1674 removed the cause by taking the export
off directives entirely (§5.3). The parity gate now compares every key with no
exception set at all; a hook kept "just in case" is how the next divergence arrives
pre-authorized.

**The acceptance test was a deletion.** #1332 stated it: *"a correct fix should let us
DELETE the reconciliation devices, not accumulate more."* `data-lattice-slide-bake` —
a marker that announced "this render baked per slide" — is gone, along with
`SLIDE_BAKE_ATTR`/`stampSlideBake` and the qualifier on all nine pinned palette
selectors. Once both paths resolve per slide there is no granularity left to announce.
See `engineering/textures.md`.

**It also closed #1329 for free.** The PDF path used to take the last `_class:`
directive appearing anywhere before the fence, and `before` never reset at a slide
boundary — so a bare slide following a `<!-- _class: dark -->` slide got a dark-baked
diagram on a light canvas. Walking real slides means each fence reads its OWN slide's
directive (`lib/core/slide-class-spans.js`, boundaries from markdown-it's `hr` tokens
plus the `split: headings` points, not a line regex). Measured on the same three-slide
deck: `origin/main` logged `light, dark, dark`; this logs `light, dark, light`.

### 5.3.1 The source-side reconstruction, and why it keeps drifting

`slideClassSpans` answers a question the renderer already answers — "which slide is
this byte on, and what class does that slide carry?" — and it has to, because the PDF
path bakes a diagram's palette before a single `<section>` exists. **A second answer to
a question the renderer already answers will drift; the only question is whether the
drift is caught.** It was not, three times, each with the same signature: baked ink
against a live chip that does not match it.

| It disagreed when… | Because | Divergence live in the corpus at |
|---|---|---|
| the deck used a GLOBAL `<!-- class: X -->` | only the spot `_class` form was read; the bare form carries forward to the end of the deck | — (no committed deck uses the form) |
| a directive was QUOTED as prose | a raw text scan can't tell `` `<!-- _class: kpi -->` `` in a bullet from a real one, and the last on a slide wins | `kit/Sample-Deck.md` (slide 3) |
| a slide held a `$$…$$` equation | its LaTeX was parsed as Markdown, and a lone `=` line is a setext H1 — a boundary under `split: headings` | `lib/layouts/math/math/math.gallery.md` (16 sections, 17 spans) |

**Read that third column precisely.** It names where the RECONSTRUCTION diverged, not
where a diagram came out wrong. Both live instances land on slides that carry no
Mermaid fence, and all 119 fences in the tree resolve the same band before and after
the fix — so nothing in the corpus was rendering wrong, and the fix repairs no
committed artifact. That is the honest claim, and it is the one worth defending: the
value here is that three reachable shapes are closed and gated, on a question whose
last five defects (#1326 ×4, #1329) each shipped green.

Three structural answers, in the order they close the gap:

1. **One parser.** `lib/core/boundary-parser.js` is the single markdown-it instance for
   every off-render boundary caller (`bake-splits.js`, `section-source-split.js`,
   `slide-class-spans.js`). Each used to build its own beside a comment claiming it
   "mirrors the lib/engine parser"; a comment cannot make that true. It carries the
   `math_block` rule (`lib/plugins/math/math.syntax.mjs`, split out of the KaTeX renderer so
   the grammar has one definition and no render dependency).
2. **One directive grammar on the RENDER + BAND path.** `lib/core/comment-directive.js`
   owns the `<!-- key: value -->` parse; `lib/engine/slides.js` binds the engine's
   vocabulary to it, `slide-class-spans.js` binds `class` alone. Directives are read off
   the TOKEN STREAM, so a `fence` or `code_inline` token is prose — as the renderer
   already treats it. Two source-side readers of the same syntax survive OUTSIDE that
   path and are tracked rather than claimed fixed: the deck linter
   (`lib/authoring/lint-core.js`) and the editor's autocomplete
   (`docs/src/playground/slide-context.js`) each still carry a `_class:`-only line regex
   with all three defect shapes intact. Neither decides a palette, which is why they are
   #1383 and not this change.
3. **One gate.** `test/unit/core/slide-class-span-parity.test.js` renders the WHOLE
   committed corpus through the real engine and asserts the reconstruction matches its
   sections — count and class, ~6,600 slides. None of the three defects was reachable
   by a test that only covers cases someone thought to write down; all three fail this.

There is no sanctioned divergence any more. `_focusSteps` was one until 2026-11-09: it
EXPANDED one authored slide into one section per step, and the gate excused a focus deck
from the slide-count check. It is one slide now, walked live
(`engineering/decisions/2026-11-09-steps-as-a-behavior.md`), so every deck is held to the
count. (The `level === 0` slide-rule predicate it once lacked, #1387, lives on in
`lib/core/slide-rule.js` for every remaining grouping site.)

**What the gate structurally cannot see**, and is worth knowing before trusting it: it
verifies `spans(md) ≡ render(md)`, while production needs
`spans(md) ≡ render(bake(md))`. The bake splices SVG back into Markdown,
and a blank line followed by `---` inside that SVG really does produce a section the
reconstruction has no span for. That gap is not closable from this side — it is a
consequence of baking before rendering at all, which is the question #1385 asks.

**#1385 is answered: this module is on a RETIREMENT path, not a growth path.**
Nothing between the bake and the render needs the baked SVG — measured, not argued:
of the nine real `rawMd` reads in the emulator, one is the render itself, one (the
player envelope's "verbatim source") is actively harmed by it, one already
re-derives a fence-intact source to work around it, and six read front matter and
do not care. `engine.render` is called exactly once, so the early bake amortizes
nothing either. The ordering is an accident of module-evaluation position.
Inverting it — render first, bake per `<section>`, which is what the runtime path
already does — deletes this module, its corpus gate, and the SVG-through-markdown-it
hazard above. Scheduled, with the plan and the one piece that can go silently wrong
(the image-set re-bake's index alignment), in
`engineering/decisions/2026-08-05-bake-before-render-ordering.md`. **A new defect
here is a reason to bring that forward, not a reason to add a fourth layer.**


---

## 5.4 Diagram Titles

**Convention.** The slide's `## heading` is the canonical title. Mermaid's own title (whether set via YAML frontmatter `title:` or in-body `title` directive) is suppressed by CSS so the audience sees one source of truth, not two. Authors keep the `title` directive in source for portability — the diagram still makes sense if extracted — but it does not render on the slide.

**Where the suppression lives.** A single rule in `lattice.css`'s DIAGRAM OVERRIDES section (`section .titleText, section .pieTitleText, …, section [class$="TitleText"] { display: none; }`). Loaded by every render path; reaches the inline SVG via the host page cascade. No per-palette duplication.

**Class list (verified from rendered output, Mermaid 11.14).**

| Class | Diagram type | Title syntax |
| --- | --- | --- |
| `.titleText` | gantt | in-body `title` |
| `.pieTitleText` | pie | in-body `title` |
| `.radarTitle` | radar-beta | in-body `title` |
| `.packetTitle` | packet-beta | in-body `title` |
| `.flowchartTitleText` | flowchart | frontmatter |
| `.classDiagramTitleText` | class diagram | frontmatter |
| `.erDiagramTitleText` | ER diagram | frontmatter |
| `.requirementDiagramTitleText` | requirement diagram | frontmatter |
| `.gitTitleText` | gitgraph | frontmatter |
| `[class$="TitleText"]` | safety net | catches future `*TitleText` variants |

**Known gap — bare `<text>` titles.** Six diagram types render their title as a `<text>` element with no CSS class: sequence, journey, C4, quadrant, timeline, xy-chart. These cannot be class-targeted from CSS and remain visible. The slide heading still provides the canonical title; the in-SVG title shows alongside it. This is a documented gap, not a bug. Trying to target these by structural position (e.g. "first text element") would be fragile across Mermaid versions.

**Two title syntaxes in Mermaid.**

1. **YAML frontmatter** (`---\ntitle: My Title\n---\nflowchart LR\n...`) — flowchart, sequence, class, state, ER, requirement, gitgraph, mindmap, and most types support this.
2. **In-body directive** (`gantt\n  title My Title\n...`) — gantt, pie, journey, quadrant, C4, timeline, xychart, radar, packet.

Some types accept both. The rendered CSS class is determined by diagram type, not by which syntax was used to set the title.

**Diagnostic recipe (when Mermaid adds a new diagram type).**

1. Add a `title` directive to the diagram in `lib/layouts/diagram/diagram/diagram.gallery.md`.
2. Build to HTML via `node lattice.js lib/layouts/diagram/diagram/diagram.gallery.md ...`.
3. Open the HTML in a browser so Mermaid renders the SVG client-side.
4. Save the post-render DOM (DevTools → Elements → copy outerHTML on the `<svg>`).
5. Grep for the title text string. Inspect the surrounding `<text>` element's `class` attribute.
6. If the class follows the `*TitleText` pattern, the existing safety net catches it automatically.
7. If it uses a bespoke class (like `radarTitle` or `packetTitle`), add it to the suppression rule in `lattice.css`'s DIAGRAM OVERRIDES section.
8. If the title renders as a bare `<text>` with no class, document it under the known-gap list above; do not attempt a structural selector.

**Never guess class names.** They are inconsistent across diagram types — some use camelCase suffix `TitleText`, some use bespoke names like `radarTitle`, some have no class at all. Always verify from rendered output.

**Marp-vscode preview parser quirk — RETIRED, and this line stated a dead rule as live fact.** It used to say `:not(:has(...))` and `:is(:has(...), :has(...))` were silently broken in the marp-vscode Chromium build. That was HARD RULE #12, retired 2026-07-10 after an empirical retest against a real current Chromium found both forms behave per spec, with no corroborating bug report anywhere — `engineering/decisions/2026-07-10-hard-rule-12-retirement.md`. This page kept asserting it. The preview's engine, now that it is reachable, is Chromium 148 / Electron 42.10.0 (§ 8 of the fence-flash note); the selectors were not re-tested there, and per the retirement record they need no special handling. (Historical note: when the build path injected CSS via Mermaid's `themeCSS` init parameter, two additional limits applied — no CSS comments, no `>` combinator. That path no longer exists; rules now live in `lattice.css` and reach the SVG via host-page cascade, so both restrictions are gone.)

---

## 5.5 Motion — a diagram builds in like a chart

A deck with `motion: on`, or a slide with `with-motion`, animates its Mermaid diagrams the way it
animates its charts: the subgraph boxes first, then the nodes, then the arrows between them, then
the words. `motion-style` (`build` / `together` / `rise`), `motion-speed` and `no-motion` apply
unchanged, and a viewer who asks the OS to reduce motion sees the diagram settled. It runs in the
Playground, the Studio, Present and the exported HTML player. The PDF is a still, as it is for every
chart. Demo: `examples/mermaid-motion.md`.

**How.** The chart motion layer (`chartToScene`, `docs/src/lib/anima/chart.ts`) animates any SVG
whose parts declare `data-anima-role`. Chart kernels emit that attribute; Mermaid does not, and we
do not control its output. So `tagMermaidMotion` (`lib/plugins/mermaid/shared/motion-roles.js`) reads
the classes Mermaid already writes (`g.node`, `g.cluster`, `path.pieCircle`, …) and writes the roles,
plus a `data-anima-order` sort key. The key exists because Mermaid paints the arrows BEFORE the boxes
(they sit underneath), so document order would draw the arrows first; a sequence diagram's
participants also key on their x position, because Mermaid writes them right to left.

**Which slides a deck-level `motion: on` reaches.** The host (`hasAnimatableChart`,
`docs/src/lib/anima/motion.ts`) looks for `MOTION_TARGET_SEL`: an svg part with a
`data-mark`, or one with a non-label `data-anima-role`. The role arm used to be scoped to the
Mermaid hosts, which silently left out a plain line chart: the line puts `data-mark` only on the
hit rect it draws for a detail bullet. Widening it added exactly one layout across the chart
bucket, `line` (measured with `npm run check:modifier-effects`, which reads the same selector).
Demo: `examples/line-motion.md`.

| Family | Builds |
| --- | --- |
| flowchart, state, class, ER, mindmap (anything with a `g.nodes` group) | subgraphs → nodes → edges → labels |
| sequence | participants left to right (box, lifeline, box) → messages and notes |
| pie | the disc at once (sectors reveal together, as for a chart pie) |
| gantt · XY chart · quadrant · git graph · timeline | tasks · bars, then lines · points · commits, then arrows · events |
| anything else (journey, …) | nothing — no roles, so it stays a still |
| any diagram with a clickable node (`click A "url" "tooltip"`) | nothing — see below |

The shared-graph families are found by STRUCTURE, not by name, so a new family on that renderer
animates with no change. A sequence diagram's stick-figure participants (`actor Bob`) key on their
head's center, so they build in their column like a box.

**Two diagrams stay still on purpose.** A diagram with a clickable node gets no roles: while it
animates, the host shows a sanitized COPY and hides the original, and Mermaid's tooltip and
callback listeners live on the original, so animating would silently switch them off. And a very
large diagram stays still because its baked copy passes `chartToScene`'s 256 KB markup cap —
measured on Mermaid 11.14, a 60-node flowchart bakes to ~228 KB, so the line sits near 65 nodes.

**Where the roles are written — three producers, one function:**

| Path | Who tags | Why there |
| --- | --- | --- |
| Live (Playground, Studio, Present) | the runtime, right after it writes a drawn SVG (`tagDiagramMotion`, `lib/runtime/index.js`) | the only place a live diagram is born |
| Studio HTML-player export | inherited — the bake reads the runtime's DOM | `flattenSvgStyles` clones with attributes |
| CLI HTML-player export | `lattice.js`'s player capture, on the baked copy | the CLI's diagrams come from the render worker, not the runtime |

`tagMermaidMotion` is closure-free because the CLI serializes it into the capture page with
`toString()`, exactly as it does `flattenSvgStyles`. In the runtime it must never throw: it runs in
the render queue's success path, where a throw would be caught as a RENDER failure.

**Two things the live host does that a chart never needed.**

1. **It hears the diagram draw.** The runtime draws after the render the host rebinds on, so at
   rebind time a diagram is still source. The runtime fires `lattice:diagram-drawn` on
   `window.frameElement` — the host's `<iframe>` element, which survives a srcdoc rewrite while the
   document does not — and the host rebinds inside that synchronous call, before the browser paints
   the still. A first cut watched the frame DOCUMENT with a MutationObserver; measured in the
   Playground, the watch landed on the frame's initial document, the deck's document replaced it,
   and the diagram showed as a still for ~250 ms before the host's next rebind found it.
2. **It bakes the live SVG first.** The animated copy passes through `sanitizeSlideHtml` (HARD RULE
   #22), which removes Mermaid's `<style>` and every `<foreignObject>` label. So the host runs the
   same `flattenSvgStyles(svg, win, { foreignObjectLabels: 'text' })` bake the HTML player export
   uses, through the `prepare` hook on `hydrateChart`. The bake is ~21 KB, so it loads on demand —
   early, when the deck plays motion, because the Playground's frame has no pre-hide rule and a
   late load would show the still first. The exported player's diagrams are already baked, so the
   player never loads it.

**What a settled diagram looks like.** Once built, the diagram on screen is the baked copy: the same
geometry, ink and size, with labels drawn as SVG `<text>` rather than HTML. Chrome renders SVG text
very slightly heavier than the HTML it replaces. The HTML player export has always shipped this
bake, so a forwarded deck already looks this way.
