---
status: proposed
summary: >
  The Studio already ships a code editor — CodeMirror 6 (`CodeField`), and the
  layout faculty already gives you CSS + skeleton + a Fields ⇄ manifest-JSON
  toggle. What palette and finish lack is not an editor but a decision about which
  artifact is the MODEL: their CSS is generated, so hand-editing it forks away
  from the pickers that generated it. The rule adopted here — be isomorphic where
  the two representations can round-trip, and validate where they can't — splits
  the three faculties three ways. A first draft claimed palette CSS ⇄ a flat token
  map was already isomorphic; the adversarial trio refuted that against the
  shipped corpus, so the palette model is specified here as a total, ordered,
  selector-aware declaration record, and `serializeTheme` needs producer changes
  before any of it works.
tags: [studio, authoring, palette, finish, layout, css, validation]
---

# Hand-editing a generated asset (2026-08-25)

## Correction, on implementing the first slice (2026-08-25, #1841)

Five figures below were taken against a tree that had already moved, and one of
them specifies a producer change **the tree now rejects**. The parser and its
round-trip test were built against the measurements, not against this note, and
these are what the corpus actually says. Everything else here held.

| This note says | Measured | Where |
|---|---|---|
| `serializeTheme` needs a **`:root:root` status-trio mirror** | **Dead — and now a gate failure.** #1826 landed after this note and retired the duplicates; `checkStatusTrioParity` no longer exists. Its replacement `checkPackedRootReach` fails a custom property declared at BOTH `:root` and `:root:root`: **3 errors per palette with the mirror, 0 without.** One producer change, not two | `tools/check-ownership.js:1523`, `2026-08-24-status-trio-single-root.md` |
| Precondition 5 — Studio palettes "could not be graduated without failing `build:check`" | **False now.** A generated palette runs `checkPackedRootReach` clean. Plain `:root` is exactly right post-#1527 | measured on `serializeTheme` output |
| **47** distinct non-contract custom properties | **48** | `themeRecordView` over `palettes/` |
| **15 of 32** declare one inside a root block | **19 of 32** — all at plain `:root`. The four `a11y-*` variants were missed; they carry `--hljs-params` / `--hljs-tag` | ” |
| `@import` is the whole token content of **18 of 32** | **13 of 32** — the `*-dark` wrappers only. 18 is `32 importers − 14 self-contained`, and that subtraction double-counts: the four `a11y-*` variants both import *and* declare 19 tokens of their own | ” |

The validation-ladder row for `checkStatusTrioParity` is therefore struck — the
pairing rule it named no longer exists, and the invariant that replaced it says
the opposite.

## Second correction, on building the gate (2026-08-25, #1841)

Three more figures, and one thing the note asserts that turned out to be *true
for the wrong reason*.

| This note says | Measured | Where |
|---|---|---|
| `gateCss`'s `no-hex` fires **118–200** times on each of the 19 palettes | **22–194.** The four `a11y-*` variants sit at 22 (they declare only a status trio); `carbone` at 147 is the lowest real palette, `cuoio` at 194 the highest | `findHexLiterals` over `palettes/` |
| `scope` fires **6–39** times each | **1–41**, and only after fixing the walker — see the row below | `findUnscopedSelectors` over `palettes/` |
| — (not claimed) | **`findUnscopedSelectors` was returning 0 findings for the four `a11y-*` variants**, i.e. it was not measuring what the note reported. `eachRule` never reset its selector chunk at a `;`, so a `;`-terminated top-level at-rule stayed glued to the rule after it: `@import 'a11y-base';\n:root {…}` read as ONE head starting with `@` and was discarded, selector and all. Exactly one rule after every such at-rule was invisible. Fixed in this change, along with the `partScoped` blindness the fix exposed (a `.name` spelled inside a quoted attribute value was reading as scoping) | `lib/layout/gate.js` |
| — (not claimed) | **`--on-accent-soft` and `--accent-soft-body` are declared by ZERO of the 14 self-contained palettes.** They are in `REQUIRED_TOKENS` because `deriveTheme` solves them for contrast, but `lib/base/base.tokens.css:682-683` defaults both — so a `REQUIRED_TOKENS` conformance rung run as an error fails two thirds of the catalog for writing correct CSS. They warn instead, off an enumerated allowlist the test re-derives from the corpus | `themeRecordView` over `palettes/` |

Confirmed unchanged: all 32 rejected by `gateCss`; exactly **3** files carry
non-root rules (`a11y-base`, `concrete`, `onyx`). *(The note's "the 13 `*-dark`
wrappers are rejected by `css-import` alone" was true only because of the walker
bug above: with it fixed they carry one `scope` finding each, for their one
`:root` block. The claim it was standing on — that no `gateCss` rule is reusable
as-is for a palette — is unaffected and in fact stronger.)*

### What the gate found in the gate it was built on

Three defects in `lib/layout/gate.js`, all fixed in the same change because the
palette gate composes on them. Each was found by building the rung, not by
reviewing the file:

1. **The comment strip was a live bypass.** Every scanner there blanked comments
   with `replace(/\/\*[\s\S]*?\*\//g, …)` — the exact naive regex
   `lib/core/css-comments.mjs` was written to abolish, whose docblock lists four
   consumers bitten by it and never listed this one. Comments and strings are not
   independent layers, so a `content: "/*"` string pairs with the next real closer
   and blanks everything between. Measured: `gateCss` returned **zero findings**
   over CSS carrying both a remote `@import` beacon and a remote `url()` exfil.
   The scanners moved to `lib/core/css-scan.js` and onto the canonical walk.
