---
status: proposed
summary: >
  The Palette spec becomes a token-system spec (owner, 2026-11-27). Measured on main: palettes declare 198 tokens in
  30 families, mentioned 22,325 times in 1,015 files, with four numbering styles and a duplicated categorical
  family. Palettes are already hand-curated (indaco: 152 of 168 tokens), but the renderers compute about 440 colors of
  their own, mostly in the chart family, and Mermaid fills every setting we do not map. After the owner's "we curate
  and only derive out of desperation", the note proposes a curation-first contract: every visible color is curated,
  derivation only for see-through washes and marked fallbacks of optional tokens, and renderers compute no color.
  Naming principles, their SOLID mapping and before/after names stand; the 10-seed option is withdrawn (§7).
builds-on:
  - 2026-11-27-specs-1-0.md
  - 2026-06-11-universal-token-system.md
  - 2026-07-15-categorical-token-contract.md
  - 2026-08-09-theme-token-contract.md
  - 2026-08-09-color-theme-ownership.md
---

# The token system at 1.0: what a palette must give, and how tokens are named (2026-11-27)

**Status:** proposed; the scope question is on the ❓ card (§6). Nothing is renamed until the owner answers.

**The owner's words (2026-11-27, command center, typed on iOS):** "theme should be a spec as a token system. we
need to audit our tokens and their nomenclature for sure because we have been adding to it as we go for what we
needed but a spec can't operate like that. we need to apply a systems thinking and make sure our tokens are named
appropriately and easy understand and easy to use. whatever we put in there has to be load bearing and it will be
hard to change. they must great and built on solid principles too."

## 1. The answer

Freeze the smallest set of tokens a palette must give and derive the rest. The engine already works this way for
generated themes: `deriveTheme` (`lib/palette/derive.js`) takes **10 starting colors** (`ESSENTIAL_KEYS`: canvas,
alternate canvas, heading ink, body ink, muted ink, accent, soft accent, pass, warn, fail) and returns **132**
tokens, the same count THEME 1.0 names. So THEME 1.0's core is those 10 seeds, under names that pass the principles
in §3. Every derived token is listed with its recipe and marked experimental: a palette MAY override one, but 1.0 does
not promise its name. The full audit and rename of the derived tokens lands in a later version, with a crosswalk
(`lib/tokens/crosswalk.js` already migrates a palette mechanically) so an outside palette moves in one step.

## 2. What is there today (measured, `main` at `90a387d4`)

A throwaway script, not committed: it collects every custom property declared in `palettes/**/*.css`, then counts
the `var(--…)` reads of each in `lib/`, `docs/src/` and `palettes/`, and the mentions of each name anywhere in the
tree. The seed counts below are `grep -rlE -- '--<name>([^a-z0-9-]|$)'` over the same directories.

| Measure | Value |
|---|---|
| Tokens declared by at least one palette | **198** |
| Tokens THEME 1.0 names | 132 (68 declared tokens are not in the spec; 2 spec tokens no palette declares) |
| Palette directories | 33 (light palettes declare; most `-dark` palettes compose a light one) |
| Mentions of the 198 names in the tree | **22,325**, in **1,015** files (lib 219, docs/src 312, test 144, engineering 232, examples 32, tools 29, palettes 22, spec 15, design 10) |
| Engine-declared tokens (`lib/**/*.css`) | 1,082, built on the palette tokens; layouts read these |
| Palette tokens with exactly one reader file | 50 |
| Palette tokens with no `var()` reader | 17, but most are read by string building (`--cat-N-ink`, `--diagram-*`), so "unused" needs a second pass before anything is deleted |

**Largest families:** `--cat-N-*` 48, `--chart-*` 17, `--syntax-*` 14, `--diagram-*` 11, `--heatmap-*` 10,
`--scheme-dark-*` 10, status (`--pass` `--warn` `--fail` `--info` `--mute` and their tiers) 33.

**Mentions of the 10 seeds** (files): `--accent` 481, `--bg` 314, `--text-heading` 314, `--text-body` 200,
`--text-muted` 193, `--bg-alt` 191, `--accent-soft` 131, `--warn` 125, `--fail` 114, `--pass` 103.

### 2.1 Where the names break their own system

| Problem | Today |
|---|---|
| Four numbering styles | `--cat-3-fill` (hyphen, 1–12), `--chart-cat3` (no hyphen, 1–8), `--heatmap-step3` (word + number), `--seq-500` (a 100–900 scale) |
| One hue, two families | `--chart-cat3` and `--cat-3-fill` / `--cat-3-mark` / `--cat-3-ink` both name categorical color 3 |
| "On" in three places | `--on-accent` (prefix), `--cat-on-fill` (middle), `--c-on-container` (after a cryptic prefix) |
| Two words for one role | `--bg` and `--surface-inverse` are both surfaces; `--mute`, `--text-muted` and `--muted-mark` are one idea in two spellings |
| A name that says the wrong thing | `--diagram-critical` is filed as "Universal signal" in THEME 1.0 |
| A cryptic prefix | `--c-container`, `--c-subcontainer-edge` (`c-` is left over from the pre-2026-06 names) |
| A color mode in a name | the ten `--scheme-dark-*` tokens repeat the light names for the dark face |
| A tool's name in a token | `--marp-slide-pagination-font-size`, declared by a palette |

## 3. Naming principles

1. **Role, never look.** A name says what the token is for (`--text-heading`), never how it looks (`--blue`,
   `--light-gray`) or which mode it is in. HARD RULE #11 states this for the engine; the spec states it for everyone.
2. **One word per role, across every family.** `surface` is a surface, `text` is ink for reading, `mark` is ink for
   a graphic, `muted` is de-emphasis. No synonyms.
3. **One grammar:** `--{family}-{role}[-{variant}][-{state}]`, every part lowercase, words joined by hyphens.
   Numbers are always `-N`, counted from 1 (`--cat-3`, `--ramp-3`). Ink that sits on a surface is always
   `--on-{surface}` (`--on-accent`, `--on-cat-fill`, `--on-container`).
4. **Color mode is not in the name.** A palette gives each token a light and a dark value (CSS `light-dark()`), so
   `--scheme-dark-text-body` becomes the dark value of `--text-body`.
5. **A small required core; everything else optional, with a default.** A palette MUST give the core. A derived token
   has a recipe the engine applies when a palette does not override it.
6. **Every token is load-bearing.** A token enters the spec only if a layout reads it and no other token could
   serve. A token with one reader is a candidate to fold into that reader.
7. **Outside additions are prefixed.** A plugin's tokens start with its name (`--acme-gauge-fill`), so they can never
   collide with a core family (EXTENDING §4). CSS names cannot hold a `.`, so the prefix is joined by a hyphen and
   the core families are a reserved list.

### 3.1 SOLID, for tokens

| Principle | For tokens | Test |
|---|---|---|
| Single responsibility | one token, one role; no token is both an area color and an ink | no token is read both as `background` and as `color` |
| Open/closed | a new family or a plugin's tokens add names; they never change a core one | adding a chart kind adds no core token |
| Liskov | any palette that passes the gate drops in for any other, in both modes | the contrast gate passes for every palette and every layout |
| Interface segregation | a palette gives 10 seeds, not 132 tokens; a chart-only consumer reads only the categorical family | `deriveTheme` from the 10 seeds alone passes the gate |
| Dependency inversion | layouts read roles, never a palette's own values or a derived recipe's internals | HARD RULE #3's hex gate, plus no layout reads a `--scheme-dark-*` name |

### 3.2 Before and after

| Before | After | Principle |
|---|---|---|
| `--chart-cat3`, `--cat-3-fill`, `--cat-3-mark`, `--cat-3-ink` | `--cat-3` (the seed hue), and `--cat-3-fill`, `--cat-3-mark`, `--cat-3-text` derived from it | 2, 3, 5 |
| `--heatmap-step1` … `--heatmap-step5`, `--seq-500` | `--ramp-1` … `--ramp-5` | 3 |
| `--c-container`, `--c-on-container`, `--cat-on-fill` | `--surface-container`, `--on-container`, `--on-cat-fill` | 2, 3 |
| `--scheme-dark-text-body` | the dark value of `--text-body` | 4 |
| `--mute`, `--muted-mark` | `--muted`, `--muted-mark` | 2 |

