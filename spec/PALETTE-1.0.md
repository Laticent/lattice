# The Lattice palette contract — spec 1.0

<!-- spec-parts
schema: palettes/theme.schema.json
reference: lib/palette/gate.js lib/palette/derive.js lib/tokens/contracts.js
tests: spec/conformance/palette/ tools/palette-conformance.js
-->

**Version:** 1.0 · **Status:** Draft, for the owner's ratification at Lattice 1.0 · **Date:** 2026-12-05 · **Owner:** @saden1 ·
**License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its shared test cases)

A **palette** is the set of colors a deck renders in. Lattice's layouts never name a color: every color
they paint is a CSS custom property, a **token**, such as `--accent` or `--cat-3-pale`. A palette
supplies the tokens, so one deck can be restyled by changing one line. This spec says what a
palette file holds, which tokens it declares, and what a reader refuses, so another tool
can write a palette Lattice renders, or render a deck in a Lattice palette.

The token names below change only with a version of this spec.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

## 1. The four parts

| Part | Where it lives |
|---|---|
| Document | this file |
| Schema | [`palettes/theme.schema.json`](../palettes/theme.schema.json), for the manifest (§5) |
| Reference implementation | `gateThemeCss` in `lib/palette/gate.js` (the token, contrast and safety checks); `deriveTheme` in `lib/palette/derive.js` (a full palette from ten colors); the token list, `REQUIRED_TOKENS` in the same file; the contrast floors, `lib/tokens/contracts.js` |
| Shared test cases | [`spec/conformance/palette/`](./conformance/palette/README.md) |

## 2. How a deck names a palette

A deck names its palette in front matter, `palette: indaco`. A name is lower-case letters, digits and
hyphens, starting with a letter (`^[a-z][a-z0-9-]*$`). A renderer MUST resolve the name to the one palette file
whose name it is (§3); how it stores its palettes is its own.

A renderer MUST render a name it does not know with the default palette, `cuoio`, and a linter SHOULD report it as a
warning. A renderer MUST NOT refuse a deck over its palette name (LFM 1.0 §4.2).

## 3. The palette file

A palette file is a CSS stylesheet, `<name>.css`: a palette's name is its file name without `.css`, and
nothing inside the file names it. It has two kinds of content.

1. **An import naming the palette it builds on, if it builds on one.** A **standalone** palette builds on no
   other palette and declares the full token set itself (§4.1). A **composing** palette builds on one other
   palette (a dark variant, or a derived palette) and imports it by its bare name, `@import 'indaco';`.
   Every import MUST be a quoted bare name and nothing else (§6). A writer SHOULD import at most one palette.
2. **Token declarations at the root**, in a rule whose selector is `:root`, `:where(:root)` or a
   repetition of `:root` (`:root:root`), or `:is(:root)`. A value MAY use `light-dark(<light>, <dark>)` to give the
   token two faces (§4.2).

A palette MAY also set `color-scheme` at the root. Anything else (a rule that paints an element
directly) is allowed, and a reader SHOULD report it: it reaches every slide of every deck the palette is applied to,
around the tokens.

## 4. The tokens

### 4.1 Which tokens a palette declares

**The core.** A palette picks the colors for eight jobs, each on a light and a dark face.

