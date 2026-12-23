---
status: in-progress
summary: >
  One word per concept, one concept per word. A deck is Layouts × Content × Theme; a theme is
  Palette + Typography + Finish + Details. `theme:` becomes `palette:`, `preset:` becomes `theme:`,
  `backdrop:` folds into `finish:` as its strength and mask axes, and "component" becomes "layout"
  in code, paths and docs. Done by one committed, re-runnable rename script, proven by a zero-pixel
  regression run.
---

# The vocabulary rename: layout, theme, palette, finish (2026-12-16)

## 1. Why

Lattice uses two words for one thing (component and layout; theme and palette; finish and
backdrop) and one word for two things ("axis" for the four top-level decisions and for a word-slot
in a key; "preset" for the combined look and for a built-in finish; "layout" for the per-slide pick,
the Form axis and a component bucket). A designer or a regular author should understand each word
the first time, with no explanation.

**The rule.** One word per concept, one concept per word. Reuse a common word only when its everyday
meaning matches ours exactly. Where the concept is ours, use a word that reads as new.

**The model, in shoe terms.** A shoemaker keeps two decisions apart: which shoe it is, and how it is
made up. The same Oxford comes in black calf with a mirror shine or tan suede with a burnished toe.

| A high-end shoe | Lattice |
|---|---|
| The occasion | **Purpose**: what the slide is for |
| The model on its last (Oxford, Derby, loafer) | **Layout**: how the slide is built |
| The leather | **Typography** |
| The colorway | **Palette** |
| The patina, and how deep it goes and where | **Finish**, with its strength and mask |
| Broguing, stitching, toe cap | **Details**: alignment, rules, drawing mode |
| The make-up: one coherent choice of all of the above | **Theme** |

```
Deck   = Layouts × Content × Theme
Theme  = Palette + Typography + Finish + Details
```

## 2. The term map (owner, 2026-12-16)

| Word | Means only | Was |
|---|---|---|
| **Layout** | what an author picks per slide (`@meta{X}`), in code, paths and prose | component |
| **Theme** | the coherent whole look; it sets a default palette and every other part may be overridden | `preset:` |
| **Palette** | colors | `theme:`, "theme" in prose |
| **Typography** | fonts | unchanged |
| **Finish** | the background treatment; `finish: <name> <strength> <mask>` | `finish:` + `backdrop:` |
| **Axis** | one word-slot in a multi-word key (`finish: atrium 40 clear` has three) | unchanged |
| **Decision** | one of the four top-level choices: Purpose, Layout, Content, Theme | "the four axes" (Function, Form, Substance, Finish) |
| **Arrangement** | the bucket holding `columns` and `rows`, layouts that hold other layouts | the `layout` bucket |
| **Frame** | the geometry inside a layout (Frame, Cell, Tile stay as they are) | "Layout" as the human word for Form |

Retired as user words: **component** (except UI components, below), **preset**, **backdrop**,
"theme" meaning colors.

**Words that stay as they are** because they belong to someone else: `encodeURIComponent`,
`decodeURIComponent`; the site's own UI components (`docs/src/components/`, HARD RULE #15); graph and
Mermaid "layout" (layout algorithms, `layoutstop`, `LayoutMetaDataService`); CSS `backdrop-filter` and
`::backdrop`; Marp's own `theme:` directive inside the Marp bridge; external strings (HARD RULE #21);
every `CHANGELOG.md` (HARD RULE #10: the changeset records the rename).

**History.** The owner chose to rewrite the dated decision records in `engineering/decisions/` too,
so every file in the tree uses the new words.

## 3. What changes, by concept

### 3.1 Palette (was `theme:`)

- Front matter `theme: <palette>` → `palette: <palette>` (849 lines in 817 files today).
- `themes/` → `palettes/`; `themes/<name>/<name>.css` → `palettes/<name>/<name>.css`; package export
  `@laticent/lattice/themes/<name>.theme.css` → `@laticent/lattice/palettes/<name>.palette.css`
  (`dist/palettes/` already uses the word).
- `lib/core/deck-settings.js` (`key: 'theme'`, label "Theme", `paletteNames`, rule `unknown-palette`),
  `lib/core/resolve-palette.js`, `lib/core/front-matter-key.js`, the runtime, the Studio pickers,
  Foundry's saved palettes and their storage keys.
- **A palette name left under `theme:`** is a lint error with a `--fix` that rewrites it (palette and
  theme names never overlap, so the rule is exact). Studio runs the same fix when it opens a deck,
  which covers decks stored outside the repo (Drive, local). The old form never renders.
- **The Marp bridge** maps `palette: <name>` to Marp's `theme: <name>` at export, and the import maps
  Marp's `theme: <name>` back to `palette: <name>` (bridge rule, `2026-10-15-bridges-and-two-hosts.md`
  §4.1).