These are examples of the principles, not a proposed rename list. The audit (§5, option B's later step) produces
the list, with a reader count and a migration row for each.

## 4. The seeds, against the principles

Nine of the ten seed names already pass: `--text-heading`, `--text-body`, `--text-muted`, `--accent`,
`--accent-soft`, `--pass`, `--warn`, `--fail`, and `--bg-alt` passes only alongside `--bg`. The one that fails
principle 2 is `--bg` itself: it and `--surface-inverse` are the same kind of thing under two words. Renaming
`--bg` and `--bg-alt` to `--surface` and `--surface-alt` touches 314 and 191 files and every palette. That is W1 on
the card, with "keep `--bg`" as the default, because "background" is the word every CSS author already knows and the
rename buys consistency only.

## 5. Options for the scope before 1.0

| Option | What ships at 1.0 | Measured cost | Risk |
|---|---|---|---|
| **A. Full audit and rename now** | all ~200 tokens renamed by the principles | 22,325 mentions in 1,015 files; every palette, every layout; exported HTML changes, so the dark and light export sign-off; the trio; about 4 days to release | the bar drops to make the date, or the date moves |
| **B. Freeze the 10 seeds now, the rest experimental** (recommended) | THEME 1.0 = the 10 seeds (principles §3, the derive recipes listed); derived tokens documented, overridable, name not promised | the spec rewrite and this audit; zero renames if W1 keeps `--bg` | the derived names stay inconsistent until the audit lands; an outside palette that overrides one may need the crosswalk later |
| **C. THEME stays a draft at 1.0** | nothing promised | none now | outside palettes have no contract at all |

B is honest about what is load-bearing today. A palette author who gives the 10 seeds gets a palette that passes the
gate, and that promise is already true in the code. The rest can be designed properly instead of renamed in a rush.

## 6. Verification B owes

- `deriveTheme` from the 10 seeds alone passes `lib/palette/gate.js` for every shipped palette's seeds, in both modes.
  The 2026-08-09 contract note measured a generated palette failing the hand-palette gate on 27 tokens; that number is
  re-measured first, and closing it is part of B.
- The second "unused" pass (§2) before the spec lists anything as unread.
- The THEME PR gets the adversarial trio (#25) and a checker-graded 🚦 card. With no rename, no export bytes change.

## 7. Revision: curation first (owner, 2026-11-27)

**The owner's words (event `6086f4d5`, typed on iOS):** "i hate the fact that mermaid and other tools use derived
colors. We curate and only derive our of desperation". This reverses §1's model. The 10 seeds in `deriveTheme` are
how the Studio's generator starts a palette, not what the spec promises. Option A in §5 is withdrawn; §7.4 replaces it.
Nothing is renamed or changed until the owner answers.

### 7.1 What is curated today, and what is computed

**Palettes are already curated.** In the five palettes measured, almost every token is a hand-picked value:

| Palette | Tokens | Hand hex | Hand light/dark pair | Points at another token | Mixes two colors |
|---|---|---|---|---|---|
| indaco | 168 | 36 | 116 | 6 | 3 |
| cuoio | 173 | 33 | 116 | 10 | 7 |
| ardesia | 164 | 34 | 114 | 6 | 3 |
| carta | 167 | 35 | 116 | 6 | 3 |
| onyx | 201 | 32 | 114 | 9 | 3 |

The chart solids are curated too: `tools/curate-chart-solids.js` runs the solver once, and the palette commits the
resulting hex values, so a reviewer sees each one.

**The renderers compute.** CSS formulas that make a new color from others (`color-mix` of two colors, or
`oklch(from …)`), counted by line across `lib/` and `palettes/`:

| Where | Mixes of two colors | See-through washes of one color |
|---|---|---|
| chart family (`lib/plugins/chart-family/`) | about 305 | about 114 |
| engine base CSS (`lib/base/`) | 64 | 152 |
| layouts | 20 | 24 |
| Mermaid's CSS | 13 | 0 |
| palettes | 4 | 46 |
| `oklch(from …)` / `rgb(from …)` | 24, in 4 files | — |

A see-through wash keeps the curated color and only lowers its opacity; a mix makes a color nobody picked.

**Mermaid computes what we do not hand it.** Lattice maps 166 Mermaid theme settings to tokens
(`lib/plugins/mermaid/shared/mermaid-theme-map.js`). Mermaid fills every other setting from its own formulas
(`lighten`, `darken`, `invert` of the background). Its bundled palette code holds about 212 settings with a computed
default (an estimate from the minified bundle, `chunk-VLFMOWSA.mjs`; a measured run of which settings a Lattice deck
leaves to Mermaid is the first step of §7.4). The map's own comments record two that shipped off-brand before they
were mapped: the ER row bands (`lighten(background)`) and the flowchart arrowhead (`invert(background)`, a light
peach on a dark deck).

### 7.2 Concrete examples, checked on rendered slides

Rendered in indaco, light and dark, with `dist/lattice.js` to HTML and Playwright (scratch only, `.scratch/tok/`).
Two of the four first-draft examples were wrong, and are corrected here.

1. **Default charts paint curated colors.** A bar, a pie and a flowchart in indaco all paint category 1 with
   `#005D8F`, the palette's curated `--chart-cat1` solid. The computed tier `--chart-cat-1-fill` (24% of that hue
   mixed into the page, `chart-family.styles.css:320`) reaches a slide only where an author opts into a slot fill
   (`data-slot`, `data-fill`) or a kind that paints the pale tier. The first draft said bars ignore the palette; that
   was wrong. What is true: category 1 has two curated colors in indaco, `--cat-1-fill` `#BCD5EC` and
   `--chart-cat1` `#005D8F`, plus computed tiers between them.
2. **Chart text ink is a formula** where the palette states no `--chart-catN-ink` (`:359`). Unchanged.
3. **Mindmap lines keep each branch's hue and take an engine-set lightness** (`mermaid.styles.css:1197–1222`):
   0.47 on a light slide, 0.8 on a dark one. They are not a gray (the first draft said so); the comment there
   records why: every line clears 3:1 on all 14 color palettes.
4. **A missing chart hue falls back to the engine's hex** (`--chart-cat-1-hue`). Unchanged.

**What the mindmap mock-up showed.** Swapping those lines to the palette's existing `--cat-N-mark` made both modes
worse. In light mode the lines no longer match their boxes, because indaco's curated pairs disagree in hue: category 2
is a yellow fill (`#EBE2B8`) with a red mark (`#863236`), category 3 a pink fill with an olive mark. In dark mode every
`--cat-N-mark` is near-white (`#E7D5D6`), so the lines wash out. So "curate, don't derive" needs a curated role made
for the job (a line color per category, in both modes), and the curated pairs need auditing: the 2026-07-15
categorical contract says fill and mark are tiers of ONE hue, and indaco's slots 2 and 3 break it.

### 7.3 Answers to the three questions

- **Which tokens must every palette curate by hand?** Every color a reader can see as its own color: surfaces, the ink
  tiers, the accent pair, the status colors and their tiers, the 12 categorical colors (fill, mark, text), the chart
  solids, the code-highlighting roles. That is today's required list (132 in THEME 1.0), which shipped palettes already
  curate. The audit renames them by §3's principles before they freeze.
- **Where may a color be derived, and how is it marked?** Two places only. (a) A see-through wash of one curated
  color, which changes opacity and nothing else. (b) A fallback for an OPTIONAL token a palette leaves out, listed in
  the token registry with `derived: <recipe>`; the palette gate warns on every fallback it uses, so "derive out of
  desperation" is visible, never silent. A required token never has a fallback.
- **How do Mermaid and the other renderers get curated colors?** A renderer reads tokens and computes no new color.
  For Mermaid, every setting a rendered diagram consumes is mapped to a curated token, and a test fails if Mermaid
  would fill one itself. For the chart family, bars, edges and text read the curated `--cat-N-*` and chart solids,
  and the ~305 mixes become reads or marked fallbacks. A plugin's own colors follow the same rule (EXTENDING §4).

### 7.4 The scope question, revised

The honest size: making every renderer read curated colors touches about 440 formulas, mostly in the chart family,
and changes rendered colors, so it owes the dark and light export sign-off. That does not fit before 1.0 at the bar.
What can freeze at 1.0 is the CONTRACT: the curated required list, the two derivation exceptions, and the rule that
renderers compute no color. The renderer work then lands as fixes against that contract, each a visible improvement
with before/after renders, and no outside palette breaks because the palette side is already curated. This goes to the
owner as a visual explainer through the command center, not as a card.

### 7.5 The command center's two-layer proposal, tested against the code

The proposal: palette tokens are brand roles, hand-picked; each plugin declares its own tokens whose defaults point at
a palette role (an alias, never a formula); a palette may override a plugin token; Mermaid receives every setting
explicitly.

- **Mermaid already works this way.** `mermaid-theme-map.js` maps 206 Mermaid settings onto 41 palette tokens, every one
  an alias. What remains is (a) the 13 CSS mixes in `mermaid.styles.css` (the mindmap lines among them) and (b) the
  settings Mermaid fills itself, to be measured.
- **The chart family is the real work.** It declares 274 tokens; 167 declaration lines are formulas or engine hex.
- **The manifest cannot carry it yet.** `contributes.tokens` (`plugin.schema.json:485`, LPM §3.4) lists the tokens a
  plugin's CSS READS; it has no place for a token the plugin DEFINES with a default. The proposal needs a new field
  (for example `defines: { "--mermaid-edge": "--rule" }`), a schema change, an LPM change and a generator. LPM is a
  draft, so this is allowed, but it is new work.
- **What an alias cannot do.** §7.2's mock-up is the counterexample: an alias to an existing role gave the wrong
  color, because no role was picked for that job. Under the proposal the palette would need a role for it, or the
  plugin token's default would be wrong until a palette overrides it. Either way the palette's curated set grows (a line
  tier per category is 12 more picks per mode), or the plugin keeps a formula for the gap.
- **Contrast is the cost nobody sees.** Today's formulas exist mostly to guarantee contrast (the mindmap's 3:1, the
  chart ink's 7:1). An alias guarantees nothing; the gate has to check every plugin token against its surface in
  every palette, so `lib/palette/gate.js` grows from palette tokens to plugin tokens.

### 7.6 Chart category colors, and what the model does to the token count (2026-11-27)

The owner (event `6057f90b`, typed on iOS): "i am aligned but what about the chart categorical colors?" The command
center reads "aligned" as agreement with the two-step model (a palette picks colors by job; a plugin points its parts at
a job, with no math), and not as a decision on timing or freezing.

**What a palette picks for categories today (indaco).** 12 categories, each a fill, a mark and a text ink, each as a
light and dark pair: 36 hand-picked pairs. Charts have their own 8 solids (`--chart-cat1` … `--chart-cat8`) and 8 inks
on them, also hand-picked (written once by `tools/curate-chart-solids.js`, then committed). Caveat: the contract says
fill and mark are two tiers of one hue, and indaco's categories 2 and 3 break it (§7.2).

**Where the chart family computes a category shade instead of reading one.**

| Shade | How it is computed | Where it shows |
|---|---|---|
| `--chart-cat-N-fill`, the pale tier | 24% of the solid mixed into the page (light), 40% into black (dark), `chart-family.styles.css:320` | slot fills, flowchart slots, quadrant and pie variants; not a default bar, pie or flowchart |
| `--chart-cat-N-ink` | the palette's `--chart-catN-ink`, else a mix of the solid with the heading ink (`:359`); word clouds always mix, 75% (`word-cloud.styles.css:213`) | labels on category color |
| `--chart-cat-N-hue` fallback | the engine's own hex when a palette leaves out `--chart-catN` | any palette without chart solids |
| heatmap cells | the palette picks 5 mix percentages and 5 inks; the color is a mix of two poles (`heatmap.styles.css:82`) | heatmap, journey |
| map base | 16% of `--muted-mark` into the page (`map/*.css:18`) | choropleth map |
| waterfall, risk matrix, matrix grid | 13 mixes between them | those kinds |

No hover, selected or muted state token exists in the chart family's CSS.

**Past the curated set.** Charts pick 8 series colors, but the Cartesian charts cap at six series on purpose
(`parseSeries`, `cartesian.js:881`, citing Wong 2011), and a grouped bar or slope chart DROPS series 7 and up from the
slide: no bar, no key entry, no lint finding; only the chart's text description names them (rendered and checked,
`followups.d/3554-p2-chart-series-past-six-vanish.md`). An earlier draft of this note said they repeat; they vanish.
Nothing anywhere goes past 12. There is one sequential ramp (the heatmap's) and no curated diverging scale.

**Recommendation.** Categories: the palette picks, per category, a fill and a mark of one hue in both modes, and the
chart solids become the category's "solid" job, so charts and the rest of the deck draw category 3 from the same
family. Ramps: a palette picks one 5-step sequential ramp and one diverging scale (two ends and a middle), each step a
real color plus its ink, written once by a solver and committed for review, the way chart solids already are; nothing
mixes at render time. Past 12 series: no invented colors. A chart repeats the cycle and adds the texture channel the
a11y palettes already ship (`--cat-N-texture`), and lint tells the author to group the tail into "Other". The silent drop past six is a defect to fix on its own.

**Token counts under the model** (measured where marked; "about" where the answer depends on the choices above).

| | Today | Under the model |
|---|---|---|
| Names a palette declares | 164–201 (measured, 5 palettes) | about the same: the jobs stay; a dark value moves into its light name's pair |
| …of which repeat another name's exact value | 21–34 (measured) | 0 is the goal: one name per job |
| Required list in the spec | 132 (THEME 1.0) | about 122 (the 10 `--scheme-dark-*` fold into pairs), plus 10 per ramp step pair and any new job such as a line color per category (+12) |
| Mermaid's own named colors | 0 (206 settings point at 41 palette tokens) | about 41, one per job it uses, each an alias |
| Chart family's own names | 274 (measured) | about the same count; the 167 formula or engine-hex definitions become aliases or palette reads |
| Sparks / icons | 22 / 14 (12 / 3 formulas) | same names, no formulas |
| Two-color formulas at definition | about 195 (167 chart, 13 Mermaid, 12 sparks, 3 icons) | 0, apart from see-through washes |

The model does not cut the total much. It cuts the formulas to zero, moves plugin colors out of the palette spec into
the plugins, and turns the duplicates into one name per job. What a palette author must pick stays about the same,
because the curated colors already exist.

### 7.7 Plugin colors live in the plugin (owner, 2026-11-27)

**The owner's words (event `1cb83b87`, typed on iOS):** "today our palettes vary tokens for things like mermaid and hljs.
my thought is these belong with the plugin. … i'm a perfectly comfortable with the mermaid plugin containing multiple
palette css file of its one that it loads for each them. … the plugin designer has to want to provide color tokens
semantics for their plug for each palette. the plugin owns it and we know nothing about that. we should have our own
base categorical colors and ramp colors any plugin can use. i imagine our charts would just directly use them."

This replaces §7.5's alias layer. Two owners: the THEME picks the core (brand roles, the base categorical colors, the
ramps); a PLUGIN that wants its own per-palette colors ships them, one file per palette, and the core does not know what
they mean.

