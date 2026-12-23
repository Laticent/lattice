# The Lattice Design System

**Purpose · Layout · Content · Theme — the four decisions, organized as layouts.**

This document is the canonical mental model for Lattice. It is the
*meta*-organization that sits above the existing references — it tells
you what kind of thing each layout, modifier, chart engine, or palette
token *is*, and how they compose.

If you read exactly one Lattice document, read this one. The other
references (`skill.md`, `theming.md`, `architecture.md`,
`lib/base/base.docs.md`, per-layout `<name>.docs.md`) become
specialist references for one layer once you have this model.

This doc **owns the four decisions**. For how they relate to the structural nouns
(Frame · Cell · Tile from `forms.md`) and to the layout — the whole concept
map on one page — see `design/concepts.md`.

---

## 1. The problem this solves

Lattice grew organically from a small palette and a handful of card
layouts into 80 layouts, ~18 modifiers, five native chart engines, one
external diagram pipeline (Mermaid), three rendering paths, and 14
palettes. Each addition was internally consistent; collectively they
had no shared vocabulary.

Symptoms a new author hits:

- "Which layout do I want?" has no answer except *scroll the gallery*.
- "Charts" (quadrant, radar, native SVG) and "diagrams" (Mermaid) are
  authored, classed, and rendered three different ways even when they
  express the same thing (e.g. `matrix-2x2` vs `quadrant`).
- Cross-cutting modifiers (`dark`, `compact`, `accent`,
  `mirror`, `numbered`) work on some layouts and silently no-op on
  others. The matrix of valid combinations isn't written down.
- New layouts get added ad hoc with inconsistent naming
  (`cards-grid` vs `verdict-grid` vs `matrix-2x2` vs `kpi`).
- Third-party libraries (Mermaid; potentially D2, Vega-Lite, PlantUML)
  have no clean plug-in boundary.

The diagnosis is not "too much" — it's **no taxonomy**. This document
supplies one.

---

## 2. The four decisions

Every Lattice slide is a stack of four independent decisions:

```text
┌────────────────────────────────────────────────────────────┐
│  PURPOSE    what the slide does for the audience           │  ← catalog
│             7 families — Anchor · Statement · Inventory ·  │     grouping
│             Comparison · Progression · Evidence · Imagery  │
├────────────────────────────────────────────────────────────┤
│  LAYOUT     the spatial composition that holds the answer  │  ← ~10 shapes,
│             bookend · divider · canvas · grid · stack ·    │     not 35
│             ledger · panel · matrix · scatter · timeline · │
│             split                                          │
├────────────────────────────────────────────────────────────┤
│  CONTENT    what fills the layout                          │  ← 4 sources,
│             prose · structure · series · graph             │     one engine
│                                                            │     contract each
├────────────────────────────────────────────────────────────┤
│  THEME      palette tokens + cross-cutting modifiers       │  ← already
│             dark · compact · accent · mirror ·     │     clean
│             numbered · background · period                 │
└────────────────────────────────────────────────────────────┘
```

The four decisions are **independently replaceable**:

- Swap the **Theme** (palette + dark modifier) → same deck, new mood
- Swap the **Layout** (grid → stack) → same data, new shape
- Swap the **Content** source (Mermaid → D2) → same shape, different renderer
- Swap the **Purpose** by re-classing → the slide says something else

The four decisions also correspond to **the four audiences** Lattice serves:

| Decision    | Owned by              | Lives in                            |
|-------------|-----------------------|-------------------------------------|
| Purpose     | Deck authors          | choosing which layout to use        |
| Layout      | Layout designers      | `lattice.css` layout blocks         |
| Content     | Engine maintainers    | `lib/*.js` post-processors, Mermaid |
| Theme       | Theme designers       | `palettes/*.css`, modifier rules    |

---

## 2.5 The vocabulary — one word per decision

Each decision has **one word**, used everywhere: code, manifests, docs, UI,
prompts and author-facing copy. **No second synonym anywhere.** The layout
manifest names three of them as fields (`purpose`, `frame`, `content`); the
fourth, the Theme, is set in the deck's front matter.

| Decision | Manifest field | The author's question | The author's verb |
|---|---|---|---|
| **Purpose** | `purpose` | "what's the point of this slide?" | *(rarely changed — it's the intent)* |
| **Layout** | `frame` | "how is it laid out?" | "show it as cards / steps / a list" |
| **Content** | `content` | "what goes on it?" | "write / paste this" |
| **Theme** | — (`theme:`) | "what should it feel like?" | "make it formal / sketchy / dark" |

**The Theme is the whole look.** `theme:` names one, which sets a default for
each part; each part is its own front-matter key and overrides it — no single
key does two jobs:

| Part | Key | What it sets |
|---|---|---|
| **Palette** | `palette:` | the colors |
| **Typography** | `typography:` | the fonts |
| **Mode** | `drawing:` | the rendering *mode* — the typographic hand: `clean` (clean default) / `sketch` / `sketch-headings` |
| **Finish** | `finish:` | the background treatment painted *behind* content: `finish: <name> <strength> <mask>`, `none` / `atrium` … `gallery` |

The Theme also carries an **accent** sub-family — small marks on chrome (not
finishes), each its own front-matter key, palette-blind, defaulting to today's render:

| Register (human) | Key | What it sets |
|---|---|---|
| **Spectrum** | `spectrum:` | the stripe on the slide edge, one word per axis: style (`rainbow`/`solid`/`duo`/`mono`/`off`), edge (`top`/`left`/`right`/`bottom`), weight (`regular`/`hairline`/`thick`) |
| **Card spectrum** | `card-spectrum:` | a stripe on card surfaces with its own style, never the slide edge's, one word per axis: style (`off`/`rainbow`/`solid`/`duo`/`mono`), edge (`left`/`top`/`right`/`bottom`), weight (`regular`/`hairline`/`thick`) |
| **Trim spectrum** | `trim-spectrum:` | the style of the structural accents (`quiet`/`rainbow`/`solid`/`duo`/`mono`), never the slide edge's — quiet = an accent-tint hairline by default |
| **Corners** | `slide-corners:` | whether the slide's own surface is square or rounded (`square`/`rounded`) — square is the default; the engine sets how round, and clips with `clip-path` so the brand bar follows |
| **Heading rule** | `heading-rule:` | the heading underline (`auto`/`full`/`short`/`accent`/`none`) |
| **Eyebrow** | `eyebrow:` | the kicker's mark (`plain`/`dot`/`stroke`/`arrow`/`underline`); its face comes from `typography:` |
| **Headline alignment** | `headline-align:` | the framing-text cluster's horizontal alignment (`auto`/`left`/`center`/`right`) — `auto` keeps each layout's own default; `left`/`center`/`right` pin the whole cluster, even on a layout whose default is the other way |

The accent registers are documented for authors in `lib/base/base.registers.docs.md`; design in
`engineering/decisions/2026-07-15-accent-finish-consolidation.md`.

They compose: `palette: indaco` + `drawing: sketch` + `finish: atrium` is a
hand-drawn deck in indaco's blue on an atrium finish. *(The key is `drawing:`,
not `style:` — Marp already owns `style:` for inline-CSS injection.)*

**The one word we legislate against: "look."** It is ambiguous — it means
the **Layout** *or* the **Theme** feel, the only collision in the
model. It is never a canonical term; resolving "make it look different" into
*Layout* vs *Theme* is an explicit interpretation step (the AI asks or infers).
Any word outside the canonical table is a convenience term, not a concept, and
is scoped or retired rather than allowed to drift.

**The Layout decision is the composition *system*.** `design/forms.md`
ratified the slide-scale model (Frame + Cell + Tile): it answers "how is this
composed?". The twelve values (`split`, `panel`, `grid`, …) are **Frame
types** — a Frame is *the slicer*, the object that carves a box into Cells.
It is **not** a synonym for "Layout": the Layout is the per-slide pick, the
Frame is the slicer it selects. A layout therefore *selects a Frame* and binds
Content into the Cells it produces. `design/forms.md` owns the Frame, Cell
and Tile vocabulary; this doc owns how a *layout* selects a Frame. An author
never names a Frame on a slide; a layout manifest names one with its
`frame: <name>` field.

