# The Lattice theme contract — spec 1.0

<!-- spec-parts
schema: themes/theme.schema.json
reference: lib/theme/gate.js lib/theme/derive.js lib/tokens/contracts.js
tests: spec/conformance/theme/ tools/theme-conformance.js
-->

**Version:** 1.0 · **Status:** Draft, for the owner's sign-off · **Date:** 2026-10-08 · **Owner:** @saden1 ·
**License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its shared test cases)

A **theme** is the palette a deck renders in. Lattice's layouts never name a color: every color
they paint is a CSS custom property, a **token**, such as `--accent` or `--cat-3-pale`. A theme
supplies the tokens, so one deck can be restyled by changing one line. This spec says what a
theme file holds, which tokens it must declare, and what a reader must refuse, so another tool
can write a theme Lattice renders, or render a deck in a Lattice theme.

The owner ruled on 2026-10-08 that the theme contract is a public spec
(`engineering/decisions/2026-10-08-spec-audit.md` §8.1). The cost of that ruling is stated
there: the token names below change only with a version of this spec.

## 1. The four parts

| Part | Where it lives |
|---|---|
| Document | this file |
| Schema | [`themes/theme.schema.json`](../themes/theme.schema.json), for the manifest (§5) |
| Reference implementation | `gateThemeCss` in `lib/theme/gate.js` (the token, contrast and safety checks); `deriveTheme` in `lib/theme/derive.js` (a full theme from ten colors); the token list, `REQUIRED_TOKENS` in the same file; the contrast floors, `lib/tokens/contracts.js` |
| Shared test cases | [`spec/conformance/theme/`](./conformance/theme/README.md) |

## 2. How a deck names a theme

A deck names its theme in front matter, `theme: indaco`. A renderer resolves the name to one CSS
file; the reference implementation reads `themes/<name>/<name>.css`. A name is lower-case letters,
digits and hyphens, starting with a letter (`^[a-z][a-z0-9-]*$`). What a renderer does with a
name it does not know is not fixed by 1.0.

## 3. The theme file

A theme file is a CSS stylesheet with three kinds of content.

1. **A name directive** in its first comment, `/* @theme <name> */`. A writer SHOULD write one
   matching the file name; a reader uses it to refuse a theme that imports itself (§6).
2. **An import naming what it builds on.** A **base** theme imports the engine,
   `@import 'lattice';`. A theme that builds on another (a dark variant, or a derived palette)
   imports that theme by its bare name, `@import 'indaco';`. Every import is a quoted bare name
   and nothing else (§6). A writer SHOULD write exactly one. A theme that imports no other theme
   is self-contained, whether or not it imports the engine.
3. **Token declarations at the root**, in a rule whose selector is `:root`, `:where(:root)` or a
   repetition of `:root` (`:root:root`). A value may use `light-dark(<light>, <dark>)` to give the
   token two faces (§4.2).

A theme may also set `color-scheme` at the root. Anything else (a rule that paints an element
directly) is allowed but reported: it reaches every slide of every deck the theme is applied to,
around the tokens.

## 4. The tokens

### 4.1 Which tokens a theme declares

**The core.** A theme picks the colors for eight jobs, each on a light and a dark face
(`engineering/decisions/2026-11-27-token-system-1-0.md` §8.2, "the token note" below).