| Job | What the palette picks | Tokens |
|---|---|---|
| Surfaces | the page, the alternate page, the inverse surface, the border; optionally the inks on the inverse surface | `--bg` `--bg-alt` `--bg-inverse` `--border`; `--on-bg-inverse` `--on-bg-inverse-muted` (OPTIONAL) |
| Text | display, heading, body, secondary, label, muted | `--text-*` |
| Accent | the accent, the soft accent, the ink on each | `--accent` `--accent-soft` `--on-accent` `--on-accent-soft` |
| Status | pass, warn, fail, info, muted: each an ink on the page and a solid; pass, warn and fail also a pale background (a reader MUST take info's and muted's as their ink at 10% over the surface) | `--pass` … `--mute`, `--pass-mark` … `--mute-mark`, `--pass-bg` `--fail-bg` `--warn-bg` |
| Categories 1 to 12 | a **strong** color (a mark: a bar, a line, a box), a **pale** color (behind text only), and the ink on each | strong `--cat-N` under `--on-cat`; pale `--cat-N-pale` under `--on-cat-pale` |
| Sequential ramp | nine steps from near the page to deep, each a color and the ink on it; the "no data" fill; four text tiers, the ramp's hue as words on the page | `--seq-1` … `--seq-9`, `--on-seq-1` … `--on-seq-9`; `--seq-empty`; `--seq-text-1` … `--seq-text-4` |
| Diverging ramp | nine steps, two hues through a neutral middle (step 5), each a color and the ink on it; the "no data" fill; on a ramp with no two hues, the ink of the marks that show the side of zero | `--div-1` … `--div-9`, `--on-div-1` … `--on-div-9`; `--div-empty`; `--div-1-mark` … `--div-9-mark` (not step 5) |
| Code | the inline code ink, and the highlighting roles | `--code-inline`, `--syntax-*` |

A category also carries two more tiers: `--cat-N-edge`, a mark that stands off the page under `--on-cat-edge` (deep
under a light ink on the light face, light under a dark ink on the dark face), and `--cat-N-text`, the category's hue
as text on the page. §4.3 holds the strong and pale colors, the ramps and their "no data" fills to three contrast rules.

**The ramp.** The ramp is `--seq-N`, `--on-seq-N`, `--seq-empty` and `--seq-text-N` (with the diverging `--div-N`,
`--on-div-N` and `--div-empty`), and one rule governs it: **layouts choose a step; colors come only from palette tokens; no
render-time color math.** A chart that shows a magnitude MUST say which step a value is in and paint that step's
`--seq-N`, with `--on-seq-N` for any text on it. It MUST NOT mix, lighten or compute a color, in its code or in its
stylesheet, so every color a reader sees is one the palette chose and every ink on it is one the palette measured there.
A ramp has nine steps because nine is ColorBrewer's ceiling for a classed scale (Brewer and Harrower, 2003): past
nine, two neighboring classes stop reading as two. A chart can use fewer: a heatmap can class a matrix into five
and paint the odd steps (1, 3, 5, 7, 9), while a map classes a region's value into all nine. The diverging ramp's readers
are a signed heatmap and a signed map (`diverging`), which class a value around zero into all nine `--div-N` steps,
and a diverging bar chart, which paints `--div-2` below zero and `--div-8` above it; `--div-1` is the negative end and
`--div-9` the positive one. A chart finish that restyles
a ramp MUST map a step to a step. A ramp's steps SHOULD be evenly spaced in OKLab lightness, from near the page to deep on
the light face and mirrored on the dark face, in one hue. The diverging ramp's two ends SHOULD be two real hues of the
palette's own, never a gray, at one chroma so a gain and a loss read equally strong, and mirrored steps (1 and 9, 2 and 8,
3 and 7, 4 and 6) SHOULD stand apart. A palette with no two hues (a grayscale palette) SHOULD build the diverging ramp in
lightness alone, by distance from zero: the middle nearest the page and both ends deepest, so mirrored steps are the
same gray. Its side of zero is then drawn as marks, a minus on a shape below zero and a plus on one above it, wherever
nothing else says the sign (a shape that prints no number, a map region); a reader MUST draw them whole, inside the
shape, in `--div-N-mark`. Such a palette MUST declare `--div-N-mark` for every step but the middle, at 2:1 or more on its
step (§4.3, Rule 2); a palette with two hues SHOULD NOT, and a reader MUST NOT show marks where the token is unset.

**No data.** Each ramp names its "no data" fill: `--seq-empty` is what a map's land and a heatmap's empty cell paint
on a sequential chart, and `--div-empty` on a diverging one. It is not a data step: every step of a ramp stands off its
ramp's empty fill (§4.3, Rule 3), and the diverging middle `--div-5` is a value at the center, never the empty fill.
**A layout MUST NOT signal "no data" by color alone**: wherever it paints an empty fill it MUST also draw a mark that
is not a color, the same on every palette: for example, a dotted edge in `--muted-mark` around an empty heatmap cell or
a map region with no data.