**(a) Plugin-specific tokens in a palette today** (indaco; the other light palettes match within a few):

| Family | Count | Who reads it | Under the model |
|---|---|---|---|
| `--syntax-*` | 14 | the code plugin (highlighting), the docs site's code blocks | code plugin's own per-palette file |
| `--diagram-*` | 11 | Mermaid (through `mermaid-theme-map.js`), and two chart-family files (flowchart) | Mermaid's own file; the flowchart moves to core roles |
| `--c-*` (containment) | 6 | Mermaid only | Mermaid's own file |
| `--chart-cat1…8`, their inks, `--chart-neutral-mark` | 17 | chart family | fold into the core categorical set (a "solid" job per category) |
| `--heatmap-step*` | 10 | chart family | replaced by the core sequential ramp |
| `--code-*` | 2 | code layout, code plugin | core (a code block is a core surface) |

So 31 tokens per palette (14 + 11 + 6) leave the palette for two plugins, and 27 chart tokens become core categorical
and ramp jobs.

**(b) How a plugin finds the current palette's file.** Recommended: at BUILD time. The plugin declares
`contributes.themes: { "indaco": "palettes/indaco.css", …, "default": "palettes/default.css" }` in its manifest;
`tools/build-css.js` already writes one file per palette (`dist/themes/<name>-min.css`) and appends each plugin's file
for that palette to it. Every render path (preview, PDF, PPTX, the player, the Marp export) already loads the palette's
file, so the plugin's colors arrive with no runtime lookup and no second code path (HARD RULE #1). A `-dark` palette that
composes a light one gets the light one's plugin file, because the values are light/dark pairs. Needs: a manifest
field, `plugin.schema.json`, LPM §3.3, and the bundler step. A zip plugin's palette files are a stylesheet channel, so
they pass `sanitizeStyleText` (HARD RULE #22) before they join a palette file. The runtime alternative (the plugin's
browser half fetches its file by palette name) is rejected: the CLI export has no browser half to run it.

**(c) A palette the plugin has no file for** (an outside palette, or one added after the plugin):

| Option | What happens | Cost |
|---|---|---|
| A. The plugin's `default` file, built only from core roles (recommended) | the plugin looks on-brand in any palette that picks the core, just not hand-tuned | each plugin writes one default; a palette stays complete |
| B. The palette package ships the plugin's file (`palettes/acme/plugins/mermaid.css`) | a palette author tunes a plugin they care about | optional, on top of A |
| C. No file, no colors | the plugin falls back to its library's own colors (Mermaid's stock look) | off-brand; this is today's failure, made official |

A plus B: the default keeps every palette working, and a palette or a plugin author may tune.

**(d) Ramps the core adds, measured from what charts use today.** A sequential ramp: the heatmap uses 5 steps, and the
choropleth map the same pole-and-base mix (`--chart-ramp-hue` and `--heatmap-base`, both computed today). A diverging
scale: the bar chart's `diverging` form colors by sign. So: one 5-step sequential ramp and one 5-step diverging scale
(two ends, a middle, two between), each step a color plus its ink, in both modes: 20 picks per palette, written once by
a solver and reviewed, like the chart solids. `--seq-500` folds into the sequential ramp.

