---
status: proposed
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
- `lib/core/deck-settings.js` (`key: 'theme'`, label "Theme", `themeNames`, rule `unknown-theme`),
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
5. `cover-layout:` → `cover:` (owner, 2026-12-20): it picks the cover's composition, which is a
   variant of one layout, not a layout.

### 3.5 The four decisions

"The four axes" (75 mentions in 52 files) → "the four decisions": Purpose · Layout · Content · Theme.
`design/concepts.md` is rewritten around them. The manifest fields follow (owner, 2026-12-20, §6
item 2): `function` → `purpose`, `form` → `frame`, `substance` → `content`.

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

**Hand-written work** (not search and replace) is kept to the parts that change behavior: the
finish key's two new axes, a theme's default palette, the stale-key lint rule and its fix, the Studio
fix on open, the bridge mapping, and the site redirects.

**Proof** (HARD RULE #23: each claim names its surface):

1. **Pixels.** `node tools/regression-gate.mjs` over every committed golden: zero unblessed drift.
   A rename that moves a pixel is a bug.
2. **Gates.** `npm run build`, `build:check`, `npm test`, `npm run test:integration`, `npm run lint`,
   all on this repo's own build.
3. **No stale word.** `node tools/rename-vocabulary.mjs --check` exits 0.
4. **Studio.** Open a deck written with `theme: indaco` and `backdrop: 40 clear`; it is rewritten and
   renders as before. Screenshot attached.
5. **Site.** The renamed pages at 1440, 820 and 390 px, and an old `/components/` link redirecting.
6. **Marp export.** A demo deck exported and opened in marp-cli renders in its palette, dark and
   light, sent to the owner before merge (export bytes change in the bundle's front matter).

## 5. Slices: one branch, one PR, one commit each

One session's line of work is one PR with one commit per item (`workflow/branches.md` §Batch a
session's slices). If the session runs out of context, the next one takes the baton on the same branch
(HARD RULE #31). One `checker` reviews before commit (blast radius: `lib/core`, `lib/engine`, a
multi-file refactor).

| # | Commit | Kind |
|---|---|---|
| R1 | This record, accepted; the script, its rule map and the dry-run report | tool |
| R2 | Free "layout": the bucket → `arrangement`, the Form word → Frame | script |
| R3 | Palette: `theme:` → `palette:`, `themes/` → `palettes/`, exports, settings, Studio, Foundry | script + hand |
| R4 | Stale-key lint rule with `--fix`, Studio fix on open, Marp bridge mapping both ways | hand |
| R5 | Theme: `preset:` → `theme:`, default palette per theme, "built-in finish" | script + hand |
| R6 | Finish: `backdrop:` → `finish:` axes, `backdrop-*` → `finish-*`, the finish layer | script + hand |
| R7 | Layout: `lib/components/` → `lib/layouts/`, identifiers, manifest fields, `cover:`, catalogs, routes with redirects, skills | script + hand |
| R8 | Prose: the four decisions, `design/concepts.md`, every doc, the site, decision records, `AGENTS.md`, `CLAUDE.md`; one changeset | script + review |
| R9 | The CI `--check` step; evidence: regression run, gate output, screenshots, Marp renders | gate + proof |

## 6. Owner decisions on the open items (2026-12-20, via the command center)

Recorded verbatim on #4273 with their event ids.

1. **A permanent gate: yes.** "Yes, add the CI step": CI runs `rename-vocabulary.mjs --check`, so a
   retired word cannot come back (slice R9 adds the step).
2. **The manifest fields: rename them in this PR.** "Rename in this PR", on the option: prose field
   `purpose` → `description`, then `function` → `purpose`, `form` → `frame`, `substance` → `content`,
   in all 52 layout manifests and the code that reads them, by the rename script. This reverses the
   earlier recommendation to keep them. **One collision is still open:** every manifest already has
   a `description` field with different text (`columns`: "Two components side by side…"), so the
   prose `purpose` (a one-line "Use when…") needs another home before `function` can take its name.
   The options, as put to the owner, are on #4273.
3. **Shared labels: yes, the same week.** "Yes, same week": `area:components`, `area:theme`,
   `area:theming`, `themes` and the issue template's dropdown take the new words when the rename
   lands.
4. **`cover-layout:` → `cover:`: yes.** "Yes, cover:" (§3.4 step 5 is decided).

## 7. Risks

- **Every open branch conflicts** (the owner chose normal flow, no freeze). The script is the
  mitigation: merge `main`, re-run the script, commit.
- **A blind replace corrupts a third-party word.** The skip list in §2 is tested: the script's own
  test runs it over fixtures that hold each kept word.
- **Stored decks outside the repo** (Drive, local Studio storage) carry the old keys. The Studio fix
  on open and the lint `--fix` cover them; nothing renders the old form silently.
- **Context.** One session may not hold the whole sweep. Each commit is self-contained and passes the
  gates alone, so a relay can pick up at any commit.