**The token table.** The table below is the full list a standalone palette owes. The names in this section are frozen
at 1.0: a name changes only with a major version of this spec (§8).

A **standalone** palette MUST declare every token in the table below, except the ones marked †, which
a reader defaults. A reader MUST report a missing unmarked token as an error and a missing † token as a warning,
and MUST paint a missing † token's default, but the contrast the token was meant to guarantee is not checked against its surface.

A **composing** palette inherits the tokens of the palette it imports and MAY override any subset of them.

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
| Charts | `--cat-1` `--cat-2` `--cat-3` `--cat-4` `--cat-5` `--cat-6` `--cat-7` `--cat-8` `--cat-9` `--cat-10` `--cat-11` `--cat-12` `--cat-neutral` `--on-cat` |

† OPTIONAL: a reader that finds it missing MUST paint a default, `--on-accent-soft` the value of `--accent` and
`--accent-soft-body` the value of `--text-body`.

**The diverging marks are owed by a gray ramp alone.** `--div-1-mark` … `--div-4-mark` and `--div-6-mark` …
`--div-9-mark` are not in the table: a palette with no two hues MUST declare them (the ramp, above), and a palette with two
hues SHOULD NOT (above).

**Two inks on the inverse surface are OPTIONAL.** `--on-bg-inverse` is the text on `--bg-inverse` (a title or
divider panel), and `--on-bg-inverse-muted` the chrome on it (header, footer, page number). A reader that finds the
first missing MUST paint white at 92% opacity, and for the second MUST fall back to the dark face's `--text-muted`, so neither is
in the table above; a palette that declares one owns it.

**Status has two jobs, chart colors are SOLIDS, and each kind of solid carries one ink.** `--pass` `--warn` `--fail`
`--info` `--mute` are the status as INK on the slide: each clears 4.5:1 as text on `--bg` and `--bg-alt`.
`--pass-mark` … `--mute-mark` are the status as a FILL a label sits on, in the default `muted` intensity, and the
`-vivid` set is the `vivid` one (`color-intensity: vivid`; `--mute-mark` has none). Every chart fill, a status, one of
the twelve `--cat-N` or `--cat-neutral`, is DEEP by default: text on it is white. A renderer MUST draw text on a category solid or the neutral in
`--on-cat`, and text on a status solid in `--on-mark`. One value for both keeps two charts on one slide in one text color;
a palette MAY part them. §4.3 sets the floors every palette MUST meet: 4.5:1 for the ink and 3:1 for the fill against
`--bg`.
A status drawn as a line or as text MUST paint its ink, `--pass` … `--mute`, so it needs no token of its own.
`--warn-signal` and `--fail-signal` are the rings an at-risk or blocked shape
wears, at the opposite lightness to its fill: bright on a deep fill, clearing 3:1 against the fill on the light face
and against `--bg` on the dark face; deep on a bright fill, clearing 3:1 against the fill. A palette SHOULD meet these
ring floors; §4.3 does not measure them. A palette MAY make its chart
fills bright on a face, under a near-black `--on-cat` and `--on-mark` (still one ink per slide); its rings are then
deep. A palette built for a color-vision deficiency MUST keep its status fills apart for that condition.

The code-highlighting tokens name ROLES, not a highlighter's classes: a reader MUST map its highlighter's
classes onto them, so a palette MUST NOT name a highlighter. Four more roles are OPTIONAL:
`--syntax-parameter` (function parameters), `--syntax-markup` (tags, names and attributes in markup
languages), and the diff pair `--syntax-inserted` and `--syntax-deleted` (a diff's added and removed
lines). A reader that finds one missing MUST paint a value of its own. A palette MAY declare them.

A palette MAY declare tokens outside this table, for its own use (`--brand-*` operands that build
`--spectrum`, for instance). A reader MUST keep them: a token in the table can be built from one
that is not.

### 4.2 Light and dark

A palette can have a light face, a dark face, or both. A token written `light-dark(L, D)` resolves to
`L` or `D` by the slide's `color-scheme`, and a palette MUST write its dark values there, inside the pair. A **dark variant** palette imports its
base palette and pins `color-scheme: dark` at the root; it declares no tokens of its own.