### 3.2 Theme (was `preset:`)

- `preset: <name>` → `theme: <name>` (15 lines in 6 files); the generated `preset-<name>` slide class
  → `theme-<name>` (no `.theme-*` CSS rule exists today, so nothing collides).
- **A theme sets a default palette**, which an explicit `palette:` overrides. To keep every render
  identical, all four themes (`classic`, `editorial`, `brand`, `minimal`) default to `cuoio`, today's
  default. Giving a theme its own palette is a later, visible change with its own demo deck.
- "Preset" as the name of a built-in finish becomes "built-in finish": `lib/finishes/preset-css.js`,
  `presets.generated.js`, `generatePresetCss` and their prose.

### 3.3 Finish (absorbs `backdrop:`)

- `finish: atrium` + `backdrop: 40 clear` → `finish: atrium 40 clear`: name, strength, mask, each one
  axis, on the register factory every multi-word key already uses (`lib/core/register-factory.js`).
- Per-slide `backdrop-<word>` → `finish-<word>` (583 uses in 40 files). No finish name is a strength
  or a mask word (finishes: atrium, gallery, halo, ledger, loom, meridian, nimbus, savile, strata); the
  script asserts this before it runs, and a new finish name is checked against the axis words.
- Lint `unknown-backdrop` and `retired-backdrop-key` fold into the finish rules.
- The engine's paint layer (`.backdrop`, `lib/core/backdrop.js`, `lib/core/pdf-compose/backdrop.mjs`)
  becomes the finish layer (`.finish-layer`, `finish-layer.js`), so "backdrop" leaves the tree except
  for the platform's own words.

### 3.4 Layout (was component)

Order matters: free the word first.

1. The `layout` bucket → `arrangement` (`columns`, `rows`); manifest `"function": "layout"` and
   `"bucket": "layout"` follow. "Layout" as the human word for the Form axis → Frame.
2. `lib/components/` → `lib/layouts/`, `<name>.manifest.json` paths, `components.json`,
   `components.pick.md` and every generated catalog, the `component` identifiers (`componentDir`,
   `componentStore` …), lint rule ids and messages, CLI output.
3. Docs site routes `/components/…` → `/layouts/…`, with redirects from the old routes. The site's
   UI components in `docs/src/components/` are real UI components and keep their name.
4. Skills and agent docs: `lattice-component` → `lattice-layout`, `lattice-component-showcase` →
   `lattice-layout-showcase`, `lattice-chart-component` → `lattice-chart-kind`, `design/skills/*.md`,
   `.claude/skills/`, `AGENTS.md`, `CLAUDE.md`.
5. `cover-layout:` stays (owner, 2026-12-20, §6 item 4). It picks how the cover slide is built,
   which is what "layout" now means, and it keeps the 2026-11-27 rename of `cover:` to
   `cover-layout:` (`2026-11-23-cover-layout.md` §8) and its entry in `retired-deck-keys.js`.

### 3.5 The four decisions

"The four axes" (75 mentions in 52 files) → "the four decisions": Purpose · Layout · Content · Theme.
`design/concepts.md` is rewritten around them. The manifest fields follow (owner, 2026-12-20, §6
item 2): the prose `purpose` folds into `whenToUse` as its lead line, then `function` → `purpose`,
`form` → `frame`, `substance` → `content`.

### 3.6 The specs (`spec/`), first

`spec/` is the public contract, and code follows it, so the specs change in their own commit, right
after the script and before any code (guidance from the command center, 2026-12-20).

- **Counts today:** "theme" in 90 files under `spec/` (97 times in `THEME-1.0.md`), "component" 87
  times in 16 (34 in `LFM-1.0.md`), "backdrop" in 4, "preset" in 2, "cover-layout" in 1.
- **`THEME-1.0.md` → `PALETTE-1.0.md`**, and `spec/conformance/theme/` → `spec/conformance/palette/`,
  with `test/unit/spec/theme-conformance.test.js` following.
- **The new "theme" (the whole look) is specified in `LFM-1.0.md`**, as a front-matter key with its
  registry entry, not in a new spec. A theme is a named set of front-matter keys, and LFM already
  specifies those keys and their registry (`spec/conformance/registry/1.0.json`); a separate spec would
  split one contract in two.