2. **`eachRule` swallowed the rule after any `;`-terminated at-rule** (above), and
   the quote tracking that fixed it introduced a **worse** hole until escapes were
   handled too: `.a\'b` is a legal class name, read as a string opener it runs the
   walk to end of input, and `findUnscopedSelectors` returns nothing for the rest
   of the sheet. Driven through real Chromium, which applied the unscoped rule.
3. **`partScoped` counted a `.name` inside a quoted attribute value as scoping.**
   `ul[data-state="} section.x "]` scopes nothing and claimed to scope to `.x`.

The palette gate's own first cut then reproduced the class one level up: it judged
a **decoded** import target against a **re-derived** name grammar, so
`@import '\61 rdesia'` and `@IMPORT 'ardesia'` both passed while the engine
resolver — raw bytes, case-sensitive — left them in the sheet for `hoistImports`
to lift into position 0. The rule that came out of it is worth stating once:
**detect with the semantics of the thing that will EXECUTE the CSS, judge with the
semantics of the thing that will CONSUME it.** Those are different parsers and a
gate that uses one reading for both is wrong in one direction or the other.

### The engine hoists what it cannot resolve — FIXED (2026-08-25)

The root cause under all of the import findings is in the engine, not the gate:
`ThemeStore.resolveThemeImports` leaves an unknown or cyclic theme-name import
**in place**, and `composeCss`'s `hoistImports` then lifts every surviving quoted
import to the TOP of the composed sheet — where CSS resolves it as a relative URL
and fetches it. The gate closes this for the Studio path. It does not close it for
the other producers the design note already lists as ungated (a `.zip` import, a
shared payload), and the honest fix is for `hoistImports` to DROP a quoted
theme-name import that no longer resolves rather than promote it to first
position.

**That fix has now landed** (`lib/engine/css.js`, `hoistImports`), so it closes
for every producer rather than for the Studio alone. Two things about it are worth
keeping:

- **The reproduction, confirmed before the fix.** A palette carrying
  `@import 'ghost-theme';` composed to a sheet whose literal first line was
  `@import 'ghost-theme';`. Pinned in `test/unit/engine/hoist-dangling-import.test.js`,
  which fails 7 of its 11 cases against the pre-fix engine.
- **The judgment DECODES, and that arm is the sharp one.** The engine resolver
  matches raw bytes case-sensitively, so `@import '\61 rdesia'` survives resolution
  even though `ardesia` is registered — and the browser, which decodes, then
  fetches `./ardesia`. Reading the target the resolver's way here would have
  re-opened exactly the hole `lib/palette/gate.js` closed, one layer down. This is
  the same "detect with the semantics of the thing that will EXECUTE the CSS,
  judge with the semantics of the thing that will CONSUME it" rule as the second
  correction above, applied in the direction where the hoist is what hands the
  browser its bytes.