| Job | What the theme picks | Tokens |
|---|---|---|
| Surfaces | the page, the alternate page, the inverse surface, the border; optionally the inks on the inverse surface | `--bg` `--bg-alt` `--bg-inverse` `--border`; `--on-bg-inverse` `--on-bg-inverse-muted` (optional) |
| Text | display, heading, body, secondary, label, muted | `--text-*` |
| Accent | the accent, the soft accent, the ink on each | `--accent` `--accent-soft` `--on-accent` `--on-accent-soft` |
| Status | pass, warn, fail, info, muted: each an ink on the page and a solid; pass, warn and fail also a pale background (the engine washes info's and muted's from their inks) | `--pass` … `--mute`, `--pass-mark` … `--mute-mark`, `--pass-bg` `--fail-bg` `--warn-bg` |
| Categories 1 to 12 | a **strong** color (a mark: a bar, a line, a box), a **pale** color (behind text only), and the ink on each | strong `--cat-N` under `--on-cat`; pale `--cat-N-pale` under `--on-cat-pale` |
| Sequential ramp | nine steps from near the page to deep, each a color and the ink on it; the "no data" fill; four text tiers, the ramp's hue as words on the page | `--seq-1` … `--seq-9`, `--on-seq-1` … `--on-seq-9`; `--seq-empty`; `--seq-text-1` … `--seq-text-4` |
| Diverging ramp | nine steps, two hues through a neutral middle (step 5), each a color and the ink on it; the "no data" fill | `--div-1` … `--div-9`, `--on-div-1` … `--on-div-9`; `--div-empty` |
| Code | the inline code ink, and the highlighting roles | `--code-inline`, `--syntax-*` |

A category also carries two more tiers: `--cat-N-edge`, a mark that stands off the page under `--on-cat-edge` (deep
under a light ink on the light face, light under a dark ink on the dark face), and `--cat-N-text`, the category's hue
as text on the page. §4.3 holds the strong and pale colors, the ramps and their "no data" fills to three contrast rules.

**The ramp.** The ramp is `--seq-N`, `--on-seq-N`, `--seq-empty` and `--seq-text-N` (with the diverging `--div-N`,
`--on-div-N` and `--div-empty`), and one rule governs it: **components choose a step; colors come only from theme tokens; no
render-time color math.** A chart that shows a magnitude says which step a value is in and paints that step's
`--seq-N`, with `--on-seq-N` for any text on it. It never mixes, lightens or computes a color, in its code or in its
stylesheet, so every color a reader sees is one the theme chose and every ink on it is one the theme measured there.
A ramp has nine steps because nine is ColorBrewer's ceiling for a classed scale (Brewer and Harrower, 2003): past
nine, two neighboring classes stop reading as two. A chart may use fewer: Lattice's heatmap classes a matrix into five
and paints the odd steps (1, 3, 5, 7, 9); its map classes a region's value into all nine. The diverging ramp's readers
are a signed heatmap and a signed map (`diverging`), which class a value around zero into all nine `--div-N` steps,
and a diverging bar chart, which paints `--div-2` below zero and `--div-8` above it; `--div-1` is the negative end and
`--div-9` the positive one. A chart finish that restyles
a ramp maps a step to a step. Lattice builds every theme's ramps with one algorithm (`lib/theme/ramps.js`): the steps
are evenly spaced in OKLab lightness, from near the page to deep on the light face and mirrored on the dark face,
in the ramp's hue (`--ramp-hue`, else `--cat-1`). The diverging ramp's two ends are two real hues of the theme's own
(two categories, else its fail and pass marks), never a gray, painted at one chroma so a gain and a loss read equally
strong; mirrored steps (1 and 9, 2 and 8, 3 and 7, 4 and 6) stand apart. A theme with no two hues (a grayscale palette,
the print band) builds the diverging ramp in lightness alone, light below the middle and dark above it.

**No data.** Each ramp names its "no data" fill: `--seq-empty` is what a map's land and a heatmap's empty cell paint
on a sequential chart, and `--div-empty` on a diverging one. It is not a data step: every step of a ramp stands off its
ramp's empty fill (§4.3, Rule 3), and the diverging middle `--div-5` is a value at the center, never the empty fill.
**A component never signals "no data" by color alone**: wherever it paints an empty fill it also draws a mark that
is not a color, the same on every theme. Lattice's heatmap and map draw a dotted edge, in `--muted-mark`, around an
empty cell and a region with no data.

**The registry.** The token table below is the full list a self-contained theme owes, and `REQUIRED_TOKENS` in
`lib/theme/derive.js` is its source: a test holds the two equal. The token registry,
`engineering/decisions/2026-11-27-token-system-1-0/names.md`, lists every token a theme declares today, its job and
its 1.0 name. The names in this section are the registry's 1.0 names (the token note's T6), and they are frozen at 1.0:
a name changes only with a major version of this spec (§8). `lib/tokens/crosswalk.js` maps every earlier name to its
1.0 name, and `lattice lint --fix theme.css` rewrites a theme written in the earlier names (§9). One registry row still
gives a token in this section another name, and waits on the owner because it would fold two tokens into one: `--mute`
and its tiers (`--mute-mark` would become the existing `--muted-mark`, a different color in every theme). The names
below stand until that row is settled, and a change to them is a change to this spec.