**(e) Token counts per palette, before and after** (indaco; "about" where the categorical-solid choice decides it):

| | Before | After |
|---|---|---|
| Palette file | 168 | about 144: minus 31 plugin tokens, minus 10 `--scheme-dark-*` folded into pairs, minus 10 heatmap and 17 chart tokens, plus 12 category solids with inks (24) and the two ramps (20) |
| Mermaid's file for indaco | 0 | about 17 (today's `--diagram-*` and `--c-*`) |
| Code plugin's file for indaco | 0 | 14 (today's `--syntax-*`) |
| Duplicate names in the palette | 23 | 0 is the goal |
| Formulas a render computes | about 195 | 0 apart from see-through washes |

The total stays near 170 per palette. The spec freezes the palette file's core only, about 144 names, and a plugin's
file versions with its plugin.

**(f) Who checks contrast.** Today `lib/palette/gate.js` checks palette tokens. Under the model, the core gate checks
the core roles in every palette. Each plugin declares its contrast pairs in its manifest (which of its colors sits on
which, and the floor: 4.5:1 for text, 3:1 for lines), and the build runs the same checker over every plugin file for
every palette, the default included. A plugin that declares no pairs is not checked, and the palette gallery says so. That
keeps "the core knows nothing about plugin semantics" true: the plugin states its pairs, the core only measures them.

## 8. The design (owner's direction, 2026-11-27)

**Status of the direction.** The owner chose it in the command center's question tool at about 05:57 UTC, not in a
typed message, so it is recorded as "owner's choice in the question tool, typed confirmation pending". Their answers:
"Yes, this direction" (the design below), and "default file+override+warn" for a palette a plugin has no file for.
Timing and freezing are still under discussion: this section freezes nothing and changes no code.

### 8.1 Two owners, no math

| Owner | Owns | Knows about the other |
|---|---|---|
| **The palette** | the core: brand roles, the category colors, two ramps. Hand-picked, light and dark | nothing about any plugin |
| **A plugin** | its own per-palette colors, if it wants them (Mermaid, code highlighting): one file per palette plus a default, folded into the palette's built file | only the core roles, which any plugin may read |

No rendered color is computed from others, except a see-through wash of one picked color (opacity only). Charts are
part of the core's audience: they read the core category colors and ramps directly, with no chart-only palette.

### 8.2 The core a palette picks

| Job | Tokens (light and dark each) | Today |
|---|---|---|
| Surfaces | page, alternate page, inverse surface, border | `--bg` `--bg-alt` `--surface-inverse` `--border` |
| Text | display, heading, body, secondary, label, muted | `--text-*` |
| Accent | accent, soft accent, ink on each | `--accent` `--accent-soft` `--on-accent` … |
| Status | pass, warn, fail, info, muted: each a strong color, a pale background and the ink on each | `--pass` … and their tiers |
| Categories 1–12 | each: **strong** (a mark, a bar, a box with white or dark ink), **pale** (a background behind text only), **ink on strong**, **ink on pale** | `--chart-catN` (strong, 8 of 12), `--cat-N-fill` (pale), `--cat-N-mark`, `--cat-N-ink`, `--chart-catN-ink` |
| Sequential ramp | 5 steps, each a color and its ink | computed today (`--heatmap-step*` are percentages) |
| Diverging ramp | 5 steps (two ends, a middle, two between), each a color and its ink | none today |
| Code | inline code ink, code block text | `--code-*` |

**Strong and pale are two jobs, held to two rules.** The experiment of §8.7 measured why: a strong category
color carries white text at 4.6:1 or better and stands 3.7:1 or better off the page, so it can be a bar, a line or a
box; a pale one stands only 1.3:1 off a light page, so it may sit only BEHIND text, never as a mark on the page. The
contrast check enforces both rules.

**Past six or twelve.** Charts keep their six-series cap and say so (lint), or fold the tail into "Other"
(`followups.d/3554-p2-chart-series-past-six-vanish.md`). Past 12 nothing invents a color: the cycle repeats and the
texture channel (`--cat-N-texture`, shipped by the a11y palettes) tells repeats apart.

### 8.3 Plugin colors

A plugin that wants per-palette colors declares them in its manifest: `contributes.themes` maps a palette name to a CSS
file and names a `default`. The build appends the file to that palette's built stylesheet (§7.7 b). A plugin's file may
read core roles and may define names under its own prefix (`--mermaid-…`, `--code-…`), and nothing else. Code
highlighting's 14 colors and Mermaid's 17 leave the palette files for those plugins' files.

**A palette the plugin has no file for:** the plugin's `default` file, written from core roles; a palette package MAY ship
its own file for a plugin (`palettes/<palette>/plugins/<plugin>.css`), which wins; and the build and the palette gallery
WARN, naming the plugin and the palette, whenever a plugin falls back to its default.

**Contrast:** each plugin declares its pairs in its manifest (which of its colors sits on which, and the floor). The
build measures every pair for every palette, the default file included. A plugin that declares none is unchecked, and
the gallery says so. The core gate checks the core in every palette.

**Safety:** a plugin's palette file is a stylesheet, so a zip plugin's file passes `sanitizeStyleText` before it joins
a palette's file (HARD RULE #22).

### 8.4 Naming, unchanged from §3

Role, never look; one word per role; `--{family}-{role}[-{variant}][-{state}]`; numbers `-N` from 1; `--on-{surface}`
for ink on a surface; no color mode in a name; outside names prefixed. The rename list comes from the audit and is
the THEME PR's, under the trio.

### 8.5 What this changes in the specs

- **THEME 1.0** describes the core of §8.2: the jobs, their names, and the two contrast rules. It cites a token
  registry (EXTENDING §3) for the list. It no longer lists `--syntax-*`, `--diagram-*`, `--c-*` or `--chart-*`.
- **LPM** gains `contributes.themes` and the contrast-pair declaration. LPM stays a draft at 1.0.
- **EXTENDING §4** already reserves prefixed names for plugins; a plugin's token prefix is its name.

### 8.6 Still open

Timing and freezing (whether THEME 1.0 freezes this core before Lattice 1.0, about December 1–2) are the owner's,
still under discussion. Nothing here is built. The work, when the owner says when: the audit and rename list; the
indaco category pairs that disagree in hue (§7.2); the two ramps for all 33 palettes, solver-written and reviewed; the
plugin files for Mermaid and code highlighting; the manifest field and its build step; the contrast-pair checker. A
rename changes exported class and token names, so it owes the dark and light export sign-off.

### 8.7 The swap experiment (scratch, 2026-11-27)

Rendered at the owner's request: Mermaid (flowchart, mind map, sequence) drawn with the chart colors, and charts (bar,
pie, line) drawn with Mermaid's diagram colors, in indaco and cuoio, light and dark, beside today's. Scratch palettes,
removed after; nothing committed but this paragraph. Contrast from the real values, with `contrastRatio`
(`lib/core/color.js`):

| | indaco light | indaco dark | cuoio light | cuoio dark |
|---|---|---|---|---|
| White on a chart (strong) color | 7.09 | 4.60 | 7.06 | 4.60 |
| Chart (strong) color against the page | 7.09 | 3.69 | 6.61 | 4.04 |
| Diagram (pale) color against the page | 1.30 | 2.41 | 1.29 | 2.64 |

Mermaid with the strong colors passes and matches the charts; charts with the pale colors fail the 3:1 a chart mark
needs, worst in light mode, where a line nearly disappears. In dark mode a palette's pale diagram fills are already close
to its strong chart colors.

## 9. Delivery plan for "do it all before 1.0" (planned, not started)