- **And "the browser's reading" is THREE normalizations, not one.** The first cut
  decoded escapes and stopped, which an independent checker showed is a bypass one
  keystroke wide: `@import 'ghost ';` — a single trailing space — was still hoisted
  to position 0 and still fetched as `/ghost` by a real Chromium. A CSS string also
  loses a `\`+newline line continuation during tokenization (css-syntax-3 §4.3.4 —
  `decodeCssEscapes` deliberately leaves it, and its docblock's "as CSS leaves it" is
  true *outside* a string and false inside one, which is the only context this runs
  in), and the URL resolver strips surrounding whitespace. Leading space, trailing
  tab and a trailing `\a` were all measured hoisting too. The rule generalizes: when
  you judge by a consumer's semantics, you owe **all** of that consumer's
  normalizations, and knowing one of them is not knowing them.
- **The decode is bounded.** `decodeCssEscapesMapped` builds a decoded copy *and* a
  per-character index map, so an unbounded call on a multi-megabyte quoted target
  cost 651 ms and 141 MB — on a path the live preview re-runs per keystroke.
  `lib/core/css-scan.js` caps the same class of input at `MAX_IMPORT_STATEMENT`;
  calling its decoder primitive directly walked around that cap. A target longer
  than a palette name is not one, so it hoists without being decoded (5.5 ms).

Scope stayed narrow on purpose: it drops a dangling NAME and does not judge a real
URL. `@import url(…)` and quoted paths hoist exactly as before, because a palette
author may legitimately want one and the engine is not the security boundary for
it — `lib/palette/gate.js` is, and it rejects both outright for hand-edited palette
CSS. Measured: all 32 shipped palettes compose byte-identically across the change
(SHA-256 over `cssFor(name, size)` for every palette at two sizes).

## The ask

> "Whether we want direct css editing for themes, css and manifest for
> components, css editing for finish … we should allow power users to do hand
> editing. I don't think our current design is suited for that. We have a rich
> point and click editor with preview today but we are missing a code editor."

Half of that premise is already false, and the half that is true is not an
editor problem.

## What already ships

`docs/src/components/studio/CodeField.tsx` is a CodeMirror 6 field — syntax
highlighting, line numbers, `css` / `markdown` / `json` languages, optional
schema-aware autocomplete, and a `<textarea>` fallback under jsdom. It shares
the deck editor's visual palette (`editor-theme.ts`).

The **layout** faculty already uses it three times over:

| Surface | Where | Language |
|---|---|---|
| Layout CSS | `LayoutStudio.tsx:94` | `css` |
| Skeleton | `LayoutStudio.tsx:98` | `markdown` |
| Manifest JSON | `Fabricate.tsx:984` | `json`, with `manifestJsonCompletion` |

The manifest surface is already a **Fields ⇄ JSON toggle** over one model, and
its own copy says so: *"Edit the raw manifest — the Fields view stays in sync,
completion suggests valid values. The gate validates it live."* Findings from
`gateCss` render live beside the editor, and a CSS exfil finding **pauses** the
CSS out of the preview frame — the decision is commented at
`LayoutStudio.tsx:82-87` and the mechanism is one line, `extraCss={cssBlocked ?
'' : css}` at `LayoutStudio.tsx:126`.

So the layout faculty is already the thing being asked for. Palette and finish
have no code surface at all.

## Why palette and finish are not just "add a `CodeField`"

The axis that matters is **whether the code IS the model or an OUTPUT of it.**

| Faculty | The model | The CSS | Inverse |
|---|---|---|---|
| **Layout** | the CSS + skeleton + manifest, authored directly | authored | not needed — the code *is* the model |
| **Palette** | 10 essentials + per-token `overrides` + a `rampStrategy` | `serializeTheme(deriveTheme(…))` — **107 declarations / 153 lines** | **none exists** |
| **Finish** | a `FinishRecipe` object | `generateFinishCss(slug, recipe)` | **none exists** |

*(A hand-authored palette runs larger — `onyx.css` is 167 custom properties
across 453 lines. The generated figure is the one that matters here.)*

Drop a `CodeField` over a generated stylesheet and you have built a fork: the
author edits the CSS, then changes something in the faculty, the model
regenerates, and the edit is gone with no warning. That is the actual design
problem, and it is why "add a code editor" is the wrong shape of answer for two
of the three.

**The fork window is a keystroke, not a picker move.** `Fabricate.tsx:270-282`
recomputes `deriveTheme → applyOverrides → serializeTheme` in a `useMemo` keyed
on `[core, overrides, themeName, themeDesc, rampStrategy]`, commented "REAL,
every render." Two of those are free-text fields. Typing one character into the
*description* regenerates the CSS. So the hand-edited model must **become** that
memo's source, not sit beside it.

## The rule

> Be **idiomatic and isomorphic** where we can be, and **leverage validation**
> where we can't.

*Isomorphic* here means the strict thing: two representations of the same model,
convertible both ways without loss, so editing either is editing the model. The
manifest's Fields ⇄ JSON toggle is the existing proof that we already know how to
build one; the point is to find where else the property genuinely holds instead
of assuming it everywhere.

Where it doesn't hold, we do not fake it with a lossy round-trip. We keep the
one-way generation honest and put a validator on the hand-written side.

Applied to the three faculties, the rule does not give one answer — it gives
three, and each is a measurement, not a preference.

## Palette — the model is a total, ordered, selector-aware declaration record

**A first draft of this note claimed palette CSS ⇄ a flat token map was already
isomorphic, and that no producer change was needed. Both were wrong.** The
adversarial trio (HARD RULE #25) refuted it against the shipped corpus; the
measurements are below, because they are what constrains the design.

### Why the flat map fails

`serializeTheme` is a **projection onto 107 names, not a bijection.** `rootBlock`
(`lib/palette/serialize.js:74-79`) walks a fixed name list — the `REQUIRED_TOKENS`
sections at `serialize.js:112-120` — so any key outside that list is never
visited. `parse` then `serialize` silently deletes it.

Measured over `palettes/`:

| | |
|---|---|
| `REQUIRED_TOKENS` names (what the emitter can write) | **107** |
| distinct custom properties in `palettes/` outside that list | ~~47~~ → **48** |
| palettes declaring ≥1 of them | **19 of 32** |
| palettes declaring ≥1 *inside a root block* (what a parser eats) | ~~15~~ → **19 of 32** |

The dropped names are not decoration: `--chart-catN-ink` ×8, the `--diagram-*`
state family, `--cat-N-texture` ×12 (the categorical texture channel,
`engineering/textures.md`), `--hljs-params` / `--hljs-tag`, `--seq-500`.

**And the failure cascades.** `palettes/indaco.css:173` declares

```css
--spectrum: linear-gradient(90deg, var(--brand-canvas) 0%,
                            var(--brand-bright) 55%, var(--brand-alt) 100%);
```

`--spectrum` is in the contract and survives. All three operands are outside it
and are dropped. `--spectrum` then resolves to the guaranteed-invalid value, and
because it is read bare inside `background:` / `border-image-source:` shorthands
(`lib/base/base.elements.css:73`, `base.modifiers.css:477`,
`base.variants.css:160`), the whole declaration is invalidated at computed-value
time. That is precisely the failure
`engineering/decisions/2026-08-10-no-safe-default-token-contract.md` records: *a
missing `--spectrum` invalidates the whole `background:` shorthand it rides in,
so a divider slide rendered white-on-white, 1.0:1.* The naive inverse reproduces
this repo's own worst shipped palette bug.

### Why "root-ish → the map" fails twice more

**`:root:root` is a protocol, not a specificity curiosity.** A flat map has one
slot per name and cannot hold "this value, at two selectors." *(The example this
paragraph used — the status trio declared twice — is gone: #1826 retired the
duplicates and `checkPackedRootReach` now fails them, so `checkStatusTrioParity`
no longer exists. The argument survives on a narrower case that still ships:
`palettes/a11y-base.css:89` pins `color-scheme` at `:root:root` as well as `:root`.
The record is keyed by (selector, name) so the shape is representable at all.)*

**`color-scheme` is not a token.** It appears under a root selector in **28 of 32**
palettes. `palettes/ardesia-dark.css` is, in its entirety:

```css
@import 'ardesia';