A theme that imports the engine (a **self-contained** theme) MUST declare every token in the
table below, except the ones marked †, which the engine defaults. A missing unmarked token is an
error: the engine has no value for it, so whatever reads it paints nothing. A missing † token is a
warning: the deck renders, but the contrast the token was meant to guarantee is not checked against
its surface.

A token marked * is also an error when missing, for a different reason: 1.0 requires it so the theme owns the job,
whether or not anything reads it yet. A required token need not have a reader today: `--cat-9` to `--cat-12` have
none yet.

A theme that imports another theme (a **composing** theme) inherits that theme's tokens and may
override any subset of them.

| Group | Tokens |
|---|---|
| Surfaces | `--bg` `--bg-alt` `--bg-inverse` `--border` |
| Ink | `--text-display` `--text-heading` `--text-body` `--text-secondary` `--text-label` `--text-muted` `--code-inline` |
| Graphical ink | `--muted-mark` |
| Accent | `--accent` `--accent-soft` `--on-accent` `--on-accent-soft` † `--accent-soft-body` † |
| Status | `--pass` `--fail` `--warn` `--info` `--mute` `--on-mark` `--pass-mark` `--warn-mark` `--fail-mark` `--info-mark` `--mute-mark` `--pass-mark-vivid` `--warn-mark-vivid` `--fail-mark-vivid` `--info-mark-vivid` `--warn-signal` `--fail-signal` `--pass-bg` `--fail-bg` `--warn-bg` |
| Categorical slots | `--cat-1-pale` `--cat-2-pale` `--cat-3-pale` `--cat-4-pale` `--cat-5-pale` `--cat-6-pale` `--cat-7-pale` `--cat-8-pale` `--cat-9-pale` `--cat-10-pale` `--cat-11-pale` `--cat-12-pale` `--cat-1-edge` `--cat-2-edge` `--cat-3-edge` `--cat-4-edge` `--cat-5-edge` `--cat-6-edge` `--cat-7-edge` `--cat-8-edge` `--cat-9-edge` `--cat-10-edge` `--cat-11-edge` `--cat-12-edge` `--cat-1-text` `--cat-2-text` `--cat-3-text` `--cat-4-text` `--cat-5-text` `--cat-6-text` `--cat-7-text` `--cat-8-text` `--cat-9-text` `--cat-10-text` `--cat-11-text` `--cat-12-text` `--on-cat-pale` `--on-cat-edge` |
| Spectrum | `--spectrum` `--spectrum-vertical` `--spectrum-end` |
| Ramps | `--seq-1` `--seq-2` `--seq-3` `--seq-4` `--seq-5` `--seq-6` `--seq-7` `--seq-8` `--seq-9` `--on-seq-1` `--on-seq-2` `--on-seq-3` `--on-seq-4` `--on-seq-5` `--on-seq-6` `--on-seq-7` `--on-seq-8` `--on-seq-9` `--div-1` `--div-2` `--div-3` `--div-4` `--div-5` `--div-6` `--div-7` `--div-8` `--div-9` `--on-div-1` `--on-div-2` `--on-div-3` `--on-div-4` `--on-div-5` `--on-div-6` `--on-div-7` `--on-div-8` `--on-div-9` `--seq-empty` `--div-empty` `--seq-text-1` `--seq-text-2` `--seq-text-3` `--seq-text-4` |
| Code highlighting | `--syntax-comment` `--syntax-keyword` `--syntax-builtin` `--syntax-number` `--syntax-constant` `--syntax-string` `--syntax-entity` `--syntax-type` `--syntax-variable` `--syntax-punctuation` |
| Charts | `--cat-1` `--cat-2` `--cat-3` `--cat-4` `--cat-5` `--cat-6` `--cat-7` `--cat-8` `--cat-9` * `--cat-10` * `--cat-11` * `--cat-12` * `--cat-neutral` `--on-cat` |