**Status.** The owner chose "Do it all before 1.0" in the command center's question tool (2026-11-27, about 06:10
UTC); a typed confirmation is pending, so nothing is built. Dates below are UTC. Known fixed points: the breaking-change
freeze Saturday 28 November 23:59 (the @meta step E session's date), rc.1 Sunday 29 November, Lattice 1.0 about
1–2 December.

### 9.1 What is breaking, and what is not

A palette author outside the repo is broken by exactly two things: a token renamed, and a token moved out of the palette
into a plugin file. Everything else (ramps added, formulas rewired, plugin defaults, the contrast checker) changes
rendered pixels or adds names, and breaks no outside palette. So the critical path for 1.0 is the renames and the moves;
the rewiring can land in a 1.0.x without breaking anyone, if it must.

### 9.2 The slices (each its own branch and PR from `main`, HARD RULE #17)

| # | Slice | Changes pixels? | Depends on | Review | Earliest done |
|---|---|---|---|---|---|
| T1 | **The rename list and the token registry**: every core and plugin token, its job, its new name, its old name, `since`; the indaco-style hue mismatches listed palette by palette. Data and a doc, no rename | no | nothing | self-review + owner reads the list | Fri 27, evening |
| T2 | **The plumbing**: `contributes.themes` in the manifest and `plugin.schema.json`, the build step that folds a plugin's per-palette file into the palette's built file, the default-file fallback and its warning, the contrast-pair declaration and checker, `sanitizeStyleText` on a zip plugin's file | no (byte-identical: no plugin uses it yet) | T1's names for the checker | maker-checker | Sat 28, midday |
| T3 | **Move plugin colors out of the palettes**: `--syntax-*` to the code plugin, `--diagram-*` and `--c-*` to Mermaid, one file per palette plus a default, same values | no (same values, new home; proven byte-identical) | T2 | maker-checker | Sat 28, evening |
| T4 | **Categories and ramps**: strong/pale/ink jobs for 12 categories in all 33 palettes (chart solids 9–12 added), the hue mismatches fixed, the two 5-step ramps solved once and committed for review | **yes** | T1 | maker-checker + owner sign-off (round 1) | Sun 29 |
| T5 | **Rewire the renderers**: the ~167 chart-family formulas, Mermaid's 13, sparks' 12, icons' 3 become reads of core or plugin tokens; the lint warning for series past six (step 1 of the follow-up) | **yes** | T3, T4, and #3510 (it rewrites chart-family CSS for `chart-finish:`) | **adversarial trio** + owner sign-off (round 1) | Mon 30 |
| T6 | **The rename sweep**: every palette, layout, plugin, test, doc and deck to the T1 names, with the crosswalk updated so `lint:deck --fix` migrates an outside palette | exported HTML class and token names change; pixels identical | T1, T3, and after #3510, #3517 and @meta E merge (each sweeps the same files) | **adversarial trio** + owner sign-off (round 2, export) | Tue 1 |
| T7 | **THEME 1.0** (the spec): the core of §8.2, the two contrast rules, the registry citation, conformance cases | no | T1, T6 | **adversarial trio** + checker-graded card | Tue 1 |

**Sign-off rounds.** Two, not five: round 1 (T4 and T5 together, the visual change, indaco and cuoio, light and dark,
on the gallery and the example decks) on Monday 30; round 2 (T6, the export names, with T7's examples) on Tuesday 1.

### 9.3 People and agents

- **Workers:** at most three slice sessions at once, started from `main` by this desk: T2 and T4 Friday night and
  Saturday; T3 and T5 Saturday and Sunday; T6 and T7 Monday. This desk coordinates and does T1 itself.
- **Agents:** 0 used so far of the 12. This plan needs: 5 worker sessions (T2–T6; T7 is this desk's); 3 trios (T5,
  T6, T7) = 9; maker-checker for T2, T3, T4 = 3; a card grader per merge ask, 6 = 6. **Total 23 for the token work.**
  The spec PRs already planned (EXTENDING, LFM, Diagnostics, LTT, LATTICE-FILE, each with its pre-approved trio and a
  grader) are 20 more. **New ceiling needed: about 43, against today's 12.**

### 9.4 What slips the release if a slice misses

| If this misses | Then |
|---|---|
| T5 (rewiring) | 1.0 ships with the old formulas; they break no outside palette, so T5 can land in 1.0.x. The owner decides whether 1.0 waits |
| T4 (ramps, categories) | the same: additive, can land in 1.0.x; THEME 1.0 then names the ramps as "reserved, arriving in 1.1" |
| T3 or T6 (moves, renames) | **1.0 cannot freeze THEME on the new names.** Either the release waits, or THEME stays a draft at 1.0 and the renames become a 2.0 change for palette authors |
| #3510, #3517 or @meta E slip | T6 and T5 wait for them (they sweep the same files), and the slip passes straight to the release date |
| The Saturday 23:59 breaking freeze holds for these | T3 and T6 are breaking for outside palettes and cannot both be ready by then: the realistic finish is Tuesday 1. This is the owner's call: allow the token renames past the freeze, or ship THEME as a draft |

The honest summary: the renames and moves are three to four days of work behind three other sweeps that have not
landed, against a breaking freeze tomorrow night. The plan fits 1.0 only if the token renames are allowed past that
freeze and nothing upstream slips.

### 9.5 Revision: the token work runs last (owner, 2026-11-27)

**The owner's words (event `9757c88e`, typed on iOS):** "but this has to be done last since other prs and doing things
right now. Would also say mermaid should maybe adopt our colors. first we need to see how all mermaid charts would
look". So T1–T7 start only after the work in flight lands: #2988, #3510, #3517, @meta step E, #3496, #3480, #3507,
#3491, the spec PRs and the release work (the command center's list). T1 (the name list, a document) is the one
piece that touches no file those PRs touch, and can be drafted while they land. The dates in §9.2 move right by however
long that takes; if it takes past Sunday 29, T5–T7 cannot finish before about 1–2 December, and §9.4's choices apply.

### 9.6 Every Mermaid diagram type in the core colors (scratch, 2026-11-27)

All 22 diagram types Lattice maps, rendered in indaco and cuoio, light and dark, today beside a scratch palette where
Mermaid's category fills are the core STRONG colors with white text on them (sent to the owner as four contact
sheets). Each label measured against the smallest filled shape behind it:

| | Types where a label falls below 4.5:1 |
|---|---|
| Today, all four | none |
| Core colors, indaco light | ER, pie, journey, sankey, packet, kanban, treemap (most at about 1:1) |
| Core colors, cuoio light | the same seven |
| Core colors, indaco dark | kanban (3.88) |
| Core colors, cuoio dark | journey (4.31), kanban (3.89) |

Flowchart, sequence, class, state, gantt, mind map, timeline, quadrant, git graph, C4, XY chart, block, architecture,
requirement and radar pass in all four (timeline, C4 and architecture by eye: the probe found no label to measure).

**Why the seven fail:** Mermaid uses one "text on a category fill" color for labels that do not sit on a fill (the pie
legend and the ER attribute rows sit on the page, so white text vanishes on white), and kanban and journey put the
heading ink on a fill. Adopting the core colors therefore needs, per Mermaid setting, the right ink for what that label
actually sits on: the map's job, checked by the contrast pairs the plugin declares (§8.3). It is work in Mermaid's
plugin file, not a reason against the core colors: the swap's failures are all ink choices, never a fill that cannot
carry text.

### 9.7 Re-cut to fit 12 agents (owner, 2026-11-27)

**The owner's answers** (the command center's question tool, about 06:16 UTC, not typed): on raising the ceiling to
about 43, "gtfoh. group and be efficient. stack wins. one commit per pr. no settling. no hank. no broken windows. no
tech debt"; on the freeze, "Treat color renames as renames": the freeze exempts renames, so the token renames and the
moves into plugin files may land after Saturday 23:59 and before 1.0. THEME 1.0 ships at launch. The work still
starts last (§9.5), and building waits for the owner's typed go.

**Two PRs, one commit per item, for all the spec and token work.**

