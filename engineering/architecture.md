# Architecture

How Lattice works under the hood. Read this when you want to maintain
the engine, fork it, or understand a build failure. Most deck authors
don't need to read this.

> Debugging something subtle? Check
> [gotchas.md](gotchas.md) first. It tracks the
> hacks, workarounds, and dependency quirks (Mermaid, Chromium,
> the third-party "Marp for VS Code" preview) that the engine is
> structured around — many of which aren't self-documenting in the code.

## Why the owned engine, not a Marp CLI wrapper

Lattice's engine (`lib/engine`, shipped as the `lattice.js` CLI) is
a **native re-implementation** of a Marpit-compatible slide model, not a
wrapper around Marp CLI — Lattice ships zero `@marp-team` runtime
dependencies (`engineering/marp-independence.md` tracks the scorecard).
Two capability gaps drove that choice, beyond general control over
rendering:

**Mermaid pre-rendering.** Marp CLI doesn't render Mermaid diagrams as
SVG; it leaves them as `<pre><code class="language-mermaid">` blocks
that the consuming environment (browser, viewer) is supposed to render
at view time. For PDF output that's a problem — the PDF is the final
artifact, there's no later environment. So Lattice intercepts every
Mermaid block, runs it through `mmdc` (the Mermaid CLI) to get an SVG,
and inlines the SVG into the slide HTML before the PDF render.

**Theme injection.** Mermaid's theming requires a `%%{init}%%` directive
inside each fenced block. Doing that manually in every diagram is
tedious. Lattice injects the directive automatically based on the
active palette (loaded from `palettes/<n>.css`), so deck authors write
plain Mermaid without theme prefixes.

The engine's HTML structure — the `<section>` wrapper, the
`data-lattice-pagination` attribute, the slide chrome (`<header>`,
`<footer>`, pagination via `::after`) — deliberately matches Marpit's own
output shape. That compatibility is a real, standing interop surface (the
Export-to-Marp bundle, the third-party VS Code preview), not the
architectural frame: it's why a plain CSS theme written for Marp mostly
works against Lattice output, not why the engine exists.

## The build pipeline

```text
deck.md  ─┐
          │
palettes/   │
  indaco. │
  css   ──┼─→  parsePaletteVars()  ──→  resolveMermaidThemeVars()
          │              │                       │
lattice.  │              │                       └─→  themeVariables
  css     │              └─→  paletteCSS              ─┐
  (incl.  │                          │                 │
  DIAGRAM │                          │                 │
  OVER-   │                          ▼                 │
  RIDES   │                                            │
  section)│                                            │
          ▼                                            │
Mermaid blocks ──→ %%{init: { themeVariables } }%% ──→ │
  in deck                                              │
       │                                               │
       └─→ mmdc ──→ inline SVGs ──→ markdown with SVGs─┤
                                                       │
       lattice.css + paletteCSS ──→ <style> ──────────┘
                                                       │
                                                       ▼
                                        HTML (Marpit-compatible structure)
                                                       │
                                                       ▼
                                              puppeteer print PDF
```

The renderer is a single Node script. No framework, no plugins, ~1000
lines. Its job is:

1. Parse argv: `lattice.js source.md theme.css output.pdf [palette]`.
2. Read the palette file. Parse `:root { ... }` blocks into a flat
   variable map.