† the engine defaults it (`ENGINE_DEFAULTED_TOKENS`). * required from 1.0, so the theme owns the job
(`OWNED_AT_1_0_TOKENS`). Both live in `lib/theme/gate.js`, beside `FALLBACK_ONLY_TOKENS` (a token every reader reads
with a fallback; none at 1.0), and a test holds this table to them.

**Two inks on the inverse surface are optional.** `--on-bg-inverse` is the text on `--bg-inverse` (a title or
divider panel), and `--on-bg-inverse-muted` the chrome on it (header, footer, page number). The engine defaults the
first and the chrome falls back to the dark face's `--text-muted`, so neither is in the table below; a theme that
declares one owns it.

**Status has two jobs, chart colors are SOLIDS, and each kind of solid carries one ink.** `--pass` `--warn` `--fail`
`--info` `--mute` are the status as INK on the slide: each clears 4.5:1 as text on `--bg` and `--bg-alt`.
`--pass-mark` … `--mute-mark` are the status as a FILL a label sits on, in the default `muted` intensity, and the
`-vivid` set is the `vivid` one (`color-intensity: vivid`; `--mute-mark` has none). Every chart fill, a status, one of
the twelve `--cat-N` or `--cat-neutral`, is DEEP: text on it is white. A category solid and the neutral carry
`--on-cat`; a status solid carries `--on-mark`. Lattice's themes give the two the same value, so two charts on one slide
wear one text color; a theme MAY part them. In
Lattice's themes it reads at 7:1 on the light face and 4.5:1 on the dark face, and the fill clears 3:1 against `--bg`
by itself; §4.3's 4.5:1 and 3:1 are what every theme MUST meet.
A status drawn as a line or as text paints its ink, `--pass` … `--mute`, so it needs no token of its own.
`--warn-signal` and `--fail-signal` are the rings an at-risk or blocked shape
wears, at the opposite lightness to its fill: bright on a deep fill, clearing 3:1 against the fill on the light face
and against `--bg` on the dark face; deep on an `a11y-` palette's bright dark-face fill, clearing 3:1 against the
fill. The status fills of an `a11y-` palette stay apart for its own colorblind condition; on the dark face an `a11y-`
palette's chart fills are BRIGHT under a near-black `--on-cat` and `--on-mark` (still one ink per slide), and its
rings deep.

The code-highlighting tokens name ROLES, not a highlighter's classes: Lattice's code plugin maps
each highlight.js class onto one of them, so a theme never names highlight.js. Four more roles are
optional, because the engine gives each a default: `--syntax-parameter` (function parameters),
`--syntax-markup` (tags, names and attributes in markup languages), and the diff pair
`--syntax-inserted` and `--syntax-deleted` (a diff's added and removed lines). A theme MAY declare
them; one that does is held to the same contrast as the ten above.

A theme MAY declare tokens outside this table, for its own use (`--brand-*` operands that build
`--spectrum`, for instance). A reader MUST keep them: a token in the table can be built from one
that is not.

### 4.2 Light and dark

A theme can have a light face, a dark face, or both. A token written `light-dark(L, D)` resolves to
`L` or `D` by the slide's `color-scheme`, and a theme writes its dark values there, inside the pair: a `dark` slide in
a light deck flips its own `color-scheme`, so every pair on it resolves to `D`. A **dark variant** theme imports its
base theme and pins `color-scheme: dark` at the root; it declares no tokens of its own.

### 4.3 The contrast rules

Declaring every token is the floor. A category color has two jobs, strong and pale, and each job has its own rule.
The ramps carry text the way a pale color does, so they take the second rule, and their "no data" fills take the
third.

Each rule holds on every face. A reader measures a token's value on that face (the `light-dark()` arm, with `var()`
followed) and computes the WCAG 2 contrast ratio. The floors are WCAG's: 4.5:1 for text and 3:1 for a graphical
object (WCAG 1.4.11), `TEXT_FLOOR` and `GRAPHICAL_FLOOR` in `lib/tokens/contracts.js`.