| PR | Commits, in order | Review |
|---|---|---|
| **A, the specs** (#3554, this branch) | the design notes; EXTENDING 1.0; LFM 1.0 consolidated (after @meta E merges); Diagnostics 1.0 with the finding schema; LTT 1.0 with its added cases; LATTICE-FILE 1.0 | one adversarial trio over everything A ships, one card grader |
| **B, the token system** (one branch, one worker session for its whole life) | T1 registry and names; T2 plumbing; T3 move plugin colors; T4 categories and ramps; T5 rewire renderers; T6 rename sweep; T7 THEME 1.0 | one adversarial trio over the renames and the rewiring (T3, T5, T6) and THEME, one card grader |

**Agents, against 12.** PR A: trio 3 + grader 1. PR B: trio 3 + grader 1, plus 1 worker session. That is 9. The
remaining 3 are the raise loop's re-grades (CLAUDE.md: up to three rounds per card), spent only if a card comes back
below VERY HIGH. Nothing else spawns: maker work is this desk's and the one worker's, and a checker's job inside B is
done by B's trio, not by a separate maker-checker per commit.

**What the grouping costs, said plainly.** A single trio reviewing six commits must read more; each commit stays small
and self-contained so the reviewers can take them one at a time. One PR per line also means one merge: if one commit
in B is not ready, B waits, or that commit moves out to a later PR. The sign-off rounds stay two (T4 and T5 together,
then T6 with T7), both on PR B.

### 9.8 The owner's go (2026-11-27, 06:21 UTC)

Event `1564c779`, read at its source: a `user` turn from `ios`, plain text "theme tokens: do it all before 1.0", with
no origin, no `isSynthetic` and no tool result. It also carries `"text_not_typed": true`, a field the relay check
(`engineering/workflow.md` §Relay) has not seen before: the command center says the owner pasted the line it asked
for. Accepted as the owner's own turn, with the field recorded here. What it unlocks now is only T1 (the name list),
which touches no file the in-flight PRs touch; everything else waits for them (§9.5), within §9.7's two PRs and 12
agents.

### 9.9 T4 as built (2026-12-03, #3562)

The choices T4 made, so the sign-off round can check them against the values.

- **A category's hue is its chart solid's.** Slots 1 to 8 keep `--chart-catN` unchanged; the pale (`--cat-N-fill`) and text
  (`--cat-N-mark`) arms that strayed more than 10° turn to the solid's hue at their own lightness and chroma, then move
  lightness only as far as their old contrast against their ink (and a mark's against the slide) needs. The hue is read
  off the solid's more chromatic face, because a quiet palette's deep light solid can sit at C 0.022 and still read as
  olive (ardesia). Measured after: every colored tier within 10.1° of its solid in all 15 cycle palettes, both faces.
  A tier counts as colored from C 0.015: cuoio's pale fills sit at C 0.02 to 0.03 and still read as
  tints, and at 0.03 its plum category kept a blue-gray fill.
  Charts were kept and the cycles moved, because bars are the most-seen category color and the chart orders were
  curated (carbone's most-distinct-first order, #3360).
- **What it costs.** The old cycles rotated freely; the chart orders are less spread. 88 of the 130 saturated-tier
  adjacent readings (13 palettes, 2 faces, 5 neighbor pairs among slots 1 to 6) fell, most staying above the floor,
  and three sit under the saturated adjacency floor, each at the chart order's own distance (magnolia-dark 2^3 at
  0.0758, where its forest and steel bars are 0.072 apart). `cat-adjacency-floor.test.js` is re-blessed with the reason.
- **Slots 9 to 12** are seeded once. A brand palette keeps the slot's old hue if its solid stands at least as far from
  every solid before it as the palette's closest pair among 1 to 8, else takes the hue whose solid stands farthest; a
  gray slot (onyx) takes the gray lightness farthest from the grays before it, inside the band whose dark-face mirrors
  stay apart; the a11y palettes keep their own cycle. Twelve deep solids under white at 7:1 share a narrow band, so in
  carbone and magnolia the new slots sit closer than the old closest pair. The gate is a just-noticeable floor (0.02
  OKLab) plus a raise-only table, not a promise that 12 is as distinct as 6.
- **`--seq-N` is the heatmap's stop N** (the pole mixed into the heatmap's neutral, `rampFor`), so T5 can point the
  heatmap at it and paint the same pixels. `--on-seq-N` is the stop's committed ink.
- **`--div-N`** runs from category 1 to the category farthest from it in OKLab (through an a11y palette's own
  condition), through the heatmap's neutral. Every step takes the heading ink, light or dark, that needs the smaller
  lightness move to clear 4.55:1. In achromatopsia the two ends differ only in lightness; that palette's diverging
  reading rests on the labels.
- **The Studio's generator** emits the same: twelve chart solids on the twelve cycle hues (it had spaced 8 and 12
  separately) and both ramps, from the shared `lib/palette/chart-solids.js`.
- **Found for T6:** `--chart-catN-ink` and `--cat-N-ink` are one job (the category's hue as text on the slide), and with
  one hue per slot they now hold near-equal values. names.md maps `--chart-catN-ink` to `--on-cat-N` (ink on the
  strong color), which is not what it is: it is text on the page. T6 folds the two into one text token.

### 9.10 T5 as built (2026-12-03, #3562)

**The rule applied.** A renderer reads a palette token; where none exists it uses its own FIXED fallback color (the
Hollywood principle: "use them or use your own"); the one computed form kept is a see-through wash,
`color-mix(in <space>, X N%, transparent)`, which is X at an opacity over what is under it. `renderer-reads.test.js`
holds the chart family, sparks and icons to that, with a shrink-only ledger for what is left.

| Formula family | Now reads | Visual change |
|---|---|---|
| `--chart-cat-N-fill` (24% into the page, 40% into black) | `--cat-N-fill`, same hue since T4 | light: small; dark: a jewel tone, not a near-black tint |
| `--chart-cat-N-ink` fallback (mix toward the heading ink) | `--chart-catN-ink` → `--cat-N-ink` → `--cat-N-mark` | none on shipped palettes (they commit the first) |
| `--state-X-fill` (24% / 50% black) | `--X-bg`; `--info-bg`, `--mute-bg` added to the base | status tints are lighter on light, darker on dark |
| labels on a category tint (quadrant, matrix-grid: ink 65% into heading) | `--cat-on-fill`, gated 4.5:1 on every fill | labels lose their hue, gain a contrast guarantee |
| heatmap cell and value | `--seq-N`, `--on-seq-N` (`--mix` stays for the finishes) | none: `--seq-N` is the old stop (cat-ramps.test.js) |
| heatmap and map anchors, empty cell | `--div-3`, the same 16% neutral | none |
| journey mood ramp, inks, deep chips | `--seq-N`; `--cat-1-ink`; the deep chips were unused and are gone | the mood scale follows the heatmap's ramp |
| neutral tints of the page (bullet, tower, waterfall, flowchart and state-chart tiles, journey stage, timeline border, roadmap) | see-through washes; layered over `--bg-alt` where the element is opaque, as `background-color` plus `background-image` (#1528); roadmap's export is unchanged (same shape count, no picture) | small; sRGB compositing instead of an OKLab mix |
| kanban cards and columns, the journey's heatmap, weighted and vertical task tints | **kept as opaque mixes** (ledger) | none: the office export lifts a box into a native shape only when its fill is opaque, and a see-through layer sent kanban cards and two journey variants out as pictures (measured in the PPTX: the demo's `on-track` card, journey slides 3 and 6). An opaque pale tier curated by the palette settles them |
| sparks and icons | slot 1-8: the category's solid, text ink and pale tier; 9-12 unchanged (the mark), until the family reads 9-12 | tiles are the pale tier |
| tower figure ink (a luminance switch) | `--chart-on-mark`, the ink every solid carries | none under the default finish, which sets its own |
| hub-spoke neutral, status disc, group band, dark hub, status word | `--muted-mark`; the status solid; `--mark-fill`; `--text-secondary`; the status ink (`--pass` …) | the status word now uses AA status ink rather than a 3:1 edge |

**What the export found.** A wash is free on the slide and not free in PowerPoint: the office export (Calco) rasterizes a box whose background has a see-through layer. So a wash is right for marks and rules, and wrong for a box the export must lift; for those, 1.0 needs opaque pale tiers the palette curates (status, and the journey's mood tints), solved once like the ramps.

**What the gates found.** Plain reads are visible to gates that formulas hid. The seam gate saw the journey face's
color and the badge's fallback (one declared as a graphic, one fixed), and 11 frozen seam violations in these files
are gone. The ownership guard required a record for every new fallback chain (SANCTIONED_FALLBACK_READS: the chart
ink's hop to `--cat-N-ink`, `--on-seq-N`'s to the stop ink) and longhand backgrounds for layered washes.

**Left computed (the ledger).** Kanban's card and column fills and the journey's task tints (the office export needs an opaque box; above); the risk matrix's critical band (no core token; T1's `--risk-critical-*` AUDIT);
hub-spoke's group-disc lightness guard and icon ink (dropping the guard re-opens onyx's slot-4 collision with the hub);
the heatmap's dark pole and the map's continuous choropleth, which only the finishes read or repaint. The finish layer
itself (`chart-family.styles.generated.css`, about 150 formulas) waits on the owner's ruling (asked 2026-12-03: are
etch and tone computed by design?). Mermaid's colors wait on the A/B ruling and are untouched.

### 9.11 Mermaid as built (2026-12-04, #3562)

The owner ruled B (event `4d2ab7e2`): Mermaid derives its colors from core tokens, in its own commit with its own
light and dark sign-off. A palette declares no Mermaid color. The plugin's document-level sheet
(`lib/plugins/mermaid/mermaid.global.css`, `contributes.globalStyles`, first in `dist/lattice.css`) names each
`--mermaid-*` color, on `:root` so the PDF path's offline reader sees it. A palette may still declare one; its `:root`
loads later and wins. Names follow `names.md` line 85.

| Was (in every palette) | Now | Reads |
|---|---|---|
| `--diagram-stroke` | `--mermaid-stroke` | `--muted-mark` |
| `--diagram-line` | `--mermaid-line` | `--text-heading` |
| `--diagram-active` / `-mark` | `--mermaid-active` / `-mark` | `--warn-mark` / `--warn` |
| `--diagram-done` / `-mark` | `--mermaid-done` / `-mark` | `--mute-mark` / `--mute` |
| `--diagram-critical` / `-mark` | `--mermaid-critical` / `-mark` | `--fail-mark` / `--fail` |
| `--diagram-today` | `--mermaid-today` | `--warn` |
| `--diagram-note` | `--mermaid-note` | `--bg-alt` |
| `--c-container` | `--mermaid-container` | a 5% wash of `--text-heading`, over what is under it |
| `--c-subcontainer` | `--mermaid-subcontainer` | the same wash, over a container |
| `--c-container-edge` | `--mermaid-container-edge` | `--muted-mark` |
| `--c-subcontainer-edge` | `--mermaid-subcontainer-edge` | `--text-secondary` |
| `--c-on-container` / `--c-on-subcontainer` | `--mermaid-on-container` / `--mermaid-on-subcontainer` | `--text-heading` |
| (the kanban ticket read the sub-container) | `--mermaid-ticket` / `--mermaid-on-ticket` | `--bg` / `--text-heading` |
| `--diagram-accent-warm` | dropped | nothing read it |