The **authored-part → Cell map** — which slot (eyebrow, title, lede, content,
key-insight, below-note, caption, footer, …) hoists into which Cell — is owned by
`design/forms.md` §5.1, under the same one-word law. Two consequences of
that law worth stating here: the lead statement is the existing **`subtitle`/lede**
(there is no coined "heart" noun), and a layout's non-hoisted parts (e.g. a
`caption`) stay layout-owned *inside its stage Cell* rather than becoming a new
slot. The `conformance: "strict"` manifest opt-in makes the map machine-enforced.

---

## 3. The 7 purposes

| Purpose        | The audience leaves knowing…                       | Examples |
|----------------|----------------------------------------------------|----------|
| **Anchor**     | where they are in the deck                         | `title`, `divider`, `closing` |
| **Statement**  | one declarative claim                              | `big-number`, `quote`, `split-panel`, `content` |
| **Inventory**  | a parallel set of related items                    | `inventory`, `cards-grid`, `cards-stack`, `list`, `actors`, `agenda`, `glossary`, `list-tabular`, `checklist`, `q-and-a`, `logo-wall` |
| **Comparison** | how two or more options differ                    | `compare-prose`, `compare-code`, `table`, `verdict-grid`, `decision`, `matrix-2x2` |
| **Progression**| an ordered movement through stages or time        | `list-steps`, `roadmap`, `gantt`, `kanban` |
| **Evidence**   | data that supports the argument                    | `stats`, `kpi`, `chart-family` (progress, piechart, timeline-list), `radar`, `quadrant`, `word-cloud`, `diagram`, `code` |
| **Imagery**    | a visual that carries its own meaning              | `image` |

A manifest's `purpose` can also be **`arrangement`**, which is not an eighth
audience purpose: it marks a HOST layout (`hosts: "panes"` —
`columns`, `rows`) whose body is two other layouts, each with its own
purpose. The host does nothing by itself; its panes do the work.

Test: an author opens a blank slide. The question "what is this slide
*for*?" must have an answer that is one of these seven. If a real
slide is hard to place, the families are wrong. The current ~35
layouts mapped cleanly into seven.

The audience-purpose taxonomy organizes the catalog and the docs. On
**disk**, layouts are grouped slightly differently: seven purpose
buckets plus six content- or domain-defined buckets (`chart`,
`diagram`, `math`, `code`, `legal`, `connect`) that colocate layouts
sharing a renderer kernel or domain vocabulary, and `arrangement`, the host
layouts' bucket and purpose. The `purpose` field on
every manifest is unchanged; the disk grouping is reflected in an optional
`bucket` field. For 39 of the 80 layouts `bucket === purpose` (measured 2026-11-11
from `dist/docs/layouts.json`); for the other 41 the bucket diverges to keep maintenance localized. See §9.

---

## 4. The 12 frames

| Frame        | Description                                                 | Used by |
|--------------|-------------------------------------------------------------|---------|
| **bookend**  | Dark, centered, no chrome — full-canvas anchor              | Anchor (title, closing) |
| **divider**  | Dark band or full slide marking a section boundary          | Anchor |
| **canvas**   | One element fills the working area, centered                | Statement, Evidence, Imagery |
| **grid**     | N cells in M columns × K rows, each cell parallel           | Inventory, Comparison |
| **stack**    | N cells stacked vertically (or horizontally), each parallel | Inventory |
| **ledger**   | Row-per-item table with consistent columns                  | Inventory, Comparison, Progression, Evidence |
| **panel**    | Two zones: prominent content + supporting context           | Statement |
| **matrix**   | Cells indexed by two axes (categorical × categorical)       | Comparison, Progression, Evidence |
| **scatter**  | Points in a 2-D plane (continuous × continuous)             | Evidence |
| **spatial**  | Points or regions placed by real-world geography (a basemap)| Evidence (map) |
| **timeline** | Items along a single ordered axis                           | Progression |
| **split**    | Two co-equal zones, side-by-side or top-bottom              | Comparison |

(Twelve entries. `split` is comparison's co-equal halves where `panel`
has a prominent side; `spatial` is the newest — positions fixed by an
external geographic coordinate system, not chosen by a grid or axis,
which is what `scatter` and `matrix` can't express. See the `map`
layout.)

---

## 5. The 4 content kinds

The **content** is what the author authors. Lattice supports exactly
four content sources today, and a new chart library, diagram
language, or data format must plug in as one of these four — this is
the engine's only plugin point.

| Content       | Author writes…                              | Renderer                                            |
|---------------|---------------------------------------------|-----------------------------------------------------|
| **prose**     | Headings, paragraphs, inline emphasis       | Markdown → semantic HTML; CSS does everything       |
| **structure** | Headings + nested lists with conventions    | `lib/*.js` post-processor rewrites lists into purpose-built DOM |
| **series**    | Tabular DSL (axes + datapoints as bullets)  | `lib/plugins/chart-family/chart-family.dispatch.js` + per-chart kernel |
| **graph**     | External graph language (Mermaid today)     | External tool (mmdc) → SVG, palette injected        |

**Content is about the AUTHOR, not about SVG.** The table used to carry an
"Output" column reading DOM · DOM · SVG · SVG. That was false, and it was the
seed of a long-running confusion: four of the thirteen chart layouts draw no
SVG at all (kanban, progress, roadmap, timeline-list are HTML/CSS boxes), and
three more mix the two. What a layout is *drawn with* is a separate,
orthogonal fact, declared per layout as `render` — see §5.5.

**The unification this gives us.** "Chart" and "diagram" are no longer
separate concepts. Both are visualizations; the split is by **data shape**:
series is tabular, graph is topological, structure is hierarchical. Authors
learn one question — "is your data a table, a network, or a hierarchy?" —
instead of memorizing engines.

A new graph language (D2, PlantUML) plugs into the **graph** contract;
a new chart library (Vega-Lite, Observable Plot) plugs into the
**series** contract; a new declarative layout plugs into **structure**;
a pure-CSS layout plugs into **prose**.

### The `mixed` escape hatch

A boardroom-pitch layout may combine prose and structure in one
slot — one prominent recommendation beside supporting cards. For such a
layout, the manifest declares `content: "mixed"`. The loader allows
this **only when `frame === 'panel'`**: the panel frame is what makes
combining content kinds coherent (one prominent item beside supporting
structure). `mixed` is not a fifth plugin contract; it's a declaration
that the layout composes two existing contracts. The four-kind content
plugin point is unchanged.

The loader also allows it on a layout that **hosts panes**
(`hosts: "panes"`): `columns` and `rows`, whose body is two panes, each
a whole layout with its own content. That is composition in the
same sense, one level up, so they declare `mixed` rather than borrowing
one of their panes' content kinds (ruling, 2026-09-29;
engineering/decisions/2026-09-28-generic-pane-layouts-authoring.md).

### 5.5 "Chart" means four different things — here they are, separated

The word *chart* does four jobs in this codebase, and reading any one of them as
the others is the single most common source of confusion. They are independent;
knowing one tells you nothing about the others.

| The thing | Where it lives | What it answers |
|---|---|---|
| **`content`** | manifest, §5 above | What the AUTHOR writes — a table of numbers (`series`), a network (`graph`), a hierarchy (`structure`), prose |
| **`bucket`** | manifest + the folder path | Which directory the files sit in. **Nothing else.** |
| **chart-family membership** | the `kernel` block in each chart's manifest (frozen into `lib/plugins/chart-family/shared/chart-registry.generated.js`) | Whether the dispatcher wraps it in `.chart-frame` — the shared eyebrow / subtitle / caption / status skeleton |
| **`render`** | manifest, gated | What the picture is DRAWN with — `svg`, `html`, or `hybrid` |

Read out loud, for the layouts where they disagree:

- **`state-chart` is a diagram by content** (`graph` — states and transitions
  are a network) that **lives in the chart bucket** (it shares the chart frame's
  chrome) and **renders hybrid** (an HTML `<ol>` the browser pass measures, then
  paints into an SVG overlay).
- **`journey` and `roadmap` are neither** by content: both are `structure`.
  They sit in the chart bucket for the same frame-sharing reason; journey renders
  hybrid, roadmap renders pure HTML.
- **`diagram` is the only member of the diagram bucket**, is `graph` by
  content, and is **not** a chart-family member — Mermaid brings its own frame.