1. **A strong color is a mark.** Each `--cat-N`, N from 1 to 12, MUST stand 3:1 or more against `--bg`, and
   `--on-cat` MUST read on it at 4.5:1 or more. So a renderer can draw it as a bar, a line or a box, with or without
   a label on it. Lattice's own themes go further on the light face, 7:1 under the ink: slots 1 to 8 in
   `test/unit/palette/chart-solids.test.js`, slots 9 to 12 in `test/unit/palette/cat-ramps.test.js`. The status solids
   carry the other ink: `--on-mark` MUST read at 4.5:1 or more on each of `--pass-mark` `--warn-mark` `--fail-mark`
   `--info-mark` `--mute-mark`.
2. **A pale color and a ramp step carry their ink.** `--on-cat-pale` MUST read at 4.5:1 or more on each
   `--cat-N-pale`, and each `--on-seq-N` and `--on-div-N` on its step, `--seq-N` and `--div-N`, all nine. A pale color
   has no floor against the page, so it is a background for text, never a mark on the page. A text tier is text: each
   `--seq-text-N` MUST read at 4.5:1 or more on `--bg`.
3. **A ramp step is not "no data".** Each `--seq-N` MUST stand 1.25:1 or more off `--seq-empty`, and each `--div-N`
   1.25:1 or more off `--div-empty`, all nine, so the faintest class never sits on the land. `--div-empty` MUST stand
   1.15:1 or more off `--bg`, so a reader finds the land the dotted edge marks. (`EMPTY_FLOOR` and `EMPTY_PAGE_FLOOR` in
   `lib/theme/ramps.js`; `--seq-empty` has no page floor, because it is the land every theme has always painted.)

Rules 1 and 2 are two because the jobs measure apart. Measured on the 33 shipped themes, both modes (2026-12-04): every
strong color stands 3.14:1 or more off the page (onyx, dark face), while a brand palette's pale colors stand 1.10:1 to
3.83:1 off it, and 656 of their 672 readings fall short of a mark's 3:1.

A theme declares its core colors in a root rule's own body. A core color declared anywhere else is an error: inside
an at-rule (such as `@media`, `@supports`, `@layer` or `@scope`), in a rule nested in `:root`, or under any other
selector (`body`, `html`, `*`, `:root:not(…)`). A browser may apply it there, and a reader measuring the root cannot.