- **The 1.0 text changes directly: no deprecated entries and no aliases in the spec.** EXTENDING-1.0
  §3 reserves a deprecated name for good: "a later entry, plugin or host key MUST NOT take it". If
  `theme` were marked deprecated, `theme:` could never name the whole look in 1.x. LFM is still a
  release candidate and no package is on npm, so the 1.0 registry is edited in place: `theme` changes
  meaning, `palette` is added, and `preset` and `backdrop` are removed. The registry is held to the
  code's built registries (`test/unit/tools/registry-names.test.js`), so each entry changes in the
  commit that renames its key in code (R4, R6, R7), not in R2; R2 changes the spec text and paths. **`reserved.json` and
  `tombstones.json` stay empty**: nothing was retired from a published 1.0, and tombstones are for a
  major's removals (§8). Old decks are handled by the stale-key lint `--fix` and the Studio rewrite on
  open (R5), outside the spec.
- **Ratified specs only swap words.** `LPM-1.0.md` (ratified 2026-12-07) holds "theme" 4 times and
  "component" 3 times; each becomes "palette" or "layout" with no change in meaning. The PR states this
  in one line per spec, so the owner re-confirms the ratification on the card. `LTT-1.0.md` holds none
  of the words.
- `spec/` is in the script's paths, so `--check` in CI covers it too.
- **The spec's site page moves** from `/spec/theme/` to `/spec/palette/`, with a redirect in
  `MOVED_ROUTES` and both routes kept in `published-routes.txt`.
- **Code names in the specs wait for their code.** The spec-parts headers and references name real
  paths and identifiers (`themes/theme.schema.json`, `lib/theme/gate.js`, `gateThemeCss`, rule id
  `theme-import`, the plugin route value `component`); each is renamed in the slice that renames
  the code (R4, R8), so the headers keep resolving.

## 4. How: one script, run in order, proven by pixels

**The rename script** is `tools/rename-vocabulary.mjs`, with its rules in
`tools/rename-vocabulary.map.json`. Each rule has a kind (front-matter key, CSS class, identifier,
path, prose), an exact pattern, its replacement and the paths it skips (§2 "Words that stay").
Rules run in a fixed order (free "layout", then `theme:`→`palette:`, then `preset:`→`theme:`, then
the rest), so no rule reads another's output. The script:

- `--dry-run` prints every rule's hit count per directory; that report goes in the PR body.
- is idempotent: a second run changes nothing.
- moves paths with `git mv`, so history follows the files.
- `--check` exits non-zero on any retired word outside the skip list. A branch that merges `main`
  runs the script instead of resolving conflicts by hand.