So: **content is what separates a chart from a diagram.** Series versus graph.
That is the real distinction, and it is the one authors should learn. The bucket
is a folder. Chart-family membership is a shared skeleton. `render` is
construction material.

### 5.6 `render` — what the picture is drawn with

Every layout in the visualization family (bucket `chart` or `diagram`)
declares `render: svg | hybrid | html` plus a `renderNote` justifying it. The
field exists because three things a deck author cares about depend on it and on
nothing else in the manifest:

- **Motion.** Chart-motion (Anima) reads the first `<svg>` in a section, so an
  `html` layout gets no scene at all and the HTML half of a `hybrid` one
  stays still while its SVG half moves. The field is **necessary, not
  sufficient**: `svg` says the picture is SVG, not that every part of it
  animates — a kernel still has to emit the motion roles (`journey` is SVG in
  places and animates nothing), and HTML inside a `<foreignObject>` is inside
  the SVG but is not a `<text>` node, so a mermaid node label stays put while
  its node moves. Each `renderNote` carries that detail for its layout.
- **Mark detail.** The tap-a-mark popover addresses `[data-mark]` elements; which
  parts can carry one follows from what they are made of.
- **Export.** An SVG export of the figure captures the SVG side and nothing else.

`renderNote` is the justification, written per layout — what each side is made
of and what forced it (a shared coordinate system, a measured box, arbitrary
rotation, text that must stay selectable). It is what the generated docs show
under **Drawn with**.

**Declared for intent, derived for truth.** `render` says what the layout is
*meant* to be; `tools/check-render-nature.js` renders each layout's own
gallery through the export path in a real browser, derives what it *actually*
is, and fails when the two disagree. The static half — every visualization
declares the pair, nothing else does — is `checkRenderNature` in
`tools/check-ownership.js`, so it runs inside `build:check`. See
`engineering/decisions/2026-07-27-render-nature-declaration.md`.

`render` is deliberately **not** a fifth design decision. The four decisions decide what
a slide *is* and how it is composed; `render` records how one family of them is
built. It changes nothing about how an author picks a layout — only what they
can expect it to do once picked.

---

## 6. The layout model

**Each layout has a short, memorable name.**

This is the load-bearing decision in the design system, and it's
borrowed directly from mature web-component libraries (shadcn, Chakra,
Mantine, Lit, Storybook, Slidev, Notion blocks). Across all of them
the pattern is universal:

- **Invocation stays short** — one memorable name + optional variant
  props. Nobody writes `<communication-container.grid-form.card-variant>`;
  they write `<CardGrid>` or `<my-card>` or `layout: cover`.
- **Discovery happens outside the code** — Storybook, IDE autocomplete,
  slash commands, visual pickers, manifests. Not in the invocation.
- **Taxonomy organizes the docs, not the names** — the side-nav groups
  by category, but the layout is still `<Tooltip>`, not
  `<feedback.overlay.tooltip>`.

Lattice follows the same pattern. The four-decision model organizes
**how we think about the catalog**. It does *not* organize the
authoring grammar. Authors write:

```markdown
<!-- @meta{cards-grid, class=compact dark} -->
```

The record's first word names the **layout** (the layout; `layout=cards-grid` is the long form). The `class=` words are
**modifiers** (the variants). A deck in the old `<!-- _class: cards-grid compact dark -->`
form, where the first word was the layout, migrates with `lattice migrate meta`.

### What's new

Each layout now has a **manifest** — a JSON file describing it for
the catalog, the scaffolder, the IDE snippets, and the docs:

```text
lib/layouts/cards-grid.json
```

```json
{
  "name": "cards-grid",
  "purpose": "inventory",
  "frame": "grid",
  "content": "structure",
  "description": "2–4 parallel items, similar weight, scannable in a grid.",
  "whenToUse": [{ "body": "Use when the audience needs to compare or scan a small set of options at a glance. Avoid for more than 4 items — split into multiple slides." }],
  "variants": ["compact", "dark", "mirror", "accent", "numbered", "four", "three"],
  "slots": {
    "title":  { "selector": "h2",         "required": true,  "description": "Slide heading." },
    "cards":  { "selector": "ul > li",    "required": true,  "description": "Each list item becomes one card. A top-level bullet is the card title (renders bold); an indented bullet underneath carries the body text." },
    "insight":{ "selector": "blockquote", "required": false, "description": "Optional key-insight panel above the cards." }
  },
  "skeleton": "<!-- @meta{cards-grid} -->\n\n## Slide heading.\n\n- First card title\n  - Body text for the first card, one sentence.\n- Second card title\n  - Body text for the second card, one sentence.\n- Third card title\n  - Body text for the third card, one sentence.\n- Fourth card title\n  - Body text for the fourth card, one sentence.\n",
  "example": "examples/snippets/cards-grid.md",
  "anatomyBlock": "T7-card-grid-2x2"
}
```

The manifest is the **single source of truth** for everything *outside*
the rendering pipeline:

- the **scaffolder** (`npm run new:slide <name>`) emits the `skeleton`
- **VS Code snippets** are generated from the skeleton + name
- the **per-layout docs** (`lib/layouts/<name>/<name>.docs.md`) are generated from the enriched manifest fields
- the **autocomplete data** for editor plugins reads `variants`
- the **gallery decision-tree** uses `purpose` → `frame` → `name`
- the **Studio's Reshape control** reads `variantAxes` to decide whether
  picking a look *replaces* its axis-mates or *stacks* alongside them

The rendering pipeline (CSS rules, JS post-processors, Mermaid
integration) is unchanged. The manifest is metadata, not behavior.

**`variantAxes` is an authoring contract, not just docs furniture.** It
groups a layout's variants into orthogonal axes, and `exclusive: true`
says the members are alternatives — `map` is `world` **or** `us`, never
both. Reshape honors that: an exclusive axis swaps, a non-exclusive one
toggles, and a variant in no axis toggles (the safe fallback — the Studio
won't delete a token it can't prove is redundant). So an axis whose CSS
really does make its members alternatives **must** declare `exclusive`,
or Reshape will happily write a combination that can't render. Declaring
it wrong is a defect, not a formatting preference.

### 6.5 Universal variants — four tiers

Variants don't all belong to one layout. Some apply to every layout
("dark", "with-period"); some apply to most ("compact",
"accent"); some apply to a family of layouts ("checks-*" for the
state-bearing layouts, "canvas" for charts); some are strictly per-layout
("watermark" for split-panel, "four" for cards-grid). The manifest model
recognizes four tiers:

**Tier 1 — Universal.** Apply to every layout. `effectiveVariants()` adds
the `UNIVERSAL_GROUPS` subset automatically; manifests must NOT list them. The
full set is declared in `lib/base/base.manifest.json`, which builds
`MODIFIER_GROUPS` (`lib/layouts/index.js`), and is listed group by group in
the generated [base modifier reference](../lib/base/base.modifiers.docs.md),
with the test that tells a layout, a variant, a modifier, a switch and a
register apart. The list is generated, so this page does not repeat it.