**The reference implementation** checks the three rules in `gateThemeCss` (`CORE_CONTRAST_RULES` in `lib/theme/gate.js`)
and reports a miss as `contrast-strong`, `contrast-ink` or `contrast-empty`, a core color inside an at-rule as `contrast-conditional`,
and one under another selector or in a nested rule as `contrast-scoped`. It measures hex, `rgb()`, `hsl()`, the named colors and `oklch()` (`parseCssColor` in
`lib/core/color.js`). A value it cannot measure, a see-through color, an `oklch()` outside sRGB, a `color-mix()`, or a
chain that leaves the theme or runs past 8 steps, is a `contrast-unmeasured` warning: that pair is unchecked, not
passed (§7). It checks every pair a theme declares a token of. A self-contained theme declares them all. A composing
theme that overrides one token of a pair is measured against the token it inherits, read from its parent theme
(`parentCss`, the host's registry), since overriding `--on-cat` alone can break 24 pairs; when the parent is out of
reach, that pair is `contrast-unmeasured`. A pair a composing theme declares none of is its parent's, checked there. The shipped themes are held to the same pairs in both modes, through their imports, by
`test/unit/palette/chart-solids.test.js`, `cat-ramps.test.js` and `theme-contract.test.js`.

The other two category tiers SHOULD meet their own contract: `--cat-N-edge` stands 3:1 off `--bg` under `--on-cat-edge`
at 4.5:1, and `--cat-N-text` reads at 4.5:1 on `--bg` and `--bg-alt` (`design/theming.md` § The categorical contrast
contract, `FAMILIES` in `lib/theme/contract.js`). `checkCatContrast` in `tools/check-ownership.js` gates them for the
shipped themes.

## 5. The manifest

A theme MAY carry a manifest, `<name>.manifest.json`, beside its CSS. Every shipped theme has one,
and every theme the Studio exports writes one. The manifest says what the CSS cannot: the theme's
role, its family, which faces it has and where a picker lists it. It carries **no** token names or
values; those live in the CSS only. The schema is [`themes/theme.schema.json`](../themes/theme.schema.json).

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | The theme's name, equal to its file name. |
| `role` | yes | `base` (imports the engine), `variant-dark` (imports a base, pins dark) or `derived-variant` (imports a theme, overrides some tokens). |
| `extends` | unless `base` | The theme it imports. |
| `family` | yes | `brand` or `a11y` (built for a color-vision deficiency). |
| `modes` | yes | The faces it has: `light`, `dark` or both. |
| `tier`, `darkCounterpart` | for a `base` | Which picker group lists it, and its dark variant (or `null`). |
| `order`, `swatch` | for a listed theme | Its place in the picker group, and the color of its dot there. |
| `cvd` | no | The color-vision deficiency an `a11y` theme is built for. |
| `type`, `format` | no | `"theme"` and `1`, written by an exporter so a loose file says what it is. |
| `note` | no | One line on a deliberate oddity. |

## 6. What a reader refuses

A theme is a file from anyone, and a stylesheet can fetch, so a reader MUST refuse:

- an `@import` that is not a quoted bare name of a theme the reader holds: `@import url(…)`, a path,
  a URL, an unquoted target, a name it does not know, the theme's own name, or an import with a
  `layer()`, `supports()` or media tail;
- a `url()` or `image-set()` target that is not an inline `data:` URI or a `#fragment`, because a
  remote fetch can carry deck content out;
- `expression(…)`, `-moz-binding`, and a `javascript:` or `vbscript:` URL.

The reference implementation reports these as `theme-import`, `css-url-remote`, `css-expression`,
`css-binding` and `css-scheme`, and marks them **blocking**: a reader shows no part of a theme that has one. The
reasons are in `engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md`.

## 7. Conformance

A theme file is **conformant** when it has no finding §6 refuses; if it is self-contained, declares every unmarked
and * token in §4.1; and meets the three rules of §4.3 on every pair it declares a token of, with every core color in a root rule's own body. A pair a reader cannot measure leaves
conformance **undetermined**: the reference implementation still reports `ok`, because no error was found, but `ok`
does not certify that pair. The SHOULDs in §3 are advice, not conformance. A **reader**
is conformant when it resolves the tokens a conformant theme declares, keeps the tokens it does
not know, and refuses what §6 lists.

The shared test cases pair a theme file with what the checks conclude: `ok`, `blocked` and the
missing tokens are the contract. Each rule of §4.3 has a case that fails it. The cases also name the reference implementation's finding IDs
(`errors`, `warnings`); a reader whose findings are named differently checks the contract fields
and skips those two.

## 8. Versioning

- **Major:** renaming or removing a token, adding a token a self-contained theme must declare, or
  changing what a token means. Every existing theme stops conforming.
- **Minor:** adding a token marked † or ‡, or a manifest field.
- **Patch:** clarifications.

## 9. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-10-08 | First version, written from the reference implementation (spec audit §8.1). Waits on the owner's sign-off. |
| 1.0 (draft amended) | 2026-10-15 | Before sign-off, the code-highlighting tokens were renamed (the ten `--hljs-*` this spec required, and two more the engine read) to role names (`--syntax-keyword`, …; `built_in` → `builtin`, `literal` → `constant`, `title` → `entity`) and four optional roles were documented, because the engine stopped naming its highlighter (`engineering/decisions/2026-10-15-code-plugin.md`). The owner chose to amend the unsigned draft rather than version it. `lib/tokens/crosswalk.js` renames an old theme mechanically. |
| 1.0 (draft amended) | 2026-12-04 | The additive half of the token note's §8.2 core, on the owner's go of §9.8 (`engineering/decisions/2026-11-27-token-system-1-0.md`, T7): §4.1 names the core's eight jobs, requires `--chart-cat9` to `--chart-cat12` and both 5-step ramps with their inks (`--seq-N`, `--on-seq-N`, `--div-N`, `--on-div-N`, marked *), and cites the token registry. **Contrast becomes conformance; it was not part of 1.0.** §4.3 makes the two rules normative, with an error for a core color outside a root rule's own body; §7 says an unmeasured pair leaves conformance undetermined. New shared cases cover each. A self-contained theme written before this misses those 24 tokens. The names stay today's; the rename sweep (T6) renames them in this spec and the code together. |
| 1.0 (draft amended) | 2026-12-04 | The names, frozen (the token note's T6, `engineering/decisions/2026-11-27-token-system-1-0.md` §9.12): the category set takes its registry names, `--chart-catN` → `--cat-N`, `--cat-N-fill` → `--cat-N-pale`, `--cat-N-mark` → `--cat-N-edge`, `--cat-N-ink` → `--cat-N-text`, `--cat-on-fill` → `--on-cat-pale`, `--cat-on-mark` → `--on-cat-edge`. `--on-mark` splits: the new required `--on-cat` inks the category solids and the neutral, `--on-mark` keeps the status solids, and Rule 1 measures each on the solids it inks. The inverse surface's inks are named for it, `--surface-inverse` → `--bg-inverse`, `--on-dark-primary` → `--on-bg-inverse` (and its `-secondary`, `-ghost`, `-watermark` rungs) and `--on-inverse-muted` → `--on-bg-inverse-muted`, the two inks §4.1 lists as optional. A variant follows its role: `--X-vivid-mark` → `--X-mark-vivid`, `--warn-signal-mark` / `--fail-signal-mark` → `--warn-signal` / `--fail-signal`. `--chart-neutral-mark` → `--cat-neutral`, `--code-inline-fg` → `--code-inline`. Four registry rows that would fold two tokens wait on the owner (§4.1). Every earlier name is in `lib/tokens/crosswalk.js`, and `lattice lint --fix` rewrites a theme or a deck that uses one, and declares `--on-cat` beside a `--on-mark` where the file declares no `--on-cat`. A self-contained theme written before this misses `--on-cat` and every renamed token until it is migrated. |
| 1.0 (draft amended) | 2026-12-04 | The ramps, rebuilt (the token note's §9.12, on the owner's ruling): one sequence is the source for every magnitude chart, and **components choose a step; colors come only from theme tokens; no render-time color math** (§4.1). Both ramps grow from five steps to nine, ColorBrewer's ceiling for a classed scale: `--seq-1` … `--seq-9` and `--div-1` … `--div-9` with their inks, the diverging middle moving from step 3 to step 5. Four text tiers join them, `--seq-text-1` … `--seq-text-4`, the ramp's hue as words on the page, held to 4.5:1 on `--bg` by Rule 2. Retired with no successor: the heatmap's `--heatmap-step1..5` and their `-ink` pairs, the engine's `--seq-50` … `--seq-900` stops and their poles, and the ten `--scheme-dark-*` inputs (a theme writes its dark values inside `light-dark()`, §4.2); `--seq-500` → `--seq-text-1`. The status inks and edges take their registry names: `--X-on-mark` → `--on-X-mark`, `--X-edge-mark` → `--X-edge`, `--X-vivid-edge-mark` → `--X-vivid-edge` (pass, warn, fail, info, mute). The ramps lose their * (a reader paints them with no fallback, so a miss is an error); `lattice lint --fix` renames, and `dropped-token` names, every retired token. |
| 1.0 (draft amended) | 2026-12-04 | The ramps' "no data" and diverging rulings (the token note's §9.12): each ramp names its "no data" fill, `--seq-empty` (the land every theme has always painted, so no sequential pixel moves) and `--div-empty`, both required; the diverging middle `--div-5` is a value at the center and no longer the empty fill. A component never signals "no data" by color alone (§4.1). The diverging ends are two real hues, never a gray, at one chroma; mirrored steps stand apart, and a theme with no two hues builds the diverging ramp in lightness alone. §4.3 gains Rule 3: every ramp step stands 1.25:1 off its ramp's empty fill, and `--div-empty` 1.15:1 off `--bg` (`contrast-empty`). A theme written before this misses the two empty tokens. |