- **The containment ladder is one wash, twice.** Both rungs are `color-mix(in srgb, var(--text-heading) 5%,
  transparent)`: a cluster over the page, a nested cluster, a state's body and a nested state's body over their
  parent. Heading ink is dark on a light page and light on a dark one, so every rung steps away from the canvas by
  construction, concrete's mid-gray light page included (an opaque `--bg-alt` rung stepped up there, and no single
  wash could follow it). Two earlier cuts failed `containment-contrast.test.js`'s ladder: `--bg-alt` and `--bg`
  (the second rung is the canvas), then a wash over `--bg-alt` (concrete light). The test's assertion is unchanged;
  it now measures the composited color. 5% is the largest step at which every edge holds (measured on composited
  colors, all 33 palettes, both modes; worst three each):
  - first-rung step: onyx dark 1.08, burgundy dark 1.09, mustard dark 1.09; second: laguna light 1.09, brina light 1.10, cuoio light 1.10
  - container edge `--muted-mark`, 3:1: carbone light 3.03, cuoio light 3.07, crepuscolo light 3.13 (6% fails, 2.94)
  - sub-container edge `--text-secondary`, 3:1: brina light 4.44, laguna light 4.47, concrete light 4.57
  - text `--text-heading`, 4.5:1: container 8.82 (concrete light); sub-container 8.05 (concrete light)
- **The edge deviation.** The sub-container's edge is `--text-secondary`, not `--muted-mark`: two washes deep,
  `--muted-mark` falls under 3:1 in 6 to 11 palette-modes (2.58:1 worst at 6%). `--text-secondary` is a core ink
  gated 4.5:1 on `--bg` and `--bg-alt`. The container's edge stays `--muted-mark`, the graphical tier; `--border` was
  refused by the preview's diagram scope key (`checkDiagramScopeSelectors`), since split-panel's coda re-declares it.
- **Where each rung paints.** A flowchart or class cluster (`clusterBkg`) sits on the page or on its parent cluster. A
  state composite's title band (`compositeTitleBackground`, `rect.outer`) sits on the page or a parent body, and its
  body (`compositeBackground`, `rect.inner`) is drawn over the band. A NESTED state body and a concurrency divider are
  Mermaid's `altBackground`, which read an opaque `--bg-alt` and stepped back toward the page; it now reads the
  container wash. Kanban columns are category fills, not containers. Print keeps opaque grays (`--print-mermaid-*`).
- **A kanban ticket is not a nested container.** It sits on a category column, over the a11y palettes' texture, so a
  wash would composite over the category color. It is an opaque page-colored card, `--mermaid-ticket` (`--bg`), inked
  `--mermaid-on-ticket` (`--text-heading`; worst 9.65:1, concrete light).
- **Both paths read the wash.** The offline resolver already writes `color-mix(…, transparent)` as `rgba()`. The
  preview's probe gets `color(srgb … / a)` from Chromium, which Mermaid's parser does not take; `srgbToRgba`
  (`mermaid-theme-map.js`, unit-tested) hands Mermaid the same `rgba()` string. The PDF path bakes it as written.