The State variants are the team-collaboration vocabulary — visible
markers for slides that are in-progress, confidential, or otherwise
need a meta-signal independent of the content. The Tone variants
reuse the state-token color system (pass/warn/fail/skip) at the
canvas level — a "this slide is the failure slide" treatment. The
**Insight** variants rename the callout eyebrow — the universal Key
Insight panel and the split-compare verdict tag share one
`--insight-label` seam, so a curated modifier swaps the word
(`insight-takeaway` → TAKEAWAY, `insight-verdict` → VERDICT) while every
default stays put; `insight-key`/`insight-recommendation` are the two
defaults as explicit modifiers, so either can move onto the other surface
(`engineering/decisions/2026-07-17-insight-label-vocabulary.md`). The
**Note** variants act on the author's own trailing sentence rather than the
running frame: `no-note` keeps a concluding paragraph as body copy instead of
promoting it to a footnote, and `note-warn` marks the slide's callout as an alarm
— the drawn warning triangle in the warn token, so a caveat needs no typed `⚠`
(HARD RULE #29). The **Table** switches sit over the universal table treatment:
`no-table-stripes` drops the zebra, `table-fill` spreads the rows into the leftover
stage height, and `state-cells` opts the cells into the universal state-marker
decoding (the six markers `[x]` `[-]` `[!]` `[?]` `[ ]` `[/]` → the color-blind-safe status disc) that
`obligation-matrix` and `matrix-grid` get by layout. The
**Claim** variants let content claim the stage by receding the chrome
(quiet → hero → bleed); they compose with the Chrome switches above and
are the author surface of the `claim:` register (`design/concepts.md`;
`engineering/decisions/2026-07-03-claim-content-claims-the-stage.md`).

**Chrome control is per-slide OR deck-wide.** The Chrome tokens above are
per-slide (`<!-- @meta{class=no-footer} -->`). Each chrome element also has a
deck-wide control in the front-matter, so an author can set the baseline once
and opt individual slides out:

| Element | Per-slide | Deck-wide (front matter) | Default |
|---|---|---|---|
| Running header | `no-header` · `with-header` | `header: "…"` (text present), or `class: no-header` | off |
| Running footer | `no-footer` · `with-footer` | `footer: "…"` (text present), or `class: no-footer` | off |
| Page number | `no-pagination` · `with-pagination` | `pagination: false`, or `class: no-pagination` | on (Layout) |
| Section rail | `no-progress` · `with-progress` | `class: no-progress` | on (Layout) |
| Deck logo | `no-logo` · `with-logo` | `logo:` (present), or `class: no-logo` | on when `logo:` is set |

Every one is a SWITCH (lib/core/switches.mjs): `no-X` turns the band off, `with-X`
brings it back on one slide. A deck-wide `class:` reaches every slide, including
one that names its own `class=` in its `@meta` record (the slide's classes ADD to the deck's, never
replace them), and the slide's `with-X` wins over the deck's `no-X`. `silent`
turns the header, footer, page number and rail off together for one slide; each
`with-X` beats it too, so a clean slide can keep its page number with
`<!-- @meta{content, class=silent with-pagination} -->`. The full list of switches,
chrome and beyond, is `lib/base/base.docs.md` § Switches; the Studio controls
that emit them are in the authoring guide (`docs/src/content/docs/guides/authoring.md`).

**Tier 2 — Semi-universal.** Apply to most layouts but
not all. Manifests opt OUT via `excludes`; default is accepted. (`excludes` now
accepts any universal group or token too — see *Which modifiers a layout is
offered* below.)

| Variant | Excluded by |
|---|---|
| `compact` | layouts with no internal density (bookends, single-canvas) |
| `accent` | dense ledger layouts where the focal is ambiguous |
| `claim-bleed` | prose-dense / table layouts where edge-to-edge crops content (`table`, `list-tabular`, `glossary`, `inventory`, the legal ledgers) |

**Tier 3 — Family (scoped).** Cross-cutting section modifiers that apply
to a SUBSET of layouts — neither universal nor a single layout's
variant. The token sets live in `FAMILY_MODIFIERS`
(`lib/layouts/index.js`); membership is declared two ways —
**per-layout** via the manifest's `families` field (co-located, so a new
state-bearing layout opts in next to where it's defined) and **per-bucket**
via the group's `buckets` (when the family is genuinely bucket-wide):

| Family | Modifiers | Scope (how) |
|---|---|---|
| State-markers | `checks-ringed`, `checks-knockout`, `checks-bold`, `checks-outline`, `checks-tonal`, `heat` | layouts declaring `families: ["state-markers"]` — `checklist`, `verdict-grid`, `obligation-matrix`, `roadmap` |
| Chart | `canvas` | the `chart` bucket |

`familyModifiersFor(manifest)` resolves the in-scope set, which the
docs-portal hands to the catalog so the Studio / playground
autocomplete offers them **only on the layouts they apply to** (right
after the layout's own variants). The linter accepts the flat union
(`FAMILY_MODIFIER_TOKENS`) everywhere, and the autocomplete-parity test
keeps the two from drifting.

**Tier 4 — Layout-specific.** The manifest's `variants` field. Things
like `mirror`, `numbered`, `four`, `chosen`, `donut`, etc. Specific to
one or a few layouts.

The validator rejects any manifest that lists a Tier 1 or Tier 2
variant in its `variants` array — those are added automatically, and
listing them risks drift if the universal set changes later.

**Which modifiers a layout is offered: surfaces, not lists.** Every modifier
a slide accepts without a manifest declaring it lives in ONE grouped registry,
`MODIFIER_GROUPS` in `lib/layouts/index.js`: the Tier 1 and Tier 2 sets above,
plus the register tokens (`heading-rule-*`, `eyebrow-*`, `headline-align-*`, `cards-*`,
`card-lift-on`/`card-lift-off`, `slide-corners-*`, the `spectrum-*` bar and card rail, `stamp-shape-*`/`tone-*`
shapes), the stage-frame controls (`align-*`, `fill-*`, `footer-inset`) and the
motion hooks. Each group names the **surface** it acts on, meaning the part of the
slide it changes:

| Surface | Modifiers acting on it | Which layouts have it |
|---|---|---|
| slide | `dark`, `light`, `silent`, `no-*`, state stamps, `tone-*`, brand bar, tints, frame, `scale-*` | every layout |
| heading | `heading-rule-*`, `headline-align-*`, `with-period` / `no-period` | a slot selects an h1–h6, or the sample writes one |
| eyebrow | `eyebrow-*` | the sample opens a block with a lone inline-code line |
| table | `no-table-stripes`, `table-fill`, `state-cells`, `with-row-label` | a slot selects a table, or the sample writes one |
| card-row | `cards-*` | the manifest declares a `cards` composition |
| card-surface | `card-lift-on`, `card-lift-off` | the stylesheet reads `--elevation-card` |
| card-rail | `card-spectrum-*` | named in the card-rail paint rule |
| chart-marks | `motion-*`, `chart-anima` | the render draws `data-mark` SVG or a scene |
| key-insight · below-note | `note-warn` · `no-note` | `authoring.blocks` |
| insight-label | `insight-*` | a Key Insight, or a layout that reads the label |

A modifier is offered only where its surface exists. "Universal" and "shared" are
results of that rule, not labels anyone assigns: a modifier on the `slide` surface
is offered everywhere, and one on `table` only where there is a table. No manifest
lists modifiers. `lib/layouts/surfaces.js` derives each layout's surfaces from
facts that already exist, and **the render proof corrects the derivation**.
`npm run check:modifier-effects` renders every layout's sample bare and with each
modifier, fingerprints the result, and records per layout which probed surfaces
actually change. It also re-probes each declared variant, so `card-lift-on` is offered
after `kpi ops` (whose stylesheet reads the lift there) and not after plain `kpi`.
The measurement, `lib/core/modifier-effects.generated.json`, is the source for the
surfaces it probes. A layout it has not measured yet falls back to the
derivation.

**`spectrum` — does this layout carry the spectrum bar?** A manifest field, absent or `true` by
default. `false` means the layout has no spectrum: the engine gives its slides `no-spectrum` and
`no-spectrum` and drops any spectrum class the author set, so no placement or deck register can draw a
bar on it or move its content. `accent` and `tone-edge` are per-slide choices and still draw their top stripe.
A style pin never overrides `no-spectrum`: a de-branded deck stays de-branded. A style name (`on`, `solid`, `duo`, `mono`) pins that style instead; the placement stays
the author's. The manifest never says how a bar is drawn (border or overlay): that follows the layout's
shape and lives in the engine (`lib/core/bleed-frames.js`). Generated into
`lib/core/spectrum-catalog.generated.js` (`npm run stage-catalog:build`); applied by
`lib/core/component-spectrum.js` in the CLI engine and the runtime. No layout opts out today.
`npm run check:edge-shift` fails if an opted-out layout draws a bar.

`excludes` stays as the escape hatch for a surface a layout has but
deliberately ignores a modifier on (`claim-bleed` on a dense table). It takes a
group name or a single token, and the validator rejects anything else.

**How the editor completes a slide's record.** Inside `<!-- @meta{…} -->`, a field
name completes after `{` or `, `, and a value after `field=`. Where no layout is set yet, the layouts come first (a
catalog layout as its bare word, a local layout as `layout=`), and `class=` completes by position, the way a shell completes a command
line: every word is only what THE SLIDE'S layout accepts. The menu lists, in order:

1. the dependents of a token just typed (`tint-corner` → `at-tl` …)
2. the layout's own variants
3. its family modifiers
4. the groups acting on something this slide already contains
5. the remaining groups in registry order, each as a labeled section
6. the finishes, last (a per-slide finish is rare)

The editor reads the slide below the line, up to where the next slide starts (a
`---`, or the next h1/h2 under the default heading split; fenced code is skipped).
A table, heading or eyebrow in its body turns that surface on, unless the proof
measured it inert on this layout. Inside
each section, modifiers are ranked by how often the example decks use them. A token
already on the line drops out, and so does every other member of an exclusive axis
once you pick one. With no `layout=`, `class=` completes as the default `content`
slide, so `class=dark` works. A bare space opens no menu: the
default look is the layout with nothing after it, so Enter there stays a newline.
The menu opens on the first letter, or on Ctrl-Space. The kernel is
`classTokenResult` in `docs/src/playground/slide-context.js` (the options plus the
`validFor` CodeMirror needs), and both editors call it. Record: `engineering/decisions/2026-09-24-positional-class-completion.md`.

---

## 7. Discovery

The decisive insight from rethinking the first pass: **a verbose
invocation does not aid discovery; tooling does.**

### For the CLI

```bash
npm run new:slide -- --list           # all layouts grouped by purpose
npm run new:slide -- cards-grid       # emit the skeleton to stdout
npm run new:slide -- cards-grid > my-slide.md
```

Implementation: `tools/new-slide.js`. Reads `lib/layouts/*.json`,
emits the `skeleton` field. With `--list`, groups by `purpose` and
prints `name — description` per row.

### For the editor

Generated `.vscode/lattice.code-snippets` (`tools/build-snippets.js`), one completion per layout,
scoped to Markdown. In a `.md` file, type `lattice-` and press Ctrl+Space (VS Code does not pop
suggestions up on its own in Markdown, so prose is never interrupted): every layout is listed with
its one-line description, and picking one inserts its skeleton exactly as the manifest writes it.
The skeleton's `{…}` are Lattice's pill syntax, not tab stops, and its `$` and `\` are escaped so
VS Code inserts them as written. The same file ships in the copy-and-go Marp kit and in every
Export-to-Marp bundle (`.vscode/lattice.code-snippets`). Generated from the manifests; never
hand-edited.

In the Marp kit and an Export-to-Marp bundle, which use Marp's own comment form, layout NAMES
complete as you type inside `<!-- _class: ` through a small VS Code extension,
`lattice-layouts.vsix`, which the Marp kit ships and the bundle's README links to. Its completion
provider answers only inside a class directive, so prose never opens a menu
(`kit/vscode/`, `engineering/decisions/2026-11-11-vscode-layout-completions.md`).

### For the browser (future)

A `docs/catalog.html` generated from manifests would deliver the
Storybook experience: every layout with a thumbnail, description,
variant list, and example. Not in scope for the initial foundation;
the gallery decks fill this role partially today.

### Search tags — the searcher's vocabulary

Purpose/Frame/Content is the **designer's** taxonomy: it answers
"what kind of thing is this." It is not the vocabulary an author types
when they don't yet know the layout's name. The `tags` field is that
missing layer — the **searcher's vocabulary**. Every manifest declares
3–5 tags drawn from a **controlled vocabulary** (`TAG_GROUPS` in
`lib/layouts/index.js`), spanning four dimensions:

| Dimension | What it captures | Examples |
|---|---|---|
| **idiom** | colloquial / visual name | `swimlane`, `two-by-two`, `stoplight`, `donut`, `pull-quote` |
| **occasion** | meeting, phase, domain | `board-deck`, `qbr`-style `kickoff`, `okr`, `compliance` |
| **material** | the input in hand | `percentage`, `milestones`, `quotation`, `citation`, `snippet` |
| **task** | what the author is doing | `prioritize`, `tradeoff`, `summary`, `walkthrough` |

Two rules keep tags valuable rather than noisy:

1. **Controlled.** A tag must be a member of the vocabulary. New search
   vocabulary is added to `TAG_GROUPS` deliberately — never coined
   per-manifest — so facets cluster across layouts. Enforced by
   `validate()`.
2. **Strictly complementary.** A tag must **not** repeat the
   layout's own `name` / `purpose` / `frame` / `content` / `bucket`.
   `gantt` is not tagged `gantt` or `timeline`; it carries `swimlane`,
   `planning`, `milestones`, `agile` — the words the axes can't.
   Enforced by `validate()`.

A third, **cross-layout** property — vocabulary alone can't express
it — is enforced by `tools/check-ownership.js` (`checkTagClustering`):
every tag must be used by **≥2 layouts** (so the facet clusters), and
no vocabulary term may be **dead** (used by zero). Genuinely-unique
idioms (`spider` for radar, `formula` for math) are knowingly
allow-listed in `SINGLETON_TAGS`. Tags surface in the generated
`<name>.docs.md`, the aggregated `dist/docs/layouts.md`, and as
chips + a live filter facet on the docs-site component pages.

### Search terms — the words a person actually types

Tags are a **controlled** vocabulary, which is exactly why they cannot
carry everyday words: "grades", "movie", "data" or "photos" would never
cluster as facets. `searchTerms` is the other half (2026-11-23,
`engineering/decisions/2026-11-23-search-by-meaning.md`): **3–12 plain
English words or short phrases** an author would type into the Studio's
slide gallery to find this layout, without knowing its name.

- **Free, per manifest.** Not drawn from `TAG_GROUPS`, and they may
  repeat across layouts ("data" is on every chart that shows data).
- **Required for the shipped catalog, optional in the schema.** A unit
  test fails if any in-tree manifest lacks them, so a new layout cannot
  ship unfindable. The schema leaves them optional so a layout an
  author makes in the Studio is not rejected for lacking them.
- **Plain words only:** lowercase letters, digits, spaces and hyphens
  (write `qa`, not `q&a`).
- **Stemmed, so list a word once.** "grade" also finds "grades".
- **Meaning pass only.** The Workspace "literal only" search turns the
  meaning pass off, and `searchTerms` with it.
- **Measured.** `tools/intent-bakeoff` scores them on an everyday-words
  query set and a held-out set, and `docs/src/lib/search-everyday.test.ts`
  holds the floor: everyday one-word queries went from 44% to 89% top-1
  (tuning set) and from 22% to 66% (held-out).

General English that belongs to no single layout (pic, vid, vs) lives
in the ranker's small `SYNONYMS` table instead (`intent-search.ts`).

### For agents

AI agents authoring decks get a discovery surface and a validation loop:

- **`dist/docs/layouts.pick.md`** — the PICK surface: one line per layout
  (bucket, axes, tags, **`capacity`** + escalation target, neighbors, purpose), the
  whole catalog in ~3k tokens. Skim or `grep` it to choose, then read the picked
  layout's `.docs.md` to author inside it.
- **`dist/docs/layouts.json`** — the full machine-readable record behind it: every
  layout's axes, tags, slots, skeleton, **`capacity`**, and when/anti/related prose,
  plus the controlled vocabularies. This is what TOOLS load; at 95k tokens it is not a
  document to read for a pick. Both are generated alongside `layouts.md/.html` by
  `tools/build-docs-portal.js`.
- **`layouts.json` is versioned.** Its top-level `schemaVersion` is an integer
  (today `1`). A new field keeps the version, so a reader ignores fields it does not
  know. Removing or renaming a field, or changing what one means, bumps it, so a
  reader checks `schemaVersion` before it trusts a field. The bump is
  `LAYOUTS_JSON_SCHEMA_VERSION` in `tools/build-docs-portal.js`.
  `test/unit/cli/layouts-json-schema-version.test.js` fails when a field in
  `test/fixtures/layouts-json-fields.json` disappears without one.
- **Capacity — pick by content shape.** A layout overflows when it holds more
  elements than it's built for — the most common authoring slip. A layout's
  optional `capacity` block (`{ axis, sweet, soft, hard, escalateTo }`) declares
  how many elements (along the `item`/`row`/`col`/`cell`/`line` axis it's built
  on) it holds: `sweet` is ideal, past `soft` it crowds, past `hard` it
  overflows. **Count the content first, then filter by capacity**; over `hard`,
  take an `escalateTo` target or split across slides. `lint:deck` flags it
  (`capacity-crowd` suggests, `capacity-overflow` warns) as a backstop. See
  `engineering/decisions/2026-06-17-content-capacity-contract.md`.
- **Code panes budget WIDTH too.** Counting elements says nothing about a fenced
  line that runs off the right edge: the code panes in `code` and `compare-code`
  are `overflow: hidden` over `white-space: pre`, so a long line is cut mid-token
  with no ellipsis and no height cost for the overflow probe to notice.
  `lint:deck` measures it (`code-line-clipped`) against per-box character budgets
  derived from the rendered pane geometry.
- **Density — budget the words, not just the elements.** The right layout with
  the right element count still fails if each element is a paragraph. A
  layout's optional `density` block (`{ axis, soft, hard }`) declares how many
  WORDS each element gets: `soft` is the brevity target, past `hard` it overflows.
  Universal chrome carries its own budgets regardless of layout — eyebrow ≤ 5
  words, title ≤ 10, subtitle ≤ 12, key-insight ≤ 18, pill ≤ 2. The deterministic
  reviewer flags overruns as suggestions (`density-crowd` / `density-overflow`,
  `verbose-eyebrow` / `verbose-subtitle` / `verbose-key-insight`); writing tight
  up front is the fix. See
  `engineering/decisions/2026-06-30-prose-density-budget.md`.
- **`npm run lint:deck -- <file>`** (`tools/lint-deck.js` →
  `lib/authoring/lint.js`) — runs the markdown footgun checks against a
  *draft* deck and emits structured, fix-oriented diagnostics with no
  Chromium render. The fast edit→check loop. The checks: card-style
  inline-title (`- **Title.** body` *or* `1. **Title.** body` on
  card-style layouts), ledger inline-title (`- **Name.** value` on a
  ledger/numbered layout that wants `1. Name` / `   - value`), ordered-list
  bold (a `**span**` inside a `principles` statement), split/number slot
  bodyless items, and class typos. The per-manifest equivalents of the same
  rules run in `validate()`; the repo-wide commit gate is
  `test/unit/components/deck-authoring.test.js`. All checks live in the pure,
  browser-safe `lib/authoring/lint-core.js` — the single source shared by the
  CLI, `validate()`, and the Studio's Coach and Chat panels.
- **`AGENTS.md`** (repo root) — the vendor-neutral entrypoint pointing any
  agent at `design/skill.md`, the catalog, and the linter.

---

## 8. For each audience

### 8.1 Authors — pick the layout, write the skeleton

A new author:

```bash
npm run new:slide -- --list           # browse the catalog
npm run new:slide -- compare-prose    # generate the skeleton
```

…copies the skeleton into their deck, fills in the slots, runs
`npm run build:galleries`, ships. The decision tree (which layout
to use) lives in `design/skill.md` and the visual gallery; it is not
encoded in the directive name.

Authors write `<!-- @meta{cards-grid} -->`. The engine no longer
reads the old `<!-- _class: cards-grid -->` comment: it is a lint error, and
`lattice migrate meta` rewrites a whole deck.

### 8.2 Theme designers — Theme ownership

Unchanged. Edit `palettes/<name>/<name>.css`. Stay palette-blind: roles, not
colors. See `design.md` §1.3 and `design/theming.md`.

### 8.3 Layout designers — adding a new layout

1. Pick `purpose.frame` coordinates. Confirm they're sanctioned in
   §4's matrix; if not, design first.
2. Write `lib/layouts/<bucket>/<name>/<name>.manifest.json` with the manifest fields.
3. Implement the CSS in `lattice.css`.
4. If `content` is `structure`, add a post-processor in
   `lib/<name>.js` and wire into all three render paths.
5. Add a 6–10-slide demo deck in `examples/<name>.md` per
   `workflow.md`.
6. Regenerate VS Code snippets: `npm run snippets:build`.

The manifest is the contract; everything else flows from it.

### 8.4 Engine maintainers — the four content contracts

The engine has exactly four plugin points, one per content kind.

**Adding a new chart kind (content = series).** A folder drop. Create
`lib/layouts/chart/<name>/` with a `<name>.transform.js` exporting
`transformSection(html, ctx)` — parse the list, return SVG sized to the
chart-frame — and a manifest carrying a `kernel` block (`figureClass`, the class
on the figure root the kernel emits). `npm run build` freezes it into the dispatch
registry; `chart-family.dispatch.js` is not edited. Add CSS, docs, demo deck — and the
hand-maintained rosters in `design/skills/chart-kind.md` step 9, which the
manifest does not yet drive.

**Adding a new graph language (content = graph).** Detect the fence
in the shared kernel and the two render surfaces — `lattice.js`
and `lattice-runtime.js` (the owned engine, `lib/engine/`, composes the
same plugins; `marp.config.js` is retired). Resolve palette tokens. Inject
into the language's theming API. Invoke the external CLI. Inline the SVG.
Add DIAGRAM OVERRIDES if needed.

**Adding a new structure layout (content = structure).** Define the
canonical list shape. Write the post-processor. Wire into all three
render paths. Write the CSS. Manifest + demo deck.

**Adding a new prose layout (content = prose).** Just CSS. Manifest
+ demo deck.

---

## 9. Layout folder layout on disk

Each layout is self-contained in a folder under its **bucket**:

```text
lib/layouts/inventory/cards-grid/
  cards-grid.manifest.json   ← schema-validated; declares bucket
  cards-grid.styles.css      ← extracted from lattice.css
  cards-grid.transform.js    ← post-processor (only for structure/series)
  cards-grid.docs.md         ← generated from manifest prose fields
  cards-grid.gallery.md      ← generated; the variant catalog source
  cards-grid.gallery.light.pdf  ← rendered light-theme gallery
  cards-grid.gallery.dark.pdf   ← rendered dark-theme gallery
```

### Buckets — the disk grouping

Layouts live under one of fourteen buckets. Seven match the audience-
purpose families from §3; six are content- or domain-defined
exceptions introduced for maintenance colocation; and `arrangement` holds the
host layouts, whose `purpose` is `arrangement` too:

| Bucket       | Count | Origin |
|--------------|-------|--------|
| `anchor`     | 3     | purpose = anchor |
| `statement`  | 5     | purpose = statement |
| `inventory`  | 11    | purpose = inventory (statute-stack moved to legal) |
| `comparison` | 8     | purpose = comparison (obligation-matrix → legal, compare-code → code) |
| `progression`| 3     | purpose = progression (authority-chain, regulatory-update → legal; journey, roadmap → chart) |
| `evidence`   | 2     | purpose = evidence (citation-card → legal, math → math, code → code) |
| `imagery`    | 3     | purpose = imagery |
| `chart`      | 14    | content = data visualizations (purpose stays comparison/evidence/progression); journey, word-cloud + roadmap folded into the chart family |
| `diagram`    | 1     | content = topological visuals (purpose stays evidence) |
| `math`       | 1     | content = typeset equations (purpose stays evidence) |
| `code`       | 2     | content = syntax-highlighted source (purpose stays evidence for code, comparison for compare-code) |
| `legal`      | 6     | domain = legal (purpose spans 5 families) |
| `connect`    | 2     | content = scannable handoff details, `contact` and `wifi` (purpose stays statement) |
| `arrangement` | 2    | purpose = arrangement: the host layouts `columns` and `rows` (§3) |

For 38 of the 73 layouts `bucket === purpose`. The 35 divergent
layouts declare their `bucket` explicitly in the manifest; their
`purpose` field is unchanged in every case. Three reasons for
divergence:

- **Content** — `chart`, `diagram`, `math`, and `code` each colocate
  layouts built around a specific KIND of rendered content. Each
  describes the category, not the library that happens to render it
  today (today's implementation may not be tomorrow's):
  chart = data visualizations (today: internal SVG kernel);
  diagram = topological visuals (today: Mermaid);
  math = typeset equations (today: KaTeX);
  code = syntax-highlighted source (today: highlight.js).
  Each has its own !important overrides for the current renderer's
  inline styles, so colocating the layout with its content-
  specific surface aids maintenance when the renderer changes.
- **Domain** — `legal` colocates layouts sharing authoring
  vocabulary, citation conventions, and audience use case
  (statute-stack from inventory; regulatory-update + authority-chain
  from progression; citation-card from evidence; obligation-matrix
  from comparison).

The audience-facing taxonomy in §3 is what authors use to pick a
layout; the disk bucket is what maintainers use to navigate the
shared-context code.

**A bucket is a folder — that is the whole of it.** `chart` and `diagram` are
bucket names AND content-adjacent words, and that coincidence misleads: a
layout's bucket does not tell you what the author writes (`content`), what
skeleton it gets (chart-family membership), or what it is drawn with (`render`).
`state-chart` is a graph in the chart folder; `roadmap` is a structure in the
chart folder that draws no SVG. §5.5 separates the four readings.

The bucket layout is reflected in three places only:
- the manifest's optional `bucket` field
- the filesystem path
- `groupByBucket()` in `lib/layouts/index.js`

Everything else — including the `<!-- @meta{layout=name} -->` invocation —
is unchanged. Authors never type a bucket name.

### Per-bucket survey galleries

Each bucket has its own generated survey PDF:

```text
lib/layouts/inventory/
  inventory.gallery.md          ← generated from manifest.sample[…]
  inventory.gallery.light.pdf
  inventory.gallery.dark.pdf
```

The survey is one slide per bucket member (drawn from
`manifest.sample`) plus an opening title slide. Generated by
`npm run build:bucket-galleries`; never hand-edited.

A consequence worth knowing: each `manifest.sample` is the source for
**two** generated decks — the layout's own `<name>.gallery.md` and its
bucket's survey — but only the per-layout one is rebuilt by
`npm run build`. Editing a `sample` therefore staled the survey until CI;
rebuild it with `build:bucket-galleries` (see development.md →
Cross-cutting rules, and gotchas.md).

**`galleryAuthored` is not "this layout is special" — it is a
maintenance-mode flag.** A gallery is either *generator-owned* (the
committed `.md` must byte-match the generator, enforced by the
`:check` gate) or *author-owned* (`galleryAuthored: true` — the generator
and the exact-match gate both skip it; only a light/dark page-count
parity check runs). Any `.md` could be hand-edited; the flag just
declares who maintains it. The two author-owned cases today are
content-heavy decks that are far nicer to maintain as a `.md` than as
manifest JSON: `diagram` (~31 slides, one per Mermaid diagram type —
variation lives in content, not in modifier classes) and the `legal`
bucket survey.

### Shared infrastructure

Lives in flat subdirectories of `lib/`:

```text
lib/
  base/         ← tokens, elements, modifiers, variants, treatments
  chart-family/ ← shared dispatch for series content
  engine/       ← match-section, resolve-palette, slot-label-lift, …
  helpers/      ← cross-cutting utilities
  shared/       ← shared.styles.css
  transformers/ ← registry.js + per-adapter shims
  components/   ← bucketed per-layout folders
  _theme.css    ← top-level theme entry
```

The split is: per-layout things go in the layout folder;
catalog-shaped collections (layouts, integrations) nest per item;
flat infrastructure (base, engine, helpers, shared, transformers)
stays flat.

---

## 10. CSS architecture — bundling + `@layer`

Per-layout CSS files (`lib/layouts/<name>/styles.css`) are
concatenated into `lattice.css` at build time. The bundled file is
committed (like `.vscode/lattice.code-snippets`) so the renderer
loads exactly one file with zero fetch dependency.

Cascade order is enforced via **CSS `@layer`** — independent of source
or bundle order:

```css
@layer base, root, scaffold, components, semi-universal, universal, diagram-overrides;
```

Each per-layout CSS file wraps its rules in the `components`
layer:

```css
/* lib/layouts/cards-grid/styles.css */
@layer components {
  section.cards-grid h2 { … }
  section.cards-grid > ul { … }
}
```

Universal variants (`dark`, `with-period`, `tone-warn`, etc.) live in
`lib/_universal.css` wrapped in `@layer universal`, which always wins
over any layout-level rule regardless of bundle order or
specificity. Adding a new universal variant is guaranteed safe — no
ordering bugs possible.

### The bundler

`tools/build-css.js` concatenates the following in declared order:

1. `lib/_base.css` — resets, `*`, `html`, `body`
2. `lib/_root.css` — `:root` tokens, font-face declarations
3. `lib/_scaffold.css` — `section`, `header`, `footer`, pagination
4. `lib/layouts/*/styles.css` — every per-layout file (alphabetical)
5. `lib/_semi-universal.css` — `compact`, `accent` rules
6. `lib/_universal.css` — `dark`, `with-period`, `tint-*`, `mark-*`, State, Tone, Chrome
7. `lib/_diagram-overrides.css` — Mermaid theme overrides

Output: `lattice.css` (committed). Header comment lists source files.

### npm scripts

| Script | Purpose |
|---|---|
| `npm run css:build` | Regenerate `lattice.css` from sources |
| `npm run css:check` | Fail if `lattice.css` is stale relative to sources (CI gate) |

`css:check` does **not** run in the pre-push hook, which this section claimed
until #1783. It is on-demand: the narrow, ~0.5s answer to "is `dist/lattice.css`
what `bundle()` computes?" when you want just that one.

What runs in CI is the broader `build:check:all`, in its own **`unit-build-check` job, immediately
after the full build**, re-running all 39 generators' own `--check`. Where it
sits is the whole point, and it asks a different question from the `lint` job's
`build:check`:

- **`build:check` (lint job, before any build)** — "did you *commit* the
  regenerated artifact?" A staleness question about the checkout, so it must run
  before a build or it passes vacuously. It uses `--exclude-uncommitted` and so
  never looks at `dist/`.
- **`build:check:all` (`unit-build-check` job, after the build)** — "does each generator still
  verify clean against a freshly built tree?" It is the only CI gate that looks
  at the 25 built-not-committed artifacts.

**What the second one does not catch, deliberately.** It delegates to each
generator's `--check`, and those semantics differ on purpose. `build-decisions-index`
verifies that every note has one correctly-formatted row, *not* that the file
equals a regeneration — so two decision-doc PRs can share the merge queue without
ejecting each other (#1547). Measured consequences: reversing that index's sort,
or appending to an *authored* `*.gallery.md` (checked for existence only), both
leave the gate green. What it does catch, mutation-tested, is a generator whose
writer drifts from its own `--check`.

Asked on a developer's machine, either one only measures how recently they built:
`dist/` has been gitignored since #1742, so a rebase makes it stale by
definition. A unit test that asked it locally was removed in #1783 for exactly
that; `engineering/gotchas/ci.md` has the full account.

If a per-layout `styles.css` changes without a regeneration, CI fails there —
and the remedy is a full `npm run build`, not `css:build` alone, which leaves
`dist/marp-kit/` behind and simply moves the failure one artifact over.

### Migration

Layouts are extracted from the monolithic `lattice.css` in batches
of 5, with per-batch validation: rebuild the baseline deck
(`test/integration/baseline-decks/gallery.md`) plus the 58 per-layout
galleries, then diff page-by-page (via `pdftoppm` rendering
to PNG) against the pre-batch baseline. Any visual change fails the
batch.

Until extraction is complete, un-migrated components' CSS remains in
`lib/_unmigrated.css` (the renamed residual `lattice.css` content),
which sits in `@layer components` alongside the migrated files.

---

## 11. What this document is NOT

- **Not a tutorial.** That is `skill.md`.
- **Not a layout catalog.** That role moved to per-layout docs at
  `lib/layouts/<name>/<name>.docs.md`; this file's §3 keeps the
  purpose-family index that points there.
- **Not a palette spec.** That is `theming.md` + `design.md` §1.3–§1.6.
- **Not an architecture deep-dive.** That is `architecture.md`.
- **Not an authoring-grammar change.** Layout names stay short.
  The four-decision model is for organizing the catalog, the docs, and
  the engine — not for typing.

---

## 12. The layout model versus the alternatives

| Approach | Library that uses it | Pros | Cons |
|----------|----------------------|------|------|
| **Short layout names + variant props** (this proposal) | shadcn, Chakra, Mantine, Slidev, Notion blocks | Terse author syntax. Familiar pattern. Discovery via tooling. | Two namespaces (layouts + variants) to learn. |
| Dotted/categorical names (`inventory.grid.cards`) | none in practice — was tried in commit `0ec93da`, reverted | Self-documenting at the call site. | Verbose. Authors learn ~70 path combinations vs ~35 names. Implementation surfaces (e.g. `evidence.canvas.chart.progress` for what used to be `progress`). |
| Atomic utility classes | Tailwind | Maximal composability. | Wrong layer — Lattice is at the slide level, not the property level. |
| HTML/JSX components | Spectacle, MDX decks | Slot semantics are explicit. Type-checkable. | Loses the Markdown-first contract. |
| Visual layout picker | PowerPoint, Keynote | Best discovery. | Requires a GUI; can't ship in a CLI tool. |

The short-name + manifest approach is the lowest-friction model that
keeps Markdown as the source format. The manifest layer adds the
discovery story that markdown alone can't provide.

---

## 13. Status

**Shipped on this branch:**

- This document — the canonical four-decision model + layout contract.
- The 7-family taxonomy + 11 frames + 4 content kinds vocabulary.
- `lib/layouts/` — 58 manifests + loader + validator + universal-variant tiers. (Original 45 + 5 SPLIT-* + 6 legal-family + journey + post-Phase-5 renames, all promoted to first-class layouts.)
- `tools/new-slide.js` — the scaffolder.
- `.vscode/lattice.code-snippets` — generated from manifests.
- `design/design-system.gallery.md` — the slide-rendered demo of this doc.
- Test scope rename — `test/unit/layouts/` → `test/unit/components/`, with `tools/affected-tests.js` updated to route changes under `lib/layouts/<name>/` to `test:components`.
- `cards-side` CSS extraction — split out of `cards-grid/styles.css` into its own `lib/layouts/cards-side/styles.css`. Validated by same-sandbox before/after PDF byte-compare on all five decks using either layout (0–1 byte drift = pixel-identical).
- Per-layout transform location — every layout whose transform exists is now at `lib/layouts/<bucket>/<name>/<name>.transform.js`. The chart-family dispatcher itself lives at `lib/plugins/chart-family/chart-family.dispatch.js` (underscore-prefixed so the layout loader and bucket-wide CSS walker both skip it) — bucket-scoped shared infrastructure colocated with the bucket it serves.
- **`lib/_legacy.css` fully retired.** The 5,938-line monolith was split across 7 phases into 8 new source files (`_root.css`, `_base.css`, `_modifiers.css`, `_syntax-highlight.css`, `_chart-family.css`, `_backgrounds.css`, `_semi-universal.css`, `_diagram-overrides.css`) + 17 layout folders. Bundle position of every block preserved to maintain cascade outcomes. See `engineering/decisions/2026-05-16-post-foundation-followups.md` for the open follow-ups (specificity-bump hacks introduced during extraction, @layer activation as the principled retirement path).
- **`tools/pixel-check.js`** — same-sandbox before/after PDF byte-compare with pdftoppm + ImageMagick pixel-diff fallback for mmdc non-determinism. Built mid-branch; got us through the 30+ extraction commits without a single false-positive regression slipping through.

**Shipped on the bucketed-layout branch (2026-05-18):**

> *Historical snapshot — the counts below (9 buckets, 58 layouts, 89 gallery
> pages) are as of that branch. For the live catalog read
> `dist/docs/layouts.json` `.components` — its length is the count, and there
> is deliberately no `.count` field (#1594).*

- **Disk reorg into 9 buckets** (anchor, statement, inventory,
  comparison, progression, evidence, imagery + chart, diagram).
  58 layouts moved from flat `lib/layouts/<name>/` to
  bucket-nested `lib/layouts/<bucket>/<name>/`. Pixel-validated
  zero drift across all 89 pages of gallery.md against pre-move
  baseline in the same sandbox.
- **`bucket` field on the manifest schema**, with `BUCKETS`,
  `groupByBucket()`, `manifestBucket()` added to `lib/layouts/`.
  `loadAll()` learned the bucket-nested layout; backwards-compatible
  with the flat shape during migration.
- **Light/dark per-layout galleries.** Every `<name>.gallery.pdf`
  renamed to `<name>.gallery.light.pdf`, and a sibling
  `<name>.gallery.dark.pdf` generated for all 58 layouts via
  `tools/build-galleries.js` (idempotent `dark` injection into every
  `_class` directive of the gallery source).
- **Per-bucket survey galleries.** 9 generated `<bucket>.gallery.md`
  sources composed from each bucket's `manifest.sample` set, rendered
  to `<bucket>.gallery.{light,dark}.pdf` via
  `tools/build-bucket-galleries.js`.
- **Discovery tools bucket-aware.** `tools/build-css.js`,
  `tools/build-layout-docs.js`, `tools/preview.js`, and
  `tools/affected-tests.js` all tolerate both shapes during the
  migration; new collisions (the `diagram` component-name-equals-
  bucket-name case) handled explicitly.
- **Integration tests.** Each layout now asserts BOTH light page
  count (= manifest formula) AND dark page count (must match light);
  each bucket asserts source-md-matches-manifests AND PDF page count
  = members + 1.

**Still deferred (see `engineering/decisions/2026-05-18-component-reorg-and-modular-css.md`):**

- State / Tone / Chrome universal-variant CSS — the metadata shipped
  in §6.5 but the actual CSS rules for these tiers haven't landed.
- **Broad `@layer` activation — blocked, not deferred.** The Phase 3.5
  investigation attempted to activate `@layer components` across all
  layout CSS and discovered that a partial activation breaks the
  cascade: per the CSS spec, unlayered declarations beat layered ones
  regardless of specificity, so wrapping layouts but not shared
  files makes layouts silently lose to whatever generic shared
  rule exists. The full coordinated activation is blocked by the
  `!important` competition between `lib/integrations/markdown-it/scaffold.css`
  and `lib/base/base.variants.css`. Both must stay unlayered for the
  source-order cascade to keep working. See `engineering/cascade.md`
  for the full investigation and what would unblock it.
- **Modular CSS migration (Phase 4)** — moving layout-specific
  universal-variant rules out of `lib/base/base.modifiers.css` and
  into each layout's `<name>.styles.css`. Originally depended on
  `@layer` activation; now blocked indefinitely until the
  scaffold-vs-variants `!important` strategy is rewritten.

**Shipped from Phase 3.5 (May 2026 investigation):**

- 7 layout-level cascade-workaround `!important` declarations
  retired (in `anchor/title`, `comparison/verdict-grid`,
  `progression/list-criteria` ×2, `progression/list-steps`). Natural
  selector specificity already wins; the `!important` was defensive
  overkill. Pixel-diffed: 0 deltas across 35 affected pages.
- `engineering/cascade.md` captures the cascade architecture
  and the `@layer` constraints so future contributors don't redo
  the partial-activation attempt that broke.

**Ratified on this branch:**

- **Variant proliferation guardrail — doc rule, not a field.**
  When a variant changes the *shape* of the data (not just the
  visual treatment), it's a separate layout. Today
  `inventory.ledger.bullets` has four sibling variants
  (`def`, `metric`, `spec`, `register`) — all the same flat-list
  shape, only the row layout differs, so they stay as variants.
  Kept as a review rule, not encoded in the manifest, to avoid
  inventing a `dataShape` field before we know we need one. Revisit
  if review judgment starts drifting.
- **Multi-content layouts — `content: "mixed"` on panel
  frames.** The four-kind content plugin contract stays at four. A panel-
  frame layout that legitimately combines prose + structure may
  declare `content: "mixed"` in its manifest. The loader allows
  this only when `frame === 'panel'`, or on a layout that hosts panes
  (`columns`, `rows`). `mixed` is not a fifth plugin;
  it's a declaration that the layout composes two existing
  contracts. The two hosts, `columns` and `rows`, are the only
  layouts that declare it; the panel frame's hatch stays dormant.
  See §5.

**Deferred (open questions):**

- Third-party library boundary tightening. The four-kind content
  contracts are abstract; the first real integration (D2? Vega-Lite?)
  should be code-reviewed for boundary shape and the contract
  documented per what was learned.
- Visual catalog (`docs/catalog.html` or a desktop-app panel). Doable
  from manifests; not in scope for this branch.