:root { color-scheme: dark; }
```

Under "declarations under a root-ish selector → the token map", `color-scheme:
dark` enters the map, is not a `REQUIRED_TOKEN`, is dropped on the way out, and
`serializeTheme` hard-codes `:where(:root) { color-scheme: light; }` in its
place. **Open a dark palette in the CSS view, save, and it is a light palette.**

**`@import` carries inheritance.** It appears in **32 of 32** palettes, and in
~~18~~ **13 of 32** it is the palette's entire token content — the `*-dark`
wrappers. *(The `a11y-*` variants were counted here and should not have been:
they import `a11y-base` AND declare 19 tokens of their own, the status trio moved
off the red-green axis being the one thing that differs per CVD type.)* A parser
that files at-rules under "everything else"
loses `@import 'ardesia'` outright, and the conformance rung then reports ~106
phantom missing tokens as errors against a file that is correct.

### The model this implies

**Four buckets, not two**, and a record rather than a map:

1. **custom properties under a root-ish selector** → the declaration record,
   keyed by **(selector, name)** so `:root` and `:root:root` stay distinct, in
   source order, **including names outside `REQUIRED_TOKENS`**;
2. **non-custom-property declarations under a root-ish selector** (`color-scheme`)
   → their own slot, never the token record;
3. **at-rules** (`@import`) → their own slot, preserved and understood;
4. **non-root rules** → the verbatim tail, round-tripped untouched.

`REQUIRED_TOKENS` is the **validator** and never the **emitter**. `serializeTheme`
needs an **extras emitter** for unrecognized names before any of this works.
*(This paragraph called for a second producer change, a `:root:root` mirror for
the status trio. See the correction at the top: #1826 landed after this note and
made that mirror a gate failure. The extras block is additive, so a palette
carrying no extras keeps its exact byte layout.)*

The tail (bucket 4) remains the escape hatch for a rule the token model can't
express — found by parsing rather than bolted on as a separate "custom CSS" box.

### What is genuinely lossy, and the demotion

`essentials` + `rampStrategy` do not round-trip, and the resolution is to stop
calling them the model. They are a **generator**: ten colors and a strategy that
*produce* a declaration record. The record is the model; the pickers seed and
nudge it; the CSS view edits it directly.

This is closer to writing down what the code already does than the first draft
realized. `Fabricate.tsx:470` — the only production caller of `saveStudioTheme` —
passes `{name, label, essentials, css}` and **never passes `overrides` or
`rampStrategy`**, though `saveStudioTheme` (`theme-library.ts:81`) and
`themeAsset` (`serialize.js:143`) both accept them and the latter's docblock
promises a saved palette reloads as itself. `asset-bundle.ts`'s `ThemeItem` has no
field for them at all. What every consumer actually renders is `text`
(`StudioShell.tsx` `extraTheme = {name, css}`). Essentials are already advisory.

Two consequences the design owes:

- **Four surfaces read `essentials` back** and start lying after a hand edit: the
  Library card's swatch row (`Library.tsx:99-103` — it *is*
  `Object.values(essentials)`), the palette picker dot (`StudioShell.tsx:1804`,
  `:3169`), `StudioDrawer.tsx:439`, and the `lattice-asset/1` zip manifest. Derive
  those from the record's `--accent`, and decide whether the zip's `essentials`
  field becomes advisory or deprecated — that is a compatibility surface.
- **The AI path is a silent overwrite.** `architect.ts:510-551` returns
  `{essentials, rampStrategy, tokens}` and `Fabricate.tsx:313-343` `runDescribe`
  sets core + ramp and clears overrides. Running "describe a look" on a
  hand-edited palette destroys the record exactly as "re-derive from essentials"
  would, but reached from a text box rather than a button that announces itself.
  Both need the same explicit-overwrite affordance. The same shape applies to the
  layout faculty's `runDescribeComponent`.

## Layout — nothing to reconcile

The CSS is arbitrary by design; the author owns it. The model here is *edit the
CSS, preview the result*, which is exactly what ships. The isomorphism that
applies is the one already built: Fields ⇄ manifest JSON.

What the layout path contributes to this note is the **validation** half of
the rule, already working: `gateCss` (`lib/layout/gate.js:461`) runs `no-hex`,
selector `scope`, `findCssExfil`, `no-margin` (HARD RULE #20) and `fs-token`
(HARD RULE #4) live against the editor.

**The trap for whoever implements this: no `gateCss` rule is reusable as-is for a
palette.** Measured: `gateCss` rejects **all 32** shipped palettes, but not for one
reason. For the 19 full palettes it is `no-hex` (118–200 findings each) and
`scope` (6–39 each) — a palette *is* hex literals at `:root`. For the 13 `*-dark`
wrappers neither rule fires; they are rejected by `css-import` alone. Compose the
palette gate from the individual `find*` primitives (all exported from
`lib/layout/gate.js`) — never by calling `gateCss`.

## Finish — recipe ⇄ JSON is isomorphic; recipe → CSS is not

`generateFinishCss` (`finish-generate.ts:653`) emits three blocks — the rich
screen face, an `@media print` opaque mirror, and a `.lattice-exporting` opaque
mirror — and each is a slot list, so the output *looks* token-shaped. It isn't
reversible:

- The opaque mirrors are emitted twice from **one** `opaqueBody` specifically so
  they cannot drift; a hand edit to one is a fork with no representation in the
  recipe.
- A wash `type` swap is a whole different slot set, which is exactly why a deck's
  `finish-override:` overrides by **regenerating the finish** rather than by
  racing a rival custom property (`mergeFinishOverride`).
- `spotlightMask` turns `{x, y, radius}` into `radial-gradient(…)` strings at two
  feather profiles. *(This is the weakest of the three arguments — the values are
  `toFixed(0)` integers `coerceRecipe` already clamps, so that string is
  parseable. The two above carry the section.)*

So the finish's isomorphic pair is **Fields ⇄ recipe JSON**, not Fields ⇄ CSS.
The generated CSS gets a **read-only** view with copy/export: the export path
reads the recipe (`--fin-*` slots, the opaque mirrors), so hand-edited
finish CSS detaches from the artifact the PDF and PPTX actually render.

`coerceRecipe(input: unknown)` (`finish-generate.ts:218`) is the validator — with
two caveats that must not be discovered at implementation time. It **normalizes
silently and reports nothing**, so "tell the author what was clamped" needs a
second return channel that does not exist today. And it is a normalizer rather
than a validator in exactly one field: `mark.glyph` (`:244`) is stored raw. That
is inert only because `sanitizeGlyph` (`:93-102`) strips `["'\\<>{};]` and
truncates at *emit* time — the guard is downstream, not in the "validator".

**Open question, deliberately not settled here:** the recipe is a closed
vocabulary — every axis is an enum or a clamped range — so a JSON view lets an
author type `wash.type: "sparkle"`, get `"none"` back, and read a diff about it.
That may be a worse experience than the picker for someone who by construction
cannot express anything new. The read-only CSS view is cheap and honest and
should ship; the Fields ⇄ JSON view should wait for a user who wants it.

**SHIPPED (2026-08-25).** The read-only view is in, under the live specimen in the
centre column, and the Fields ⇄ JSON view is still waiting for that user. Three
notes from building it:

- **It renders the SLUG form, not the preview form.** `FinishStudio` already
  generated CSS twice — `generateFinishCss(PREVIEW_SLUG, recipe)` for the specimen
  and `generateFinishCss(slug, recipe)` inside both `exportCss` and `save`. The view
  reads the second, because the question an author is asking it is "what will Save
  write", and answering with the preview's selector would be a quietly different
  file.
- **`CodeField` grew a `readOnly` mode rather than the Studio growing a second code
  surface** (HARD RULE #15). It sets BOTH `EditorState.readOnly` and
  `EditorView.editable`: the first alone leaves a field that takes focus, shows a
  caret and silently eats every keystroke, which reads as broken rather than as
  read-only. The e2e asserts `contenteditable="false"` and that typing changes
  nothing, which is a claim only a real browser can carry — under jsdom `CodeField`
  renders its `<textarea>` fallback and neither switch is exercised.
- **The reasoning is restated at the call site**, not just cited. Someone reading
  `FinishStudio.tsx` and wondering why this one view is not editable when the palette
  faculty's is should not have to find this note to learn that the answer is a
  property of the artifact.

## Templates

Every code surface opens on a **template**, never an empty box:

- **Palette** — every `REQUIRED_TOKENS` name present in `serializeTheme`'s section
  order, at plain `:root` and nowhere else, so the template is a palette that would
  pass `checkPackedRootReach` if it were graduated to `palettes/`. *(This called for
  a `:root:root` mirror; adding one is what would now fail the gate — see the
  correction at the top.)*
- **Layout** — ships already (`STARTER_CSS` / `STARTER_SKELETON` /
  `STARTER_META`).
- **Finish** — `coerceRecipe(DEFAULT_RECIPE)`, not `DEFAULT_RECIPE`: coercion adds
  `wash.x/y/spread` and `mark.x/y/scale/angle`, so the raw constant mutates on the
  author's first keystroke. Seed with the coerced form and the template *is* the
  model.

The template is also what makes the validator teachable: "this token is missing"
is only fair if the author was handed the full list to begin with.

## The validation ladder

| Surface | Validates against | Blocking? |
|---|---|---|
| Palette CSS | `REQUIRED_TOKENS` conformance — **only for a self-contained palette**; a palette composing via `@import` inherits and must not be indicted | error |
| Palette CSS | `auditBoth` AA in both modes — **with the blindness below surfaced** | warning |
| Palette CSS | `findCssExfil` **minus `css-import`**, plus the theme-import allowlist below | **blocking** — pause the CSS out of the preview, the `LayoutStudio.tsx:126` pattern |
| Palette CSS | ~~`checkStatusTrioParity`'s pairing rule~~ — **struck**; the gate is retired. Its replacement `checkPackedRootReach` inverts it: a custom property above plain `:root` is dead weight or inert | error |
| Layout CSS | `gateCss` — unchanged | error / warning as today |
| Finish JSON | `coerceRecipe` + a clamp/drop report | normalizes; report what changed |
| Any CSS → preview frame | `sanitizeStyleText` (HARD RULE #22) | neutralizes `</style`; it is **not** a CSS sanitizer and blocks nothing on its own |

### The `@import` allowlist is a security decision, not a convenience

`CSS_EXFIL_RULES[0]` (`lib/layout/gate.js:69`) bans `@import` unconditionally, and
`findCssExfil(serializeTheme(deriveTheme(…)))` returns `css-import` at line 14 —
**the palette template trips the blocking rung.** The obvious fix is to drop the
rule for palettes. That opens a live channel: `hoistImports`
(`lib/engine/css.js:216-233`) *deliberately* hoists `@import url(…)` to the top of
the composed sheet so it survives the "@import must be first" rule, and
`prunePlayerCss` (`lib/export/player-prune.js:129`) always keeps `@import` into a
downloaded player.

What makes a hoisted remote import inert today is that palette CSS is never first
in the `<style>` — `single-slide-render.ts:611-635` and `deck-preview.js:325`
both prepend rules — so CSS ignores the import. That is an **accident of
concatenation order**, gated by nothing, one refactor from being false, in a
frame holding the user's BYOK key (HARD RULE #24).

So the palette gate allows **a bare quoted import of a registered palette name**
(the `THEME_IMPORT_RE` / `THEME_NAME_IMPORT_RE` grammar at `lib/engine/css.js:51`,
`lib/engine/themes.js:45`) and **rejects `@import url(…)` and any other target
outright**. Write it as an allowlist, not a relaxation.

### `auditBoth` fails open on non-hex color

`isHex` (`lib/palette/contrast.js:51`) is `#rgb` / `#rrggbb` only. A non-hex
operand yields `status: 'skipped'`, and `auditVars`'s verdict counts `skipped` as
neither failure nor missing. Measured: a 107-token map of `oklch(50% 0.1 250)`
returns **`ok: true`**. The pickers only ever emit hex, so this was never
load-bearing — but hand-editing is exactly where `oklch()` / `color-mix()` /
`rgb()` / `#RRGGBBAA` arrive. Either normalize parsed values to hex before
auditing, or surface `skipped` as a first-class "could not be checked" finding.
Silently reporting a clean bill of health on an unreadable palette is the one
outcome not available.

### A css-tree parser would be an ungated re-wrap sink

If the parser uses css-tree (already a dependency via `player-prune.js`), it
becomes a HARD RULE #22 third-arm sink: any CSS serializer normalizes `<\/style`
back into a live terminator, and `palettes/a11y-base.css:234-241` is exactly the
`content: "…"` shape that carries it. `checkCssTreeRewrapSinks`
(`tools/check-ownership.js:5583`) discovers sinks by matching
`prunePlayer(Css|FontFaces)\s*\(`, so a new `csstree.generate()` site matches
nothing and the gate stays green. The parser owes `sanitizeStyleText` at the
re-wrap **and** an entry in that gate's discovery. css-tree also drops comments by
default, which would eat the palette header and the a11y docblocks.

## Preconditions — things that must be true before this is buildable

These are pre-existing and off-path for this note's own diff (HARD RULE #18 says
log them), but the design rests on them:

1. **`overrides` / `rampStrategy` are never persisted by any production caller**
   (`Fabricate.tsx:470`, `Library.tsx:295`, `workspace-backup.ts:129` all omit
   them; only a unit test passes them). So no palette in any user's library today
   can be faithfully re-derived, and "re-derive from essentials" is a destructive
   button on records that cannot honor it.
2. **The zip format cannot carry them** — `ThemeItem` / `ParsedTheme`
   (`asset-bundle.ts:28,39`) are `{kind, name, label, essentials, css}`. Export →
   import is lossy by type.
3. **Asset history is not in the workspace backup.** `asset-history.js:19-22`
   states the backup "carries it separately"; `workspace-backup.ts` never
   references it. The docblock is false, and #1839's recoverability — the safety
   net this note leans on — does not survive a backup/restore.
4. **No record-level schema version.** `putAsset` (`asset-store.js:76-85`) has
   none; `DB_VERSION` versions the database, not the record. Changing what a
   `kind:'theme'` record *means* is an unversioned reinterpretation of data
   already in users' browsers.
5. ~~**Studio-generated palettes already ship an export-inert status trio**~~ —
   **struck, and it was false when written.** Measured: a `serializeTheme` output
   runs `checkPackedRootReach` clean, and adding the `:root:root` mirror this note
   asked for is what produces errors (3 per palette). Since #1527 flipped the export
   concat, plain `:root` reaches every render path.

## What this does not do

- **Motion / Anima is out of scope** (the maintainer's call, and #1678 has to
  give scenes a Library shelf first).
- **It does not make a hand-edited palette reproducible from its essentials.** That
  is the point, not an oversight — see the generator/model split above.
- **It does not add a raw-CSS path for finishes.** If that is wanted later, it
  should arrive as an explicit detach with a revert, on top of the version
  history #1839 specifies — not as a silently forking editor.
- ~~**It does not gate the zip import path.**~~ **DONE (2026-08-25).** A palette
  imported from a `.zip` reached `extraTheme` with no CSS gate at all, and a shared
  `.zip` is the one path where the author and the victim are different people. The
  refusal is per item, on the import, and it covers the **layout** arm of the same
  bundle too — that was ungated while the palette arm was not, which is the same hole in
  the same file: hostile layout CSS reaches the same preview `<style>` and every
  export, and the intended workflow (import, then insert the skeleton) is what fires
  it. A finish needs no gate by construction — `saveStudioFinish` discards the
  bundle's CSS and regenerates from the recipe, which `coerceRecipe` clamps and
  enum-checks.

  **The first cut put the refusal in `saveStudioTheme`, and that was wrong — a
  checker measured why.** The reasoning was the one that put version history in
  `putAsset`: the import, the workspace restore and Fabricate's own Save all meet at
  the store, so one guard covers all three. That reasoning holds for a
  **non-destructive** action and breaks for a **refusal**, because a refusal's false
  positives destroy work rather than pausing a preview. And the gate has false
  positives that are not exotic — both measured against it:

  | input | verdict | why |
  |---|---|---|
  | `:root{--code-javascript:#f0db4f}` | `blocked` | the `css-scheme` rule matches `javascript:` inside the **property name**; `.javascript:hover` trips it too |
  | `@import 'indaco'; :root{…}` | `blocked` | a composing palette, unless the caller passes a registry — **18 of the 32 shipped palettes** are blocked under the default, and Fabricate's CSS view lets an author type exactly this |

  Behind a store-level refusal the first can never be saved, and inside
  `restoreWorkspace` — which has no per-item guard and runs *after* decks and settings
  are already merged — one such palette in your **own backup** aborts the whole restore
  with no way to skip it. A guard meant to protect you from a stranger became a denial
  of service on your own data. So the refusal now applies where the threat model
  actually points, and `css-scheme` is excluded from the refusing set outright: it is
  the rule with demonstrated false positives on a name and on a selector, and a
  `javascript:` URL in a stylesheet cannot execute in any shipping browser, so vetoing
  on it buys nothing and costs a legitimate import.

  **The general lesson, worth more than the fix:** *where* a check lives is decided by
  what it DOES, not by which call sites happen to converge. Convergence is an argument
  for putting a **record** at the chokepoint; it is not an argument for putting a
  **veto** there.

  Pinned per-PR by `docs/src/components/studio/import-gate.test.ts` — the e2e that
  drives a hostile bundle through the real Library door carries no `@smoke` tag, so it
  runs nightly and would not have blocked a merge that deleted the guard.

## Third correction, on shipping the CSS view (2026-08-25, #1839)

Two of this note's own preconditions were measured wrong, and the UI it specifies
is now built, so what it predicted can be checked.

| This note says | Measured on the shipped surface |
|---|---|
| Precondition 1 — no production caller persists `overrides` / `rampStrategy` | **True, and now fixed.** Save passes both when the pickers are the model. It deliberately does NOT pass them for a hand-edited theme: they describe a derivation that is no longer what produces the file |
| The four `essentials` readers "start lying after a hand edit" | **True, and the reader census in the note is stale.** `StudioShell.tsx:1804` is `:1822`, and it is a single funnel that fixes three picker dots at once; `:3169` is `:3225` and is an INDEPENDENT second read; `StudioDrawer.tsx:439` is a comment, not a read, and its site (`:442`) is fixed transitively by the funnel. A fifth reader the note does not name is the Library card's own metadata line, which prints `${Object.keys(essentials).length} essentials` — the most explicit of the lies. All are fed from the record now |
| "It does not make a hand-edited palette reproducible from its essentials" | Held, and it is the reason the reopen path hydrates from `seed.css` rather than re-deriving. Re-deriving would hand the author a different palette from the one they saved |

**What could not be checked before and now can.** The note's closing line said every
behavioural prediction owed a real-surface check because there was no UI. There is
one: `docs/e2e/fabricate.spec.ts` drives the real CodeMirror through
edit → save → reopen → export and compares BYTES, and drives the blocking rung
through a remote `url()` to a paused preview and back. Both pass. The claims that
remain unverified on a real surface are the ones about *other* producers — the
`.zip` import path is still ungated, as this note already says.

### The reopen path is where the danger moved

The note frames the hazard as "hand-editing forks away from the pickers." Building
it showed the sharper edge is the other direction: **re-deriving over a hand edit in
a record that already exists.** Three defects, all in the state machine rather than
in any transform, and all found by an independent checker rather than by a gate:

1. **A reopened record arrives CLEAN.** Arming the discard on "has the author typed"
   is therefore no protection at all on the path this change introduces — one click
   dropped a stored stylesheet silently, and the id-pinned Save then wrote a
   re-derivation over that exact record. Arming is on the record's ORIGIN.
2. **The seed outlived the view.** `view` leaves `'fabricate'` through at least six
   paths and only one of them cleared the seed, so the next visit opened on someone
   else's saved palette, still id-pinned — renaming it destroyed the original.
3. **`putAsset` skips its name dedupe when an id is given**, so a rename onto a
   taken name wrote two records with one name and made the older card unreachable.

**And the safety net the design leans on is not wired.** `library/asset-history.js`
exists, is tested, and says in its own docblock that history "is what makes that
overwrite safe to offer at all" — and it has **zero production callers**. This change
ships the in-place overwrite without it. That is logged rather than fixed here (it is
#1839's own scope and a separate surface), and it is the reason all three fixes above
are about *not reaching* the overwrite rather than about undoing it.

## Fourth correction, on wiring the safety net (2026-08-25, #1839)

The net is wired. Three things the note did not anticipate came out of doing it, and
each changed the shape of the answer.

**The wiring belongs in the STORE, not in the faculties — because of a path this note
files under "what this does not do".** The obvious home was the four `save*` wrappers.
It cannot work there: a caller that passes no `id` does not know which record it is
about to replace, because the `(kind, name)` dedupe *inside* `putAsset` is what
resolves it. That is not an edge case — it is the `.zip` import and the workspace
restore, and it means importing a bundle whose palette shares a name with one of yours
silently replaced your CSS with no version and no warning. So `putAsset` snapshots and
`deleteAsset` drops, and the eight writers and five deleters are covered by
construction rather than by nine call sites each remembering. Two of those deleters
never touch `Library.tsx` at all (the Inspector's trash), and one is `governance.ts`
`clearLibraryAssets`, a sweep over every asset of every kind.

**That required breaking an import cycle**, which is why `library/asset-db.js` now
exists: the store calls into history, and history needed `openDB`/`reqAsPromise` from
the store. The connection and the one-database upgrade handler moved down into a
module both import, which also makes "neither consumer opens its own database" a
structural fact rather than a comment.

**A snapshot failure fails the save, deliberately.** If the version cannot be taken we
have not earned the right to overwrite — the claim the kernel's docblock makes — and
the author's edit is still in the editor where the rejection surfaces as a toast. The
cost is named rather than hidden: a browser at its storage quota refuses saves instead
of quietly degrading to unversioned ones.

**And it fails ATOMICALLY, which took a second pass.** The first cut ran the id lookup,
the snapshot and the put as THREE transactions with `await` between them, and justified
the split with a comment claiming a shared transaction "must never happen" because a
rollback would take the version with it. That reasoning is backwards: if the put rolls
back then no overwrite happened, so the version *should* roll back with it — that is the
atomic outcome, not the hazard. The real gap was the one the comment hid: two tabs on the
same record read the same `previous`, each snapshotted it, and each wrote, so the middle
save landed in neither the store nor history. Measured on the three-transaction version:
live `V3`, history `[V1, V1]`, `V2` gone.

It is now one `readwrite` transaction spanning both object stores. **Every step is
chained from the previous request's `onsuccess`, and nothing inside is awaited** — an
IndexedDB transaction deactivates when control returns to the event loop, so `await`-ing
mid-transaction is a bug that happens to work in Chromium rather than a thing that is
correct. Callback chaining is correct by construction instead of by engine.

The POLICY did not move with it. `planSnapshot` in `asset-history.js` is pure and decides
the version id, the consecutive-identical guard and the cap; `saveAssetVersion` (which
opens its own transaction and awaits) and `putAsset` (which may not) both call it, so two
write shapes cannot drift into two behaviours (HARD RULE #15).

**The general shape is worth keeping:** a guarantee stated over several steps is only as
strong as the atomicity of those steps. "Every overwrite is versioned" read as true for
weeks of design and was false under concurrency the whole time, and no test that drove one
tab could have found it — the two that do are `concurrent saves of one asset`, and both
fail against the three-transaction version.

### What the real surface showed that no unit test could

The affordance went in the card's METADATA line, because the action row already
carries four controls at 390px. Rendered there it was **visible, reported visible by
Playwright, and unclickable**: that line was a single `truncate` span, so on a narrow
card the button overflowed a clipped parent that took the pointer events. Every unit
test passed. It is now a flex row — the facts truncate, the control is `shrink-0` —
and the priority that implies is the right one: a name you can half-read still tells
you which card you are on, a button you cannot press tells you nothing. Exactly the
class of defect HARD RULE #23 exists for, and it was only ever going to surface by
driving the real Studio.

The consequence at the docked Library column (~200px) is worth stating: the facts
truncate hard, so a card with history reads `shot… · 3 versions`. Reachability was
chosen over completeness there on purpose.

**Naming.** The list is "Earlier versions", not "Version history", because the Studio
already has a Version history — the DECK checkpoint sheet. Two unrelated surfaces
under one name is a product smell before it is a test problem, and it is both:
Playwright's `getByRole` name option is a substring match unless `exact: true`, so an
asset control named "Version history for X" would have quietly made every existing
spec's bare `'Version history'` ambiguous.

### Precondition 3 is still open, and is bigger than it looks

`asset-history.js` claimed the workspace backup "carries it separately from
`library.zip`". It never did, and the docblock is corrected rather than made true here.
Making it true is not the two lines it appears to be: a version is keyed on `assetId`,
the bundle format carries no asset ids (precondition 2), and restore upserts by NAME —
so versions restored as-is would point at ids the receiving browser never minted, and
`pruneOrphanVersions` would correctly delete every one of them. Doing it properly means
the backup carries a name→id map and restore rewrites `assetId` against the ids it
actually resolved, which is a change to the workspace FORMAT and belongs in its own
change with its own review.

Two smaller things the same pass found, both now fixed and both worth the sentence
because each was a claim rather than a bug: `themeTokenMap` ignored `!important` and
treated a `@media (prefers-color-scheme: dark)` block as the unconditional value
(checked against real Chromium — 4 of 8 cases disagreed with the browser), and
`renameThemeDirective` could splice over a name TRUNCATED by its own 4 KB scan
bound, producing a directive that was neither the old name nor the new one.

## Sequencing

Tracked by #1841.

The **record-shape decision is a precondition on #1839's implementation**, even
though the UI ships after it. #1839 must decide what a saved palette reopens as, and
the two candidate implementations are mutually exclusive: re-derive from
`essentials` + `overrides` + `rampStrategy` (which first requires fixing
`Fabricate.tsx:470` to persist them, plus a migration for every record saved to
date), or hydrate from `text`. If #1839 ships the first, #1841 discards it and the
migration was net-negative work on user data. Decide the record shape first;
build the UI second.

## Prior art in the codebase

- The deck-level `style:` front matter is already a raw-CSS escape hatch (and
  #1790 is the open question of keeping the AI out of it).
- Per-token `overrides` on a palette are already a structured escape hatch, with
  `Override = { light?, dark? }` (`Fabricate.tsx:88`), reaching any token name —
  the declaration record generalizes them rather than replacing them.

## What the adversarial trio changed

Run per HARD RULE #25: red team + Munger inversion + independent checker, three
agents on Opus, against the first draft of this note.

**Refuted, and rewritten above:** the flat-map isomorphism claim (the emitter is a
projection onto 107 names); "only `findCssExfil` is universal" (it bans `@import`,
so the template tripped the note's own blocking rung); "`no-hex`/`scope` would
reject every valid theme" (false for 13 of 32); "~171 declarations / ~453 lines"
(the real generated figure is 107 / 153 — the wrong number was a hand-authored
palette's).

**Confirmed and kept:** the axis and the three-way split; the layout analysis;
the finish irreversibility argument (the strongest section — the trio could not
break its central claim); the selector census (89 / 23 / 14, exactly 3 files with
non-root rules), reproduced independently with a css-tree AST walk; and the
round-trip itself, which is byte-identical **for Studio-generated palettes** — the
scope the first draft failed to state.

**Attacks that held:** duplicate declarations of one token (last-wins matches
CSS); declaration order within a block (custom properties are not order-resolved);
a value divergence between the `:root` and `:root:root` arms (zero across all 32 —
the parity gate keeps them identical); `</style>` through the palette header
(`sanitizeStyleText` is called at both sanctioned builders); a hand-edited
`@theme` line hijacking the live registry (blocked by the named `addThemes`
form).

**Unverified, by construction:** nothing here has been driven on the running
Studio, because there is no UI yet. Every behavioral prediction owes a real-surface
check at implementation time (HARD RULE #23).