### 4.3 The contrast rules

Declaring every token is the floor. A category color has two jobs, strong and pale, and each job has its own rule.
The ramps carry text the way a pale color does, so they take the second rule, and their "no data" fills take the
third.

Each rule MUST hold on every face. A reader MUST measure a token's value on that face (the `light-dark()` arm, with `var()`
followed) and compute the WCAG 2 contrast ratio. The floors are WCAG's: 4.5:1 for text and 3:1 for a graphical
object (WCAG 1.4.11).

1. **A strong color is a mark.** Each `--cat-N`, N from 1 to 12, MUST stand 3:1 or more against `--bg`, and
   `--on-cat` MUST read on it at 4.5:1 or more. So a renderer can draw it as a bar, a line or a box, with or without
   a label on it. The neutral is a strong color too: `--cat-neutral` MUST stand 3:1 or more against `--bg`, under
   `--on-cat` at 4.5:1 or more. So is every status solid, in both intensities: each of `--pass-mark` `--warn-mark`
   `--fail-mark` `--info-mark` `--mute-mark` and `--pass-mark-vivid` `--warn-mark-vivid` `--fail-mark-vivid`
   `--info-mark-vivid` MUST stand 3:1 or more against `--bg`, and the status solids carry the other ink: `--on-mark`
   MUST read at 4.5:1 or more on each.
2. **A pale color and a ramp step carry their ink.** `--on-cat-pale` MUST read at 4.5:1 or more on each
   `--cat-N-pale`, and each `--on-seq-N` and `--on-div-N` on its step, `--seq-N` and `--div-N`, all nine. A pale color
   has no floor against the page, so it is a background for text, and a renderer MUST NOT paint it as a mark on the page. A text tier is text: each
   `--seq-text-N` MUST read at 4.5:1 or more on `--bg`. So is a status ink: each of `--pass` `--warn` `--fail`
   `--info` `--mute` MUST read at 4.5:1 or more on `--bg` and on `--bg-alt`. A diverging mark is a texture, not
   text: each `--div-N-mark` a palette declares MUST stand 2:1 or more on its `--div-N`.
3. **A ramp step is not "no data".** Each `--seq-N` MUST stand 1.25:1 or more off `--seq-empty`, and each `--div-N`
   1.25:1 or more off `--div-empty`, all nine, so the faintest class never sits on the land. `--div-empty` MUST stand
   1.15:1 or more off `--bg`, so a reader finds the land the dotted edge marks. `--seq-empty` has no floor against
   the page.

Rules 1 and 2 are two because the jobs measure apart. Measured on the 33 shipped palettes, both modes (2026-12-04): every
strong color stands 3.14:1 or more off the page (onyx, dark face), while a brand palette's pale colors stand 1.10:1 to
3.83:1 off it, and 656 of their 672 readings fall short of a mark's 3:1.

A palette MUST declare its measured colors in a root rule's own body. A reader MUST report as an error a token a rule of
this section measures that is declared anywhere else: inside
an at-rule (such as `@media`, `@supports`, `@layer` or `@scope`), in a rule nested in `:root`, or under any other
selector (`body`, `html`, `*`, `:root:not(…)`). A browser can apply it there, and a reader measuring the root cannot.

A reader MUST check every pair a palette declares a token of. A standalone palette declares them all. A reader MUST measure
a composing palette that overrides one token of a pair against the token it inherits from the palette it imports, since overriding
`--on-cat` alone can break 12 pairs on each face. A pair a composing palette declares none of belongs to the palette it imports, and is
checked there. A value a reader cannot measure (a see-through color, an `oklch()` outside sRGB, a `color-mix()`, or a
chain that leaves the palette or runs past 8 steps), and a pair whose imported palette is out of reach, leave that pair
**unmeasured**: a reader MUST NOT report it as passed (§7).

*Informative.* The reference implementation measures hex, `rgb()`, `hsl()`, the named colors and `oklch()`, and reports a miss as
`contrast-strong`, `contrast-ink` or `contrast-empty`, a measured token inside an at-rule as `contrast-conditional`, one under
another selector or in a nested rule as `contrast-scoped`, and an unmeasured pair as `contrast-unmeasured`.