3. For each ` ```mermaid ` block in the source: prepend a `%%{init}%%`
   directive containing the resolved theme variables (no `themeCSS` —
   per-diagram CSS reaches the inline SVG via the host page cascade).
   Run `mmdc` on the block. Replace the fence with a `<div>` wrapping
   the rendered SVG.
4. Parse the slides from the markdown (split on `---`). For each
   slide: read frontmatter directives (`_class`, `_header`, etc.),
   render the body via a small markdown-it-compatible converter, apply
   per-class scaffolding (header, footer, pagination ::after).
   Structured layouts (`cards-grid`, `cards-stack`, `compare-prose`,
   `split-panel`, `stats`, etc. — full list below in
   [Layout categories: structured vs unstructured](#layout-categories-structured-vs-unstructured))
   rewrite their `ul`/`ol` body into purpose-built DOM the CSS targets;
   unstructured layouts pass through as plain semantic HTML.
5. Emit one HTML file. Inline `<style>` contains the palette CSS and
   the Marp theme CSS, in that order.
6. Hand the HTML to Puppeteer. Print to PDF at 1280×720 with the
   exact slide dimensions.

## Layout categories: structured vs unstructured

Every layout falls into one of two categories. The distinction matters
because it changes what the source markdown looks like and where bugs
are most likely to live.

**Structured layouts** are post-processed by `lattice.js`: a
flat `ul`/`ol` (sometimes with nested children) is rewritten into
purpose-built DOM (`.card`, `.stat-item`, `.vcard`, `.feat-card`,
`.compare-prose-inner`, `.panel-left`/`.panel-right`, etc.). The CSS
targets that generated structure. Authors write a list; the
post-processor turns it into the layout.

**Unstructured layouts** are rendered by CSS alone from the semantic
markdown-it output. No DOM rewriting happens — the headings,
paragraphs, and lists you write are the headings, paragraphs, and
lists the CSS styles.

| Category | Classes | Post-processor |
|---|---|---|
| Structured | `cards-grid`, `cards-stack`, `checklist`, `compare-prose`, `compare-code`, `list-tabular`, `quadrant`, `radar`, `roadmap`, `split-panel`, `stats`, `verdict-grid`, `word-cloud` | yes — `lattice.js` rewrites DOM |
| Unstructured | `title`, `divider`, `closing`, `content`, `diagram`, `quote`, `list`, `list-steps`, `big-number`, `image`, `code` | no — CSS-only |

Modifiers (`dark`, `mirror`, image-specific `full` / `contain`, etc.)
compose with both categories.

**Authoring implication.** Every structured layout has a single
canonical list shape documented in its component's `<name>.docs.md`.
Deviating from that shape (wrong list type, wrong nesting depth,
missing `**Title.**` marker, etc.) causes the post-processor to fall
back to the raw list rendering, which the CSS does not style. When a
structured slide looks wrong, check the source list shape first.

**Audit implication.** The owned `lib/engine` is canonical for every
first-party render path. The per-component semantic-invariant suite in the
integration tier (render via `lib/engine` → assert structure / computed-style)
catches drift before merge. (The marp-vs-engine pixel-parity gate was retired
with marp in P4 — see
`engineering/decisions/2026-06-12-p4-regression-gate-retire-marp.md`.)

## The runtime path

`lattice-runtime.js` is the browser-side complement. Same theme
resolution logic, but operates against the live DOM:

1. On load, read CSS custom properties from `document.documentElement`
   (which has the palette's `:root` block applied via the loaded
   `<link rel=stylesheet>`). It supplies those reads as the `readToken`
   port to the shared `MERMAID_VAR_MAP` in `lib/plugins/mermaid/shared/mermaid-theme-map.js`
   — feeding only themeVariables, not themeCSS.
2. Watch the DOM for `<pre><code class="language-mermaid">` and
   `<marp-pre><code>` blocks (Marp preview emits the latter). Upgrade
   them to `<div class="mermaid">` so Mermaid's own renderer picks them
   up. Call `mermaid.run()`.
3. A MutationObserver re-runs step 2 when the live preview re-renders
   the slide DOM after a markdown edit. The DIAGRAM OVERRIDES section
   of `lattice.css` is already loaded as a page stylesheet, so the
   rules cascade onto the in-DOM SVG without any per-diagram injection.

## Why two paths

The build path produces canonical PDFs. The runtime path produces live
HTML preview in editors that support Marp (VS Code, etc.). Both consume
the same palette file. Both produce visually equivalent output.

A theme author edits one file (`palettes/<n>.css`); both paths update.
The structural mapping (`MERMAID_VAR_MAP`) lives ONCE, in
`lib/plugins/mermaid/shared/mermaid-theme-map.js`, and each path supplies only a `readToken` —
`getComputedStyle` in the browser, offline token resolution in Node. It used to
be duplicated, on the reasoning that the two target different runtime
environments; the duplication drifted to 38 differing values before anything
compared them, because nothing did. `test/unit/core/diagram-theme-parity.test.js`
now compares them, and `fontFamily` is the single sanctioned divergence.

## Where transforms live — the four roles

A slide DOM transform can live in one of four places. The rule is
**a transform kernel lives next to whatever it is most tightly coupled
to** — so the location tells you the kind of thing it is, and vice
versa:

| Role | Coupled to | Home |
|------|-----------|------|
| **Component transform** | one component's CSS/manifest | `lib/components/<bucket>/<name>/<name>.transform.js` (roadmap, journey, word-cloud, the chart layouts) |
| **Bucket-family transform** | one bucket | `lib/components/<bucket>/_<bucket>-family/` (`_chart-family`) |
| **Workspace library** | nothing in Lattice — spin-off-able, gated by a boundary check | `docs/src/lib/<name>/` (Cadenza, LTT, Lente, Suono, Vetrina, **Calco**, the office-export library behind `.odp` and editable `.pptx`: `2026-10-06-calco-office-export-library.md`, and **Trama**, the graph-chart layout library the flowchart, the state chart and hub-spoke draw through: `2026-09-27-trama-graph-chart-library.md`, and for its radial kernel `2026-10-05-trama-radial-layout.md`) |
| **Structural primitive** | nothing — any component opts in | `lib/core/` (coda, split-panels, below-note, slot-label-lift, match-section, resolve-palette, html-lists, section-walk) |
| **Registry + render adapters** | the wiring across render paths | `lib/transformers/` |

One structural primitive is also an ORDERING constraint, which is rare enough
to name here: `coda` is the FIRST entry in the transformer registry, and that
position is part of its contract rather than a preference. It harvests a slide's
trailing editorial beats into the frame's `.cell-coda` cell before any
component transform runs, because three components rebuild their whole section
from the authored markup — a pass that ran later would find nothing left to
re-parent. Every rebuilder therefore peels the cell the way it already peels a
trailing `<footer>` (`peelCoda`, one implementation). See
`engineering/decisions/2026-08-24-universal-coda-cell.md`.

The distinction that surprises people: `split-panels` lives in
`lib/core/`, not with a component, because it is a *structural
primitive* — two distinct components in two buckets (`split-panel` in
statement, `split-compare` in comparison) opt into its left-anchor /
right-content panel mechanism, and they don't even share DOM class
names. It is the same kind of thing as `split-sections`, not the same
kind of thing as `roadmap.transform.js`. Different role → different
home is correct, not an inconsistency. The same reasoning moved the
depth-aware HTML walkers into core (`html-lists.js` — top-level `<li>`
/ first-list extraction; `section-walk.js` — the shared `<section>`
walker every applyToRenderedHtml uses, as `mapSections` for a callback that
rewrites the inner and `mapSectionHtml` for one that rewrites the whole
section; both walk `splitSections`, so a section tag quoted in a comment is
text. A transform never finds slide boundaries with its own regex or
`indexOf('<section')`. The walker and its tokenizer are ESM
(`split-sections.mjs`, `top-level-h2.mjs`) behind CommonJS doors at the old
`.js` paths, so the docs bundle imports the same walk the engine runs: the
Studio preview's section count and the Playground's per-slide splitter use it
too): they are coupled to nothing,
and core importing FROM a component kernel is the inverted edge the
quality assessment flags as a boundary violation.

The `lib/transformers/` registry is the wiring layer: each entry is a
registry-shaped adapter around a kernel (which lives in one of the
first three homes), exposing the uniform interface the three render
paths consume. That two-file split (kernel co-located with its
component or in `lib/core/`; adapter in `lib/transformers/`) keeps
component folders free of render-path plumbing.

## Reading a deck's structure from source: the deck model

The render splits slides on markdown-it's top-level `hr` tokens. Everything that has to answer the same
question from SOURCE (the Studio's outline and rail, the chat edit path, narration export) reads it from
the **deck model**, `lib/core/deck-model.mjs`, never from its own regex. The model is
`@laticent/segno-languages/markdown` (docs/src/lib/segno-languages), S0 to S2 of the Segno deck pipeline: markdown-it's
block rules ported onto a flat tape, configured as `buildMd` configures markdown-it (plugin block rules
included), and held to markdown-it token for token by `test/unit/core/deck-model.test.js`. It returns the
slides, the boundaries, the front matter and the directive, fence, plugin-block and leaf ranges from one parse,
and `updateDeckModel` re-reads only the slide an edit touched.

`lib/core/slide-boundaries.mjs` (line numbers, chunks, character ranges) is the door most callers use.
`lib/core/boundary-parser.mjs` remains the markdown-it instance for callers that need tokens with inline
children (`headingSplitPoints`, through `bake-splits.js` and `slide-class-spans.js`); they can move now that the
model has an inline pass (S2, P4: `inlineOf`, each leaf parsed on first read).

**The token adapter** (`lib/core/model-tokens.mjs`) turns the model into markdown-it's tokens, field for field,
reading its configuration off the markdown-it instance it is given. `parseFromModel(md, src, env)` is `md.parse`
with the block and inline parsers replaced by the model, every other core rule running in its place. No render path
calls it yet: switching the engine is P7. `test/integration/invariants/model-parse-identity.test.js` renders every
committed deck and fixture through the real engine both ways and holds the output byte-identical. Design and
measurements: `engineering/decisions/2026-10-22-segno-deck-pipeline.md`.

## CSS owns layout; JS is a bounded post-processing set

The division of labor across the engine is sharp, and worth stating as a
contract: **CSS owns all layout and appearance; JS exists only for the things
CSS fundamentally cannot do to the HTML.** No layout is computed in JS — JS only
produces the right DOM, then CSS lays it out and styles it. (The masthead band,
the footer zones, the stage region, chart sizing, the fill modifiers — all CSS.)

CSS can't do exactly four things, and those four are the *only* reasons JS
touches a slide:

1. **Re-parent an element** — move it to a new place in the DOM.
2. **Generate content from front-matter or deck structure** — text/images/derived
   numbers that aren't in the slide's own markdown.
3. **Tag classes from state** — a front-matter mode, or a cross-slide fact.
4. **Measure the rendered result and react** — overflow.

Because the boundary is principled, the JS surface is small and **fully
enumerable** — this is the complete register of slide post-processing (the
`form` composition set + the engine chrome), each entry in a known home and
exercised by the unit suite:

| Post-process | What it does | Why not CSS | Home (kernel → adapter) |
|---|---|---|---|
| masthead lift | moves eyebrow + title into `.cell-masthead` | re-parent | `lib/forms/cell/masthead/masthead.transform.js` (kernel, co-located with the Cell) → `lib/transformers/masthead-lift.js` (registry adapter + DOM mirror) — self-contained Cell (#356) |
| Form model + chrome hook | stamps `data-form="2d"` + `data-frame="<id>"` on EVERY top-level slide, and the `form` class on the chrome-hosting ones | tag attributes + classes | `lib/integrations/markdown-it/plugins.js` (`applyFormToHtml`, `stampFormAttrs`, `formToggleClass`, `deriveSovereignFrames`) + `lib/forms/form-default.js` (the DOM twin) |
| meta Tile | inserts `meta:` into the masthead bay | front-matter text | `lib/forms/tile/meta/meta.transform.js` (`applyToHtml` + `applyToDom` + `readFrontMatter`) — self-contained Tile (#356) |
| logo Tile | inserts the `logo:` image | front-matter image | `plugins.js` `applyDeckLogoToHtml` |
| progress Tile | counts `divider` sections → dot-rail + `has-progress` | derive from deck structure | `lib/forms/tile/progress/progress.transform.js` (`applyToHtml` + `applyToDom`) — self-contained Tile (#356) |
| watermark Tile | section-number ghost | compute the number | `lib/forms/tile/watermark/watermark.transform.js` (`applyToHtml` + `applyToDom`) — self-contained Tile (#356) |
| footer / paginate / header | front-matter directives → chrome | directive parsing | `lib/engine/directives.js` (owned engine) |
| overflow signal | measures the laid-out slide → ring + "Overflows" / "Content clipped" tab, the type-floor alarm, and the Fix-Me outline | measure + react | probe `lib/core/overflow-probe.js` · WHEN/WHERE `lib/core/fit-sweep.js` · the tabs' markup `lib/core/fit-berth.js` · watchers `lib/runtime/index.js` + `lattice.js` |
| split verdict | turns the probe's EXTENT into `{ ratio, canSplit, splitRatio }` — is this overflow one a split can fix, and into how many pages | decide, then feed the overflow RING (it fed `resplitDoc` until 2026-09-01; the split is structural now and consults no measurement) | `lib/core/split-verdict.js` (`buildSplitVerdict` + `SPLIT_VERDICT_SRC` for injection), consumed by `lattice.js`'s `measureOverflow` |
| marker berth | emits the three empty, hidden marker tabs into every slide, so no watcher creates marker DOM | none — it is markup | `lib/core/fit-berth.js` (`applyToHtml` + `applyToDom`), called LAST on both paths |
| geometry bridge | sets `--_sec-1cqi` (= section width ÷ 100) so `cqi`/`cqh` sizing resolves in the preview iframe | self-measure for the container-query fallback | `lib/runtime` `patchSectionGeometry` |

Two consequences worth keeping in mind:

- **Maintenance is bounded, not sprawling.** Every logic-bearing Tile is now
  self-contained (#356): `meta`, `progress`, and `watermark` each live in
  `lib/forms/tile/<id>/` as ONE kernel exposing both adapters (`applyToHtml` for
  the string path, `applyToDom` for the live-DOM path) plus co-located CSS, and
  **both** render paths import that same file — the engine (`lib/engine/index.js`)
  and the runtime (`lib/runtime/index.js`). The old cost — two hand-copied
  injectors split across `plugins.js` and a separate DOM-path file — is retired
  (there is no `form-dom.js`); what remains is the irreducible two *methods* (a
  string surface and a DOM surface) in one place, with the unit suite asserting
  they agree (HARD RULE 1). The list above is the whole surface.
- **The `lib/forms/` catalog is a *validated*, not yet *executed*, contract (#356,
  the "light" coupling rung — `design/forms.md` §11).** The distinction matters: its
  co-located Tile *kernels* are real executed code — `meta`/`progress`/`watermark`
  are imported by both render paths (above) — but the manifest *data* is gate-checked,
  not interpreted at render. Placement is still hand-written transforms + class-keyed
  CSS, and the only manifest fields read at render are a Frame's `id` + `exemptFromChrome`
  (which Frames declare no chrome Cells, via `sovereignFrames()`, with a baked fallback
  for the fs-free browser bundle — it is what `hostsChromeCells()` answers from). The build gate (`tools/build-forms.js`) keeps manifest and
  CSS in step (token refs resolve, the `css` flag matches the filesystem, z-order
  isn't inverted, `suppresses` never drops the stage); the loader cross-validates
  referential integrity (`Tile.fits` → a real Cell; every `Cell.accepts` kind met by
  ≥1 Tile). What the manifest does **not** do is *generate* CSS — the `--frame-*` grid
  and each Cell/Tile sheet are hand-authored, co-located files (`lib/forms/cell/<id>/<id>.css`).
  So "adding a Tile is a folder" is real; "adding a new spatial Frame type" is not —
  the composition-axis `form` enum — the manifest FIELD, twelve values, not the
  twelve-Frame catalog — is still closed at twelve (mirrored in `lib/forms/index.js`,
  `lib/components/index.js`, and `lib/components/manifest.schema.json`), so a thirteenth
  axis value is a multi-file change.

## The concept model in code

The conceptual map — the four axes (Function · Form · Substance · Finish), the
structural nouns (Frame · Cell · Tile), and the typed relationships between them —
lives in `design/concepts.md`, which is deliberately implementation-free. This
section is its **implementation view**: the field, catalog, and gate behind each
concept and edge, so a reader can go from "what is Form" to "where Form is
enforced" without the concept map itself turning into engineering prose.

**Each axis — encoded and enforced by:**

| Axis | Encoded / enforced by |
|---|---|
| **Function** | `function` field on every component manifest + the validator; the families live in `dist/docs/components.json`. |
| **Form** | `form` field + the `lib/forms/` catalog (Frame/Cell/Tile manifests + integrity gates); the Frame types live in `dist/docs/forms.json`. |
| **Substance** | `substance` field + the per-substance render kernel; the sources (prose · structure · series · graph, plus `mixed`) live in `components.json`. |
| **Finish** | palette tokens (`palettes/*.css`) + the variant tiers (`lib/base/base.variants.css` + per-component `.styles.css`). |

(`design-system.md` §3/§4/§5/§6.5 own these axes; the table is the cross-cutting index.)

**Each relationship — encoded where** (the Form-internal ones are detailed in the
*CSS owns layout* section just above):

| From → To | Relationship | Encoded where |
|---|---|---|
| Function ⟂ Form ⟂ Substance ⟂ Finish | orthogonal | four separate manifest fields, separately owned |
| Form → Frame / Cell / Tile | resolves into | `lib/forms/` manifests + `forms.json` |
| Frame → Cell | produces (1:N) | a Frame manifest lists its `cells`; an integrity gate checks they exist |
| Cell → Tile | holds | `Cell.accepts` kinds; the `frame` kind is a **fixed** band split (masthead→lede/bay, footer→zones) only — content cells hold Tiles, never nested Frames (recursion rejected: `engineering/decisions/2026-06-18-frame-recursion-cells.md`) |
| Tile → Cell | fits | `Tile.fits`, the dual of `Cell.accepts`; validated |
| Component → Function | is-a | `function` field |
| Component → Frame | composes as | the `_class` token, matched against `lib/forms/frame/<id>/`; `standard` when no Frame carries the name |
| Component → composition axis | classified by | the manifest `form` field (the twelve values — NOT a Frame selector) |
| Component → Substance | binds | `substance` field + kernel |
| Component → Finish | receives | variant tiers + theme tokens |
| Component → Bucket | grouped by | `bucket` field (defaults to Function) |

**The concept ontology + drift gate.** The cross-level relationship graph itself
is encoded as `lib/concepts/concepts.json` (nodes + typed edges) and projected to
`dist/docs/concepts.json` by `tools/build-concepts.js` (`npm run docs:concepts`),
beside `components.json` / `forms.json`. A **two-tier drift gate**
(`docs:concepts:check`, run by `build:check` at pre-push + CI) keeps it honest:

- **Nodes** — every concept's claimed catalog vocabulary must resolve in the live
  `lib/components` / `lib/forms`, and the model's **counts are derived** from those
  catalogs (never hand-typed), so the map can't claim a vocabulary or count the
  engine doesn't ship.
- **Structural backbone edges** — every load-bearing relationship must be honored
  by the engine: the `produces` edge requires a Frame whose `cells` resolve; the
  join edges require the `function` / `form` / `substance` fields they claim.
  The axis-orthogonality edges and `component → Finish` have no catalog to check
  against, so they are encoded assertions, gated for internal consistency only
  (`Finish` carries no single vocabulary).

What stays prose, by necessity: the node **descriptors** (each concept's human
word, question, one-line definition) are hand-authored — there is no structured
source to derive them from — and **Form's *execution*** is still at the "light
coupling" rung (the manifests are a validated contract, but render places via the
hand-written transforms + CSS above, not manifest-driven placement; see `forms.md`
§11 and `engineering/decisions/2026-06-16-form-manifest-medium-independent-contract.md`).

## Docs-site render bridges

The docs site (`docs/`, a separate Astro + React package) renders live deck
previews on three surfaces (landing, playground, the Studio, plus component
specimens). After the shadcn migration (#319–#325) and the
deck-preview consolidation (#331/#335) these share one render stack — a render
fix lands once, not per surface (see
`engineering/decisions/2026-06-14-deck-preview-consolidation.md`):

- **`docs/src/lib/load-engine.ts`** — on-demand singleton that injects the
  `~554KB-gz` engine bundle (`window.LatticePlayground`) only when a surface
  first needs it (off the critical path; keeps mobile LCP sane).
- **`docs/src/lib/theme-fetch.ts`** — `createThemeFetcher(themeBase)`: fetch +
  cache theme CSS, register via `PG.addThemes`. The one theme-fetch path all
  bridges use.
- **Single-slide** — `docs/src/playground/single-slide-render.ts` (one rendered
  `<section>` in a scaled `srcdoc` iframe) wrapped by the React
  `docs/src/components/DeckPreview.tsx`. Backs the landing islands, the 53
  component specimen pages, **and every Studio preview** — the editor preview,
  Present, the slide-overview grid, and the thumbnail grids (Foundry, Finish,
  Layout Studio, the add-slide and reshape pickers).
  **One `<section>` in the frame does NOT mean one slide through the engine.** A
  host that knows a slide's place in a deck passes `slideIndex` + `slideCount` +
  `slideMarkdown`, and the renderer renders the WHOLE deck and narrows the output
  to that section — because the engine derives a slide's page number from its
  ordinal position among the sections it parses and accepts no offset, and because
  a lone slice also loses inherited running-global directives (a mid-deck
  `<!-- class: … -->`; `header` and `footer` no longer carry, and a `paginate` comment is ignored) and the deck-scoped progress track. Narrowing is skipped
  whenever the engine's section count disagrees with `slideCount` — a
  `split: headings` deck expands one authored slide into several,
  and picking by index there would paint the WRONG slide — in which case the
  shown slide is re-rendered alone and honestly numbered 1 of 1. See
  `docs/src/playground/single-slide-render.alignment.test.ts` and the "A live preview
  prints 1 as the page number" entry in `engineering/gotchas.md`.
- **Multi-slide filmstrip** — `docs/src/playground/deck-preview.js` (patch-vs-
  rewrite, FIT/SYNC agents, content-visibility). Backs the playground and the
  Studio (see `2026-06-13-shared-deck-preview.md`). The Drawing Board's vanilla
  render controller was deleted with its route (P5 of the Studio succession);
  the Studio drives the same filmstrip from React.

This is docs-site plumbing, distinct from the engine transform kernels above.

## The Mermaid theming wall

Mermaid's theming API has known limits we work around:

**Some diagrams ignore `themeVariables` entirely.** Journey hardcodes
X11 named colors. C4 hardcodes a Plant-spec palette. Mindmap reads
cScale verbatim. ZenUML doesn't render at all under `mmdc` (it emits
HTML/Tailwind classes that need an external stylesheet). The DIAGRAM
OVERRIDES section at the bottom of `lattice.css` patches the gaps with
palette-blind CSS rules that consume `var(--mermaid-*)`. The rules
reach the inline SVG via the host page cascade — no Mermaid `themeCSS`
init parameter is used (which historically had its own parser quirks
around CSS comments and the `>` combinator; both now moot).

**Mermaid timeline's `section--1` offset.** The timeline renderer uses
`f = r % h - 1` for its section class index, so the first period gets
literal class `section--1` (double-dash, minus-one). Mermaid's
auto-generated CSS doesn't cover that selector; we cover it explicitly
in the DIAGRAM OVERRIDES section, and we also set `cScaleLabel0..11` so
even uncovered text elements fall back to a tested-contrast dark ink
rather than Mermaid's auto-derived white-on-pale.

## Parts and layers

The tree is a stack of parts, each on a layer, and a part imports only parts on its own layer or
below: leaves and the workspace libraries (0), `lib/core` (1), contracts over core (2), the catalog,
the package format (3), adapters and plugins (4), `lib/engine` (5), what uses the
engine (6), `lattice.js` (7), the docs site (9–16), `tools/` (20). Generated files under `lib/` are
seams: a build step writes them from above, and the layers below read them by name. A plugin
imports only its own folder, the workspace libraries and the plugins it `requires`, and nothing
else imports a plugin's folder. chart-family is the one exception, and it is listed: its kinds'
remaining engine imports, each listed in `tools/structure.sanctioned.json`, can only fall.

`tools/structure.js` holds the map (`PARTS`), with each part's one-line `about`, and reports each part's size, coupling and cohesion;
`build:check` fails on a part loop, an upward import or a plugin-boundary break
(`tools/check-structure.js`). A new top-level folder goes into `PARTS` on its layer, with an
`about`: `tools/build-codemap.js` renders the parts, plus the folders that hold no code, into
`dist/engineering/codemap.md`, and its `--check` fails on a part or folder with no line. The layers,
what moved to make them hold, and what is still worth splitting:
`engineering/decisions/2026-10-11-codebase-structure.md`.

## File layout, from the renderer's point of view

The renderer expects this layout relative to its own location:

```text
lattice.js
palettes/
  cuoio.css      (default palette; or whatever palette is named)
  indaco.css
lattice.css      (passed as argv[2])
```

The palette file is resolved as `path.join(__dirname, 'themes', name + '.css')`.
The lattice engine theme is whatever path argv[2] points to. Examples and
other files have no fixed location requirement.

## Packages: one shape for themes, components, finishes, motion and plugins

`lib/packages/` is the package spine
(`engineering/decisions/2026-09-23-portable-packages.md`). A package is a folder named
for the item, holding `<name>.manifest.json` plus role files (`<name>.styles.css`,
`<name>.css`, …). The manifest's `name` is the identity; the folder name, every file's
`<name>.` prefix and a theme's `@theme` are projections of it.

| File | Job |
|---|---|
| `kinds.js` | one row per type: repo root, layout, required/optional/code/output roles |
| `read.js` | files → validated package; strict for the repo, lenient for an import |
| `write.js` | package → files, every projection rewritten from the manifest |
| `index.js` | the generated index and the in-memory registry (`add` / `list` / `remove`, reserved names) |
| `fs.js` | the build's one folder walk. Not re-exported by `index.js`, so the rest bundles into the browser |

Themes and components are discovered through `fs.js`: `loadAll`, the theme catalog,
`listThemeManifests`/`listThemeFiles` and `checkPackageIdentity` all share it, and
`tools/build-packages-index.js` writes `lib/packages/packages.generated.json` from it.
Themes are folders, `palettes/<name>/<name>.css` beside `<name>.manifest.json` (the `folder` layout,
phase 5 of the note); `lib/palette/files.js` is the helper the tools and tests list them with.

## Plugins: capabilities as packages

`lib/plugins/` is the plugin host (`engineering/decisions/2026-09-27-plugin-system.md`; working
guide `lib/plugins/README.md`). A plugin is a `type: "plugin"` package — the spine's fifth kind —
that contributes syntax, renderers and components. Its manifest declares **what**; its
`<name>.syntax.mjs` (grammar, pure) and `<name>.render.js` (renderers, may load a library) say
**how**; `tools/build-plugin-registry.js` checks the two agree, resolves `requires`/`optional`,
and freezes `grammar.generated.mjs`, `registry.generated.js` and `blocks.generated.mjs` (the
boundary parser's straight-line block installer).

| File | Job |
|---|---|
| `resolve.js` | every rule that fails the build by name: one-to-one, dependencies, cycles, anchors, trigger/token/component collisions |
| `host-grammar.mjs` | installs plugin rules in dependency order (ESM, library-free) — the engine's path; the boundary parser installs the same block rules through the generated `blocks.generated.mjs`, held to this order by tests |
| `host.js` | the engine's entry: grammar plus renderers, each wrapped fail-soft, with a frozen `ctx` |

`lib/engine/index.js` calls `installPlugins` where it used to call `installMath`, and names no
plugin; `createEngine({ math: false, mathOutput })` map onto `plugins: { disabled, options }` in
one place (`pluginConfigFor`). **Math** is the first plugin; function-plot, Mermaid and the chart
family follow, each phase deleting what it replaces (`checkPluginMigration` counts what is left).

## The smoke test

`npm test` (defined in `package.json`) builds both example galleries
and runs a regression check: extract hex colors from each rendered
SVG, compare to the committed baselines. Drift → test fails. The
baselines live at `examples/*.pdf` (the visual ground truth) and a
small fixture directory with per-diagram color sets.

A new theme should pass the smoke test against its own baselines after
they're captured. The smoke test catches the most common breakage
pattern: a CSS variable rename or a Mermaid theme variable name
collision producing colors that no longer match the design intent.

## Adding a new layout

A new slide layout is a CSS class in `lattice.css`. The convention:
the `<!-- _class: foo -->` directive in the markdown maps to a CSS
class `section.foo`, and that class describes the layout. Layouts
should be palette-blind — no hex literals, only `var(--token)` color
references. See [skill.md](../design/skill.md) for the existing layouts and
their authoring contracts.

If a layout needs new color tokens (not just rearrangements of
existing ones), add them to `palettes/indaco/indaco.css` (and any other palette)
with semantic names
that describe the role rather than the appearance. `--accent-soft`
beats `--pale-blue-bg` because the role survives a palette swap.

## Dependencies

- **Mermaid CLI** (`mmdc`): pre-renders mermaid blocks. Bundled in
  `package.json`. The CLI brings its own Puppeteer/Chromium for
  rendering SVGs.
- **Puppeteer**: prints HTML to PDF. Bundled. Auto-downloads a
  Chromium on install.
- **highlight.js** (optional): syntax highlights code blocks. The
  renderer falls back to monochrome if `hljs` is missing.
- **dagre** (`dagre-d3-es`, MIT): places the boxes of a `flowchart` (through Trama,
  `@laticent/trama`, the graph-chart library, which is handed dagre and never imports
  it) and of a `state-chart` that BRANCHES (the same library). Never bundled into the
  runtime: it is built to a standalone `dist/lattice-dagre-min.js` that a host tags
  before `lattice-runtime-min.js`, and the CLI export inlines the same IIFE for a
  deck with a flowchart, or with a machine that actually branches. A state-chart
  chain is laid out by the reading-order grid and needs no engine, which is why that
  delivery is conditional: inlining it cost every reader of every deck 25.9 KiB
  gzipped. The export asks Trama's own `isChain` of each machine to decide. Absent, a
  branching machine falls back to that grid and a flowchart keeps its measuring tiles;
  the runtime says so on the
  console. See `engineering/decisions/2026-09-06-state-chart-dagre-layout.md`,
  `2026-09-24-state-chart-fit-and-paint.md` and
  `2026-09-27-trama-graph-chart-library.md`.
- **No build system.** No webpack, no rollup, no TypeScript compiler.
  The renderer is plain Node, the runtime is plain ES2017+ JavaScript,
  the CSS is plain CSS. A future palette author or layout contributor
  shouldn't need a toolchain.