**What the first run showed** (R1, 2026-12-20; the full table is in the PR body). The applied
rules cover the keys, classes and paths: `theme:` with a palette value 2,301 times in 1,275 files
(decks inside JS strings and line arrays included; code object keys and Marp's own files excluded),
the palettes folder 1,116, `lib/components` and the catalog names 2,705, `backdrop-<word>` 314.
The census rules are larger and are not blind replaces: "component" 27,908 times in 3,845 files,
code identifiers with the stem theme 15,906 (349 distinct forms, including Mermaid's
`themeVariables` and Marp's `ThemeSet`, which stay), "backdrop" 3,144 (the finish layer and its
`--backdrop-*` custom properties, renamed to `--finish-*` together), prose "theme" 7,827. Code that
reaches a moved folder by a relative path or by path segments is counted too (629 for the layouts
folder, 262 for the palettes folder) and renamed by hand with its readers.

**A slice's rules are final only when they pass on a copy.** The R1 checker applied every rule in a
scratch clone: 349 test files failed, because references the rules cannot see (relative requires,
`path.join` segments, generated names) were left behind. So each slice turns its census into exact
rules, applies them in a scratch copy, and lands them only when `npm run build`, `npm test` and the
pixel gate pass there.

**Hand-written work** (not search and replace) is kept to the parts that change behavior: the
finish key's two new axes, a theme's default palette, the stale-key lint rule and its fix, the Studio
fix on open, the bridge mapping, and the site redirects.

**Proof** (HARD RULE #23: each claim names its surface):

1. **Pixels.** `node tools/regression-gate.mjs` over every committed golden: zero unblessed drift.
   A rename that moves a pixel is a bug.
2. **Gates.** `npm run build`, `build:check`, `npm test`, `npm run test:integration`, `npm run lint`,
   all on this repo's own build.
3. **No stale word.** `node tools/rename-vocabulary.mjs --check` exits 0, `spec/` included.
4. **Specs.** `npm run test:spec` and `npm run docs:spec:check` pass after the script.
5. **Studio.** Open a deck written with `theme: indaco` and `backdrop: 40 clear`; it is rewritten and
   renders as before. Screenshot attached.
6. **Site.** The renamed pages at 1440, 820 and 390 px, and an old `/components/` link redirecting.
7. **Marp export.** A demo deck exported and opened in marp-cli renders in its palette, dark and
   light, sent to the owner before merge (export bytes change in the bundle's front matter).

## 5. Slices: one branch, one PR, one commit each

One session's line of work is one PR with one commit per item (`workflow/branches.md` §Batch a
session's slices). If the session runs out of context, the next one takes the baton on the same branch
(HARD RULE #31). One `checker` reviews before commit (blast radius: `lib/core`, `lib/engine`, a
multi-file refactor).

| # | Commit | Kind |
|---|---|---|
| R1 | This record, accepted; the script, its rule map and the dry-run report | tool |
| R2 | Specs: the spec text, `THEME-1.0` → `PALETTE-1.0`, `spec/conformance/`, the 1.0 registry | script + hand |
| R3 | Free "layout": the bucket → `arrangement` (folder, `function` and `bucket` enums, the picker group), the Form word → Frame, redirects for `/components/layout/{columns,rows}/` | script + hand |
| R4 | Palette: `theme:` → `palette:`, `themes/` → `palettes/`, exports, settings, Studio, Foundry | script + hand |
| R5 | Stale-key lint rule with `--fix` (a `key-renamed` row), Studio fix on open (the Marp bridge moved into R4) | hand |
| R6 | Theme: `preset:` → `theme:`, default palette per theme, "built-in finish" | script + hand |
| R7 | Finish: `backdrop:` → `finish:` axes, `backdrop-*` → `finish-*`, the finish layer | script + hand |
| R8 | Layout: `lib/components/` → `lib/layouts/`, identifiers, manifest fields, catalogs, routes with redirects, skills | script + hand |
| R9 | Prose: the four decisions, `design/concepts.md`, every doc, the site, decision records, `AGENTS.md`, `CLAUDE.md`; one changeset | script + review |
| R10 | The CI `--check` step; evidence: regression run, gate output, screenshots, Marp renders | gate + proof |
| R11 | The word "backdrop" (owner, 2026-12-22): finish layer, background or `restraint` by meaning; the retired `backdrop-word` rule | script + hand |

## 6. Owner decisions on the open items (2026-12-20, via the command center)

Recorded verbatim on #4273 with their event ids.

1. **A permanent gate: yes.** "Yes, add the CI step": CI runs `rename-vocabulary.mjs --check`, so a
   retired word cannot come back (slice R10 adds the step).
2. **The manifest fields: rename them in this PR.** "Rename in this PR", on the option: prose field
   `purpose` → `description`, then `function` → `purpose`, `form` → `frame`, `substance` → `content`,
   in all 52 layout manifests and the code that reads them, by the rename script. This reverses the
   earlier recommendation to keep them. **The collision, settled:** every manifest already has a
   `description` field with different text, so the prose `purpose` (a one-line "Use when…") could not
   move there. Owner, 2026-12-20: "Fold into whenToUse". It becomes the lead line of `whenToUse`, the
   field that answers the same question, and `function` takes the name `purpose`. The generated
   `<name>.docs.md` changes shape; slides do not change.
3. **Shared labels: yes, the same week.** "Yes, same week": `area:components`, `area:theme`,
   `area:theming`, `themes` and the issue template's dropdown take the new words when the rename
   lands.
4. **`cover-layout:` stays.** The owner first answered "Yes, cover:" (event `34948556`), to a
   question that left out the 2026-11-27 history: on that date the owner retired `cover:` for
   `cover-layout:` under the rule "the thing, then the attribute". Asked again with that history,
   the owner answered "Keep cover-layout: (Recommended)" (event `e93c048c`), which replaces the
   first answer. Under the new term map a layout is how a slide is built, which is what this key
   picks for the cover. The rename script has no cover rule, `cover` → `cover-layout` stays in
   `lib/authoring/retired-deck-keys.js`, and `2026-11-23-cover-layout.md` is unchanged.

### 6.1 Calls made while doing R4 (open to the owner on the card)

- **The minified palettes ship in `dist/palettes-min/`.** `dist/palettes/` already holds the
  flattened palettes that `tools/build-default-bundle.js` writes (and the package exports), and
  `tools/build-css.js` rewrites its own folder wholesale, so the two cannot share one folder.
  `dist/themes/` is gone.
- **The deck fact `deck.theme` keeps its name for now.** It reads `palette:` already. Its name is
  locked for good (`lib/core/deck-facts.lock.json`): renaming it retires the row at a new catalog
  version and leaves a tombstone. Once R6 lands, "theme" means the whole look, so the name misleads.
  Owner decision: retire it for `deck.palette` at catalog version 2, or keep it.
- **The package kind and the Studio asset kind stay `theme`** in R4 (`lattice packages list --type
  theme`, the package store's `theme/` folder, a saved Studio asset's `kind: 'theme'`). They are
  stored on users' disks and in browser storage, and R6 makes `theme` the whole look, so R6 decides
  them with the preset rename.
- **The Marp bridge maps the key both ways now, not in R5.** The bundle writes the deck's
  `palette:` as Marp's `theme:` on the same line (Marp picks its theme only from `theme:`), and the
  fold reads it back as `palette:` on that line, the way `pagination:` ↔ `paginate:` already works
  (`lib/export/bundle-front-matter.js`, `lib/core/settings-block-fold.js`). Without it a bundle
  would open in VS Code with the wrong colors. R5 keeps the stale-key lint and the Studio fix.
- **The rendered section keeps `data-theme` / `--theme`.** It is marp-core's stamp, and
  `lib/base/base.modifiers.css` and every exported artifact key on it. Renaming it changes exported
  bytes, which needs the owner's sign-off with dark and light renders. Owner decision: keep it, or
  rename it to `data-palette` in its own export change.
- **The Marp bundle's folder of Marp themes is `palettes/`.** It holds the deck's palettes as Marp
  themes. Owner decision: keep `palettes/`, or call it `themes/` because Marp reads it as themes.
- **CI path filters and one hook follow the folder.** `.github/workflows/{ci,docs,docs-preview,publish-kits}.yml`
  watch `palettes/**` where they watched `themes/**`, and `lefthook.yml`'s `^themes/` reads `^palettes/`. Without
  it a palette change would skip the jobs that test it. Owner sign-off: these are CI and hook edits.

### 6.2 How R5 works

- **One rewrite, two callers.** `renameStalePaletteKey` (`lib/core/stale-palette-key.js`; `paletteBack` in `lib/core/settings-block-fold.js` is its twin for a bundle, and the engine bundle carries only that one) renames a deck's `theme:` to `palette:` in place
  (value and comment kept), or drops it when the deck also sets `palette:`. The lint's `key-renamed` row
  (`['theme', 'palette']` in `KEY_RENAMES`) gives the same deck; `test/unit/core/stale-palette-key.test.js` holds
  the two equal. A Marp bundle is left alone: its `theme:` is Marp's, and the fold reads it back.
- **Studio fixes on arrival, not on read.** One effect in `StudioShell.tsx` runs when a deck arrives: the first text,
  a deck opened from any door (`LOAD`), a checkpoint restored. It writes the fix as one named, undoable edit ("Rename
  theme: to palette:") through the commit path. It never runs on typing, a settings row, an AI apply or an undo, so an
  author who undoes it keeps `theme:` until the deck is opened again. A live session's text comes from its peers, so
  only the participant who opened the deck fixes it. Rewriting at each storage read instead would have made the
  vault's sync document see an edit nobody made.
- **A plain Marp deck opened in the Studio becomes a Lattice deck.** Its `theme:` is rewritten to `palette:`, the
  bridge's import rule (§3.1); exporting it to Marp writes `theme:` again. The kit's `kit/Sample-Deck.md` is a Marp
  deck, so `lint:deck` reports it when it is linted by hand; no gate lints `kit/`.
- **Until R6 the row rewrites any `theme:` value**, not only palette names: `theme:` means nothing yet, and
  `palette: gaia` then gets `unknown-palette`, which names the fix.
- **R6 narrows the row.** Once `theme:` names the whole look, the row and the rewrite act only on a value that is
  not a theme name (palette and theme names never overlap).
- **The script keeps marked lines.** A line that carries `rename-vocabulary: keep` (a stale-key fixture) is neither
  renamed nor counted by `--check`, and `--check` names every kept line, so the marker never hides one silently.

### 6.3 Owner decisions for R6 (2026-12-21, via the command center)

- **The package kind and the Studio asset kind become `palette`.** `lattice packages list --type palette`, the package
  store's `palette/` folder, a saved asset's `kind: 'palette'`. Stored data is converted once, the first time it is
  read: the folder `theme/` moves to `palette/`, a saved asset is saved back as `palette`.
- **The deck fact `deck.theme` takes the new meaning.** `deck.palette` returns the colors; `deck.theme` returns the
  whole look. The facts contract said a name is never reused (`2026-12-12-lente-deck-facts.md` §3 rule 1); the owner
  ruled that it binds from the first published catalog, since Lattice is not GA ("theme has a new meaning. Pallet
  replaces what theme used to be."), so the rule is amended with a dated note and the lock re-baselined, not weakened.
- **The `.lattice` file and package zips follow the package kind.** A zip or `.lattice` file that says `theme` is
  converted to `palette` once, on read; the `.lattice` spec and its conformance fixture are edited in the 1.0 text.
- **The word for the whole look stays `theme` (owner, 2026-12-21).** The owner reconsidered `look` and keeping
  `preset`, and kept `theme`: it matches PowerPoint, Keynote, Google Slides and Marp, and the stale-key lint already
  moves the old colors meaning to `palette:` (command center event e8d63337).

### 6.4 Calls made while doing R6 (open to the owner on the card)

- **One fix per `theme:` line, from one planner** (`themeLineKind` in `lib/core/stale-palette-key.js`, shared by
  lint and the Studio). A theme name is the live key; a known palette (built-in, installed or saved, any case) moves
  to `palette:`, written in the palette's own case; a near miss of a theme name is a typo, which lint fixes and the Studio leaves; anything
  else moves to `palette:`. A `preset:` line that names no theme goes, since it applied nothing. The bounded edit
  distance behind "near" lives once, in `lib/core/edit-distance.js`.
- **An unknown `theme:` value counts as an old palette.** `theme: verde` moves to `palette: verde`. Old decks used
  `theme:` for the colors, so an unknown value there is most likely a palette, often a custom one that lint, being
  fs-free, cannot always see. A near miss such as `theme: editorail` is the exception above.
- **A theme's default palette is not written into a bundle.** Every theme defaults to `cuoio`, the default palette,
  so a theme deck exports the same bytes as before (pixel check: 11 decks, only edited wording moved).
- **`deck.palette` reads `null` when nothing names a palette**, not `cuoio`: a fact reports what the deck says.
- **The four theme names are reserved for palettes** (`lib/core/theme-names.js`), so a palette and a theme never
  share a name. `lattice packages add` installs a palette called `brand` as `brand-custom` and says why (the reserved
  names rule, portable-packages §3.7); a folder placed by hand under a theme name is refused; the Studio reserves them
  too. The Marp bridge decides which line is the look by the key the deck wrote, not by the name, so a palette saved
  as `brand` before the reservation still round-trips.
- **The Studio and playground keep following the site's palette.** A `theme:` deck with no `palette:` renders in the
  site's palette there, as a deck with neither does, and in cuoio from the CLI, as before. A theme's default palette
  (cuoio) counts as no recommendation in the Studio (`themeValueOverSite`); a theme that names another palette still
  wins over the site's.
- **Not migrated:** a Studio palette saved before the reservation under a theme name keeps its name.
- **Kept as `theme`:** the in-memory shelf kinds (`ShelfKind`, `RenamableKind`, kept in localStorage), the frozen
  `lattice-asset/1` format, and tab completion's raw folder read.
- **Kept as `preset`:** the Studio tour's recorded voice line (a new recording needs the paid speech service;
  `followups.d/4403-p3-tour-voice-preset-word.md`), `tools/preset-gate.js` and its corpus, decision-doc slugs, the
  example file names `deck-presets.md` and `preset-hooks.md` (their text is converted), CSS comments (they would change
  `dist/lattice.css` bytes), and unrelated presets (size, motion, pace, ELK, Lighthouse).
- **The lint gate's code did not change.** The deck-facts lock was re-baselined (52 names, catalog 1).

### 6.5 Calls made while doing R7 (open to the owner on the card)

- **A baked finish's variables are `--fin-*`, not `--finish-*`.** The engine's own layer now owns `--finish-*`, so
  the two would collide. A saved finish's CSS from before the rename, pasted into a deck, loses its baked strength
  and mask; that is the clean break.
- **An unknown word on `finish:` is a misspelled name**, so the name gets no theme fallback and lint says
  `unknown-finish`. A known strength or mask word with no name still takes the name from the theme.
- **Lint and the Studio share one word merge** (`mergeFinishWords` in `lib/finishes/finish-key-merge.js`) and keep
  their own line handling; a test holds `--fix` output equal to the Studio's fold. One shared line planner, as in
  R6, cannot load through the dev server's one-level `require`.
- **A finish may not be named for an axis word.** `finish-generate`, the finish schema, `packages add` and the
  Studio's finish library append `-custom`, as the reserved theme names do.
- **Only the last `backdrop:` line moves.** The engine read only the last one, so earlier lines are deleted, not
  merged: `backdrop: 20 clear` then `backdrop: 60` becomes `finish: <name> 60`, as it rendered.
- **An old per-slide `backdrop-<word>` class is renamed by lint `--fix`**, as earlier class renames were. A
  `finish-<x>` that looks like an axis word but is not one (`finish-50`, `finish-spot-x`) is flagged with a near miss.
  In the CLI, which cannot see Studio-saved finishes, a saved finish named like `clear-sky` used on one slide is
  flagged too; deck-wide `finish:` is not affected.
- **A Marp bundle of a deck with a saved finish keeps the strength and mask** and drops only the saved name.
- **The playground keeps one Finish select (the name)** and keeps the strength and mask words when it changes. It
  reads the line with the engine's own parse.
- **Not migrated, and it breaks:** a Studio finish saved before R7 under an axis word (`clear`, `full`, `layer`, a
  number) now collides with that axis. On one slide it stops painting; deck-wide in the Studio it also gets the
  axis's own effect (the `clear` mask); a package `finish/clear` installs as `clear-custom`. New saves get `-custom`.
  Rename the saved finish to fix it. Lattice is not GA, so the break is left as is.
- **Kept as `backdrop` at R7, renamed in R11:** the nested `finish-override:` recipe key and Foundry's `recipe.backdrop`
  (now `restraint`, read once under the old name), pdf-compose's report reasons and count (now `finish-layer-*` and
  `finishLayers`). Still kept: the retired alias rows and platform words (`backdrop-filter`, `::backdrop`).
- **Pixel check:** 14 decks; 10 byte-identical, and the 4 converted demo decks differ only in text that quotes the key.

### 6.6 Calls made while doing R8 (open to the owner on the card)

- **The old prose `purpose` is now the first `whenToUse` entry, with no title.** The schema requires `body` on every
  entry; `layoutLead(m)` reads it. A made-up title would add words nobody wrote.
- **Kept as `component`, because renaming them changes a file format or a model contract:** the package type
  token `component`, `.lattice-component.zip` and the `components/` folder inside asset bundles, the Studio asset
  kind `'component'` and its type names, and the chat tool `read_component`. The owner may rename them in a later
  change.
- **Kept for other reasons:** the CSS cascade layer `@layer components` (renaming it changes exported bytes), the
  route-budget key `components` (its history ledger is keyed by name; only its page path moved), the
  `/craft/components/` routes (titles changed, URLs not), the `test:components` script and `test/unit/components/`
  (one test requires a script per test folder, and a nightly workflow names the folder), React UI component names,
  and platform words (`encodeURIComponent`).
- **No forwarding for the agent files.** `/agents/components/*.md`, `/agents/reference/components.json` and
  `/components.md` return 404. HTML pages redirect; the static host cannot redirect a `.md` or `.json` file.
- **The published manifest schema moves to `layout.manifest.schema.json` with no stub** at the old URL.
- **No conversion on read:** Studio layouts saved before R8 lose their purpose, frame and content; older
  `.lattice-component.zip` packages fail validation; the lint rule `deck-wide-component` is now `deck-wide-layout`.
- **Path-only gate edits, listed for the card:** the owner merge gate's visual-surface folder list (both sources and
  the generated hook), `tools/quality-areas.js`, `.dependency-cruiser.cjs`, `tools/affected-tests.js`,
  `tools/work-kinds.js`, `lefthook.yml` (a glob, plus a keep marker on a history comment), and the watched paths in
  `.github/platform-suites.json`, `publish-kits.yml`, `studio-e2e-nightly.yml` and `webkit-baselines-nightly.yml`.
  The checker found the merge gate had stopped holding `lib/layouts/**`; a test now requires every folder in that
  list to exist.
- **A new retired census rule, `layout-path-alternations`,** catches `components` inside a regex group, the shape
  the plain path rule missed. At the base commit it finds 10 lines, one of them a real bug: the docs site stopped
  warming the engine for layout pages.
- **Pixel check:** the galleries regression gate matches the pre-R8 baseline on every render (status and worst
  fraction equal).

### 6.7 Calls made while doing R9 and R10 (open to the owner on the card)

- **Prose changes by meaning, not by word.** Kept as they are: Mermaid's own `theme` (its `themeVariables`, the diagram
  gallery), the React UI kit's `component` and `theme` (`docs/src/components/ui/`, `test/unit/ui-kit/`), general English
  in `engineering/kit/**` and `.github/instructions/**`, and old key names where a dated record quotes the keys of its
  time.
- **CSS comments that ship in `dist/lattice.css` kept their words through R10; R11 edits them.** The owner's 26B retired
  "backdrop" everywhere outside dated records, CSS comments included. Only comments change: every minified bundle
  (what an export embeds) is byte-identical, and the unminified `dist/lattice.css` that the Marp kit and the package
  ship differs in comments alone.
- **The recorded tour and lesson lines keep the old words** ("component", "theme" for the colors, "preset"). Each
  has a voice clip that must match its text, and new clips need the paid speech service; the lines are listed in
  `followups.d/4403-p3-tour-voice-preset-word.md`.
- **The four decisions are Purpose · Layout · Content · Theme.** In `lib/concepts`, the old component join folds into
  the Layout node, so no second "layout" id exists.
- **Narrowed retired patterns.** `prose-theme` retires per/cross/multi/hand/derived-theme only, since "theme tokens" can
  be right again now that a theme sets tokens. `prose-preset` retires deck/deck-look/built-in preset. `four-decisions`
  retires the old model names; plain "four axes" stays (board labels, card-tag axes).
- **The CI step reads `git ls-files`.** A file a PR adds is tracked, so the step sees it; an untracked local file is
  not checked. Failing case shown: a planted "component" in a tracked file exits 1.
- **The Marp export bytes changed, and the owner signed them off** (2026-12-21, "ok 23"): `themes/` → `palettes/`,
  `--backdrop-*` → `--finish-*`, the README's words, and the deck settings keys. The slides render pixel-identical.
- **Quotes stay verbatim.** A Markdown quote line (`> …`) in a decision record keeps the words that were said, the
  owner's included, even where it uses a retired word. The map's `quotesKept` holds them, and `--check` prints how many it
  passed over. R9 had rewritten 125 quoted lines; they are restored.
- **The deck fact `components` keeps its name.** It is in the published facts catalog (`lib/core/deck-facts.lock.json`),
  like the other contract names in §6.6.
- **Breaks that ship with no conversion** (each listed in §6.5 or §6.6): a Studio layout saved before R8 keeps its old
  manifest keys, a `.lattice-component.zip` keeps its name, a Studio finish saved under an axis word collides with that
  axis, and the agent `.md`/`.json` URLs and the old manifest schema URL have no forward. Lattice is not GA.
- **The word "backdrop" is retired too (R11, the owner's call, 2026-12-22: "26B").** The key, the classes and the paint
  layer were renamed in R7; R11 renames the rest of the word, by what it meant, and the census rule `backdrop-word`
  keeps it out:
  - the finish's paint layer, and prose that meant the finish itself, say **finish layer** or **finish**;
  - the colour behind ink, as the contrast tools and their docs used it, says **background**;
  - the `finish-override:` group of strength, clearance and spotlight (a Foundry finish's fifth layer) is
    **`restraint:`**, the name its Studio hint and its record (2026-07-01) already used. A finish saved, packaged or
    written into a deck's `finish-override:` before the rename still says `backdrop`: `coerceRecipe` and
    `mergeFinishOverride` read it once, as `restraint`, and write `restraint` back;
  - pdf-compose's report reasons are `finish-layer-*` and its count is `finishLayers` (the reasons and count are
    read only by this repo's tools and tests);
  - the chart finishes' quieter fill for a mark that carries text is `text` / `edgeText`, after its tokens
    (`--finish-text-*`, `--finish-edge-text`);
  - calco's option for a slide that reads the paint behind it is `paintBehind`, and its decorative layers are
    `decorative`.
  Kept: the platform's own words (`backdrop-filter`, `::backdrop`, Tailwind's `backdrop-blur`, a modal's or
  lightbox's backdrop, OOXML's `CT_Backdrop`, Marp's `backdropSelector`), the retired key's handlers and tests, the
  dated record names that contain the word, and the Settings search synonym a reader may still type. The `raster-backdrop`
  contrast exemption is now `raster-background`.
- **Old `/components/…` links redirect in the browser** (a static page that bounces to `/layouts/…`), not with an HTTP
  301: the site is static.

## 7. Risks

- **Every open branch conflicts** (the owner chose normal flow, no freeze). The script is the
  mitigation: merge `main`, re-run the script, commit.
- **A blind replace corrupts a third-party word.** The skip list in §2 is tested: the script's own
  test runs it over fixtures that hold each kept word.
- **Stored decks outside the repo** (Drive, local Studio storage) carry the old keys. The Studio fix
  on open and the lint `--fix` cover them; nothing renders the old form silently.
- **Context.** One session may not hold the whole sweep. Each commit is self-contained and passes the
  gates alone, so a relay can pick up at any commit.