- **Gantt states are status solids** (superseded on slides by #3993, 2026-12-08: a bar takes its section's
  pale fill and edge, and status is the outline; these solids remain Mermaid's fallback). Active, done and critical read `--warn-mark`, `--mute-mark` and `--fail-mark`,
  the solids curated for the one ink, so in-bar text is `--on-mark` (`taskTextDarkColor`). A first cut on
  `--accent-soft` and `--bg-alt` made done and active dim and alike in carbone-dark. Print takes the print band's
  status solids.
- **The critText fix.** Mermaid has no rule for a critical bar's label, so it fell through to `.taskText` and the
  pale-bar ink. A rule in `mermaid.styles.css` paints it `--on-mark`, and one with an id's specificity
  (`:is(svg, #lattice-no-id)`) puts any state label set outside its bar back on `--text-heading`.
- **The contract rows.** `lib/palette/contract.js` gains `--on-mark` on `--warn-mark`, `--mute-mark` and `--fail-mark`
  (worst 4.60:1, warn dark) and `--mermaid-on-ticket` on `--mermaid-ticket`. The two containment pairs move to
  `TINT_PAIRS`, composited over `--bg`, with `under` stacking the container wash beneath the sub-container's.
  `diagram-ink-contrast.test.js` judges `taskTextDarkColor` on all three state bars, and
  `diagram-nontext-contrast.test.js` composites a wash over the canvas instead of skipping it.
- **The CSS mixes.** The 12 mind-map branch lines read `--cat-N-mark`, the category's edge tier (one hue with its fill
  since T4, §9.9). The flowchart node tint reads `--accent-soft` (was a 14% accent mix into `--bg`). Its
  hand-drawn hatch (`drawing: sketch`, rough.js's hachure lines) does not: a pale opaque tint cut into thin lines
  vanished (1.07-1.14:1 against the page, 1.00 in most palettes), so the hatch is a 30% see-through wash of
  `--accent`, which puts each line 1.55-1.56:1 off a light page and 1.76-2.12:1 off a dark one in indaco, cuoio
  and carbone (the 30% accent mix it replaced: 1.53-1.94:1), worst 1.48:1 over all palettes, with a label over a
  line at 5.19:1 or better (test/unit/mermaid/sketch-hatch.test.js, floor 1.4:1). The parse-error box is a `--fail-bg` wash over `--bg-alt`, as longhands (#1528).
- **Also moved off them:** the native flowchart and state chart read `--muted-mark` and `--text-heading` directly; the
  Studio generator and `REQUIRED_TOKENS` no longer carry the 17, and neither does `spec/PALETTE-1.0.md` §4.1 or its
  conformance fixtures (T7 rewrites the spec).
- **Not gated:** a composite nested three or more deep stacks more washes than the two the gates measure.

### 9.12 T6 as built (2026-12-04, #3562)

The rename sweep, on the owner's "names: corrected" and the rulings of 2026-12-04 (the `--on-mark` split; the AUDIT
rows; round 2: composing palettes keep their own choices, the fix cannot break a palette or a deck, the spec states the end
state, `--chart-catN-ink` stays as it is). Pixels do not move; the before/after renders are the evidence.

| Was | Now |
|---|---|
| `--chart-catN` | `--cat-N` |
| `--cat-N-fill` · `--cat-N-mark` · `--cat-N-ink` | `--cat-N-pale` · `--cat-N-edge` · `--cat-N-text` |
| `--cat-on-fill` · `--cat-on-mark` | `--on-cat-pale` · `--on-cat-edge` |
| `--chart-neutral-mark` | `--cat-neutral` |
| `--surface-inverse` | `--bg-inverse` |
| `--on-dark-primary` · `-secondary` · `-ghost` · `-watermark` | `--on-bg-inverse` · `--on-bg-inverse-secondary` · `-ghost` · `-watermark` |
| `--on-inverse-muted` | `--on-bg-inverse-muted` |
| `--pass-vivid-mark` … `--info-vivid-mark` | `--pass-mark-vivid` … `--info-mark-vivid` |
| `--warn-signal-mark` · `--fail-signal-mark` | `--warn-signal` · `--fail-signal` |
| `--code-inline-fg` | `--code-inline` |
| print band: `--print-cat-N-fill` · `-mark` · `-ink`, `--print-cat-on-fill` · `-on-mark`, `--print-surface-inverse` | `--print-cat-N-pale` · `-edge` · `-text`, `--print-on-cat-pale` · `-edge`, `--print-bg-inverse` |
| `--bg-warm-mid` | dropped: its one reader, the declaring palette's `--accent-soft` dark arm, holds the value |
| `--on-mark` | kept for the status solids; `--on-cat` (new, required) inks the category solids and the neutral |

- **The split.** Every palette declares `--on-cat` as a literal at its `--on-mark` value (never `var(--on-mark)`: a
  composing palette's override of one must not move the other, owner, round 2); the base and the print band do too. The
  chart family's `--chart-on-mark` reads `--on-cat`: category and neutral text, tower shares, hub-spoke and bubble
  values, the unstated state tile and risk key, and a gantt caption on an unstated bar, which the stylesheet paints the
  neutral solid (the kernel's mute paint server is only the fallback for a reader without the stylesheet, where no
  caption ink applies either). Status inks stay on `--on-mark`: the base's status triplet defaults, the chart family's
  `--status-on-ink` default, a gantt caption inside a status bar, the Mermaid gantt states and critText, the KPI pill and
  policy marks. THEME 1.0's Rule 1 measures each: `--on-cat` on the twelve category solids, `--on-mark` on the five
  status solids (`--pass-mark` … `--mute-mark`); a conformance case breaks each (`composing-on-cat`, `composing-on-mark`).
- **Two readers moved with the split, at equal values.** The chart family's `--status-on-ink` default reads
  `var(--on-mark)` (it read `var(--chart-on-mark)`), and a new gantt rule paints a caption inside a status bar
  (`[data-s]`) in `--on-mark`. So a deck that overrides `--chart-on-mark` no longer moves the status inks, only the
  category ones.
- **A token dropped with no successor** (`--bg-warm-mid`, crosswalk `DROPPED_1_0`) is a lint warning, `dropped-token`,
  with no fix: there is nothing to rename it to.
- **The migration is one implementation.** `lib/tokens/migrate.js` reads CSS through the shared tokenizer
  (`lib/core/css-tokens.js`): a rename touches an ident token only, a split reads a declaration from its `:` to the `;`
  or `}` that ends it, so a multi-line value is copied whole, and comments, strings, prose, backticks and fences are
  never read. `flipTheme` and lint (`retired-token`, error; `on-mark-split`, warning) both call it; the test asserts
  they write the same bytes. Lint reads only THEME 1.0's pairs (`PAIRS_1_0`, the print band included), so an author's
  `--dark-bg` is never renamed onto `--scheme-dark-bg`. The split never runs where the file (a palette, or every CSS
  region of a deck) declares `--on-cat` anywhere. Linear: one tokenizer pass per region (test/unit/tokens/migrate.test.js).
- **`--chart-catN-ink` stays as it is** (owner, round 2: "keep things as they are"; the chart and Mermaid palettes are
  curated). §9.9 called it near-equal to `--cat-N-ink`; measured, 12 of 12 slots differ in all 14 brand palettes
  (ardesia slot 1, `#3B5B6F`/`#799BB1` against `#00577D`/`#B6D1E2`; onyx's chart text is the solid's red, its
  `--cat-1-ink` a gray), equal in the four a11y palettes. It is not in the crosswalk.
- **Held for the owner: four registry rows that fold two tokens** (spec §4.1 says so; three settled since, in **The
  ramps**, below). Measured on the tree, 18 palettes × 2 faces:
  - `--mute` family → `--muted`: `--mute-mark` would become the existing `--muted-mark`, which differs in 36 of 36
    readings (ardesia light `#5C6568` against `#757572`); `--muted` is also the docs site's own shadcn token.
  - The status inks and edges (`--pass-on-mark` → `--on-pass-mark`, `--pass-edge-mark` → `--pass-edge` …) are pure
    renames, but their fifth member is mute's (`--on-muted-mark` would name ink on `--muted-mark`, which it is not),
    and 15 code sites loop the five statuses as one name pattern. Held with the mute row so the family moves once.
  - `--scheme-dark-*` → the dark arm of each light name: the values agree (0 of 180 differ), but the readers change
    mechanism (a forced-dark slide reads `--bg` under `color-scheme: dark` instead of a second token).
  - `--seq-500` and `--heatmap-step*` → `--seq-N`: `--seq-500` equals no `--seq-N` in 36 of 36 readings (ardesia light
    `#1F1F1F` against `--seq-3` `#8496A1`); the heatmap steps are percentages the finishes still read (§9.10).
- **Out of scope:** the plugins' names, already settled.

**The ramps (2026-12-04, the owner's rulings on #3562: "the one and only sequence is the source for map, heatmap and
any others"; "recreate the seq … 10/10, exceptional contrast, a sustainable contract").** The ramp is `--seq-N`,
`--on-seq-N` and `--seq-text-N` (with `--div-N` / `--on-div-N`), and one rule governs it: **layouts choose a step;
colors come only from palette tokens; no render-time color math** (spec §4.1).

- **Nine steps,** ColorBrewer's ceiling for a classed scale (Brewer and Harrower, 2003). `--seq-1..9`, `--div-1..9` (5
  the neutral middle), a "no data" fill per ramp (`--seq-empty`, `--div-empty`), and four text tiers `--seq-text-1..4`.
- **One algorithm, every palette** (`lib/palette/ramps.js`; `tools/curate-chart-solids.js --ramps` is the one place it runs
  for a shipped palette and commits the hex; `lib/palette/derive.js` runs it for a generated palette). Held as properties by
  `test/unit/palette/ramps.test.js`, each with a failing arm: L strictly monotone and evenly spaced, near the page to
  deep (light) or near the dark page to bright (dark), in the ramp hue (`--ramp-hue`, else `--cat-1`), chroma on one
  arc (`chromaArc`) capped at C 0.16 and reduced, never clipped, at the sRGB edge; neighbors 0.04 OKLab apart; step 1
  off the page and the empty cell; the deep end 3:1 on the page; each step's ink at 4.5:1 and at 7:1 wherever black or
  white could reach it, the palette's own heading ink first, solved along its hue (and tinted toward the ramp hue when
  that costs no contrast) only where needed; the order intact under deuteranopia, protanopia and tritanopia; the
  diverging halves symmetric in L (the lightness ramp: one monotone order); every step 1.25:1 off its empty fill;
  mirrored steps 0.08 apart. The text tiers clear 4.5:1 on `--bg` and `--bg-alt`, the top one 7:1. The print
  band is built the same way on the print page. The a11y palettes' ramp hue is a gray, so their sequential ramps are
  luminance-only, which is their documented purpose; their diverging ramps take the status hues each one keeps.
- **The diverging and "no data" rulings (2026-12-04, the owner's review of the ramp sheets).** (1) *The ends are hues.*
  Onyx's farthest category was achromatic, so its gain side painted gray. `divergingEnds` now takes only a category
  whose OKLCH chroma, seen through the palette's condition, is at least `HUE_FLOOR` (0.04): the low end is the first
  such category, the high end the one farthest from it as the ramp paints the pair, measured as the least OKLab distance
  across normal vision and the three dichromacies (a colorblind palette: its own condition). With fewer than two such
  categories it takes the palette's fail and pass marks (the a11y CVD palettes: their categories are grays by design);
  with neither, the lightness ramp (a11y-achromatopsia, the print band). Both halves paint one chroma, the lower end's,
  held to 0.12..0.16, so a gain and a loss read equally strong. (2) *Two empty tokens.* `--seq-empty` is the land every
  palette painted, kept exactly; `--div-empty` is that land lifted to 1.15:1 off the page where it sat closer (the dark
  faces of onyx, the a11y set, ardesia, burgundy and mustard). `--div-5` is a value at the center, moved off the land by
  the low-end floor, no longer the empty fill. A layout never signals "no data" by color alone: the heatmap's empty
  cell keeps its dotted edge and a magnitude map's unnamed region gains one. (3) *Mirrored steps* (k and 10 − k) stand
  0.08 OKLab apart under the palette's own condition; where there is no hue, the lightness ramp runs light below the
  middle and dark above it, so they differ in L (the a11y palettes' and the print band's halves had been identical
  grays). (4) *The low-end floor:* every step clears its ramp's empty fill by 1.25:1 on both faces (onyx dark's step 1
  had read 1.14:1). Rules 2 and 4 are gate rows (`contrast-empty`, spec §4.3 Rule 3); all four are properties in
  `ramps.test.js`, each with a failing arm.
- **Readers.** The map classes a value into nine equal intervals (`rampClass`) and stamps `data-ramp`; the heatmap
  classes into five quantile stops and stamps the odd steps (1, 3, 5, 7, 9); the word cloud's gradient reads
  `--seq-text-4..1`. Each paints `--seq-N` under `--on-seq-N`.
- **The finishes map a step to a step** (`STEP_TABLE`, tools/build-chart-finish-css.js): pigment the identity; etch
  1,2,2,3,3,4,4,5,5 (a heatmap's stops on 1-5); tone 2,3,3,4,5,5,6,6,7 (on 2,3,5,6,7). A map's classes merge pairwise
  under etch and tone by design; a heatmap's stops never merge. `chart-finish: tone ink` and `tone accent` no longer
  recolor a ramp: it paints the palette's one sequence.
- **Retired:** `--heatmap-step1..5` and their `-ink` (and the print band's), `--mix`, the base's `--seq-50..900` and
  their poles, the ten `--scheme-dark-*` (each palette's dark values now sit inside its `light-dark()` pairs; spec §4.2),
  and `--seq-500` → `--seq-text-1`. Renamed: `--X-on-mark` → `--on-X-mark`, `--X-edge-mark` → `--X-edge`,
  `--X-vivid-edge-mark` → `--X-vivid-edge` (pass, warn, fail, info, mute; crosswalk `PAIRS_1_0`). The `--mute` row is
  still held.
- **The release check.** `test/unit/spec/palette-conformance.test.js` ("spec/PALETTE-1.0.md §4.1 names exactly the tokens the
  code requires") fails when `REQUIRED_TOKENS` and the §4.1 table disagree, marks included; it runs in `npm test`.