The other two category tiers SHOULD meet their own contract: `--cat-N-edge` stands 3:1 off `--bg` under `--on-cat-edge`
at 4.5:1, and `--cat-N-text` reads at 4.5:1 on `--bg` and `--bg-alt`.

## 5. The manifest

A palette MAY carry a manifest, `<name>.manifest.json`, beside its CSS. The manifest says what the CSS cannot: the palette's
role, its family, which faces it has and where a picker lists it. It MUST NOT carry token names or
values; those live in the CSS only. The schema is [`palettes/theme.schema.json`](../palettes/theme.schema.json).

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | The palette's name, equal to its file name. |
| `role` | yes | `base` (a standalone palette), `variant-dark` (imports a base palette and pins dark) or `derived-variant` (imports a palette and overrides some tokens). |
| `extends` | unless `base` | The palette it imports. |
| `family` | yes | `brand` or `a11y` (built for a color-vision deficiency). |
| `modes` | yes | The faces it has: `light`, `dark` or both. |
| `cvd` | no | The color-vision deficiency an `a11y` palette is built for. |

A manifest MAY carry other fields the schema lists (a picker's group and order, a swatch, a note, a package writer's
type and format); a reader MAY ignore them.

## 6. What a reader refuses

A palette is a file from anyone, and a stylesheet can fetch, so a reader MUST refuse:

- an `@import` that is not a quoted bare name of a palette the reader holds: `@import url(…)`, a path,
  a URL, an unquoted target, a name it does not know, the palette's own name, or an import with a
  `layer()`, `supports()` or media tail. A reader MAY also accept the bare name of a base stylesheet it
  provides itself; that import names no palette, so the palette stays standalone;
- a `url()`, `image()`, `image-set()` or `src()` target that is not an inline `data:` URI or a `#fragment`, and
  an address held in a custom property for one of them to fetch, because a remote fetch can carry deck content out;
- `expression(…)`, `-moz-binding`, and a `javascript:` or `vbscript:` URL;
- a `url(`, `image-set(` or `@import` that the text spells where CSS does not read one (in a comment or a string),
  or one CSS reads that the text does not plainly spell, since readers would disagree on what it fetches;
- nesting past 32 levels of `(` or `{`, which a reader cannot check.

A reader MUST NOT show any part of a palette that has one of these. *Informative.* The reference implementation reports
them as `theme-import`, `css-url-remote` and `css-var-address`, `css-expression`, `css-binding` and `css-scheme`,
`css-count`, and `css-depth`, and marks them **blocking**.

## 7. Conformance

A palette file is **conformant** when it has no finding §6 refuses; if it is standalone, declares every unmarked token in §4.1; and meets the three rules of §4.3 on every pair it declares a token of, with every measured token in a root rule's own body. A pair a reader cannot measure leaves
conformance **undetermined**: the reference implementation still reports `ok`, because no error was found, but `ok`
does not certify that pair. The SHOULDs in this spec are advice, not conformance. A **reader**
is conformant when it resolves the tokens a conformant palette declares, keeps the tokens it does
not know, and refuses what §6 lists.

The shared test cases pair a palette file with what the checks conclude: `ok`, `blocked` and the
missing tokens are the contract. Each rule of §4.3 has a case that fails it. The cases also name the reference implementation's finding IDs
(`errors`, `warnings`); a reader whose findings are named differently MAY skip those two
and check only the contract fields.

## 8. Versioning

- **Major:** renaming or removing a token, adding a token §4.1 requires of a standalone palette, or
  changing what a token means. An existing palette can stop conforming.
- **Minor:** adding an optional token (†), or a manifest field.
- **Patch:** clarifications.

## 9. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-05 | First published version. |
| 1.0 | 2026-12-20 | Renamed from the palette contract before it is published: a palette is the colors; a palette is now the whole look (LFM 1.0 §4.2). Meaning unchanged. Record: `engineering/decisions/2026-12-16-vocabulary-rename.md`. |
