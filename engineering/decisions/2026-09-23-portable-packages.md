---
status: proposed
summary: One package shape for themes, components, finishes and motion — a folder named for the item, a manifest that owns the name, and role-named files — read by one pure spine that the build, the engine, the CLI and the Studio all call. The repo folder, the exported zip and the Studio record hold the same files. Data files are always gated; a package carrying JavaScript needs the user's consent, pinned to the code's hash, and runs contained. Shipped names are reserved. The CLI gains list / add / export / remove over a user-global ~/.lattice.
---

# Portable packages — one shape, one spine, four kinds

> **Proposed.** Nothing here is built. The owner settled the four forks on
> 2026-09-23 (§9); §8 lists the order of work.

## 1. The symptom

Lattice ships four kinds of reusable design asset — **themes, components,
finishes and motion** — and the Studio's Fabricate can make all four. Each kind
has a different shape in each of the three places it can live, and nothing
converts between them:

| Kind | In the repo | In the Studio (IndexedDB record) | In an exported `.zip` |
|---|---|---|---|
| Theme | flat `palettes/<name>.css` + `<name>.manifest.json`; four separate folder walks read it | CSS + `essentials` | `<name>.css` + an envelope `manifest.json`; no theme manifest |
| Component | `lib/components/<bucket>/<name>/` with `.manifest.json`, `.styles.css`, `.docs.md`, `.gallery.md`; `loadAll` walks it | manifest fields + CSS + skeleton | `<name>.css` + `<name>.skeleton.md` + envelope — the repo's file names differ |
| Finish | a hand-kept row in `FINISH_REGISTER`, hand CSS in the shared `base.finish.css`, a hand-kept mirror in `finish-catalog.ts`, and a *second* hand-kept copy as a recipe in `BUILTIN_FINISH_RECIPES` | recipe + generated CSS | `<name>.finish.css` + `<name>.recipe.json` + envelope |
| Motion | none — examples live inline in decks | spec + poster + art (`kind:'scene'`) | `<name>.scene.json` + SVGs + envelope |

The consequences are concrete, and each was confirmed in source:

- **Exports lose items.** The Markdown export passes an empty component list
  (`share-export.ts:772`), so a saved component's styling disappears. The Marp zip
  fetches a saved theme from the site's shipped themes, finds nothing, and falls
  back to `indaco` without a word. The `.lattice` project file embeds no package at
  all, although `2026-06-16-lattice-export-format.md` §3b specified that it would.
- **The CLI can't use anything made in the Studio.** It reads themes only from its
  own install folder (`lattice-emulator.js:938`), and a component or finish reaches
  it only as CSS pasted into the deck. The theme zip's README tells the user to
  "drop `<name>.css` into a deck's `palettes/`"; the CLI has no such lookup.
- **A saved theme can hijack a shipped one.** `saveStudioTheme` accepts any valid
  slug, and `StudioShell.tsx:2945` checks saved themes first, so a theme saved as
  `indaco` re-skins every deck in the workspace that says `palette: indaco`. Finishes
  guard against this (`RESERVED_FINISH_NAMES`); themes, components and motion don't.
- **Registration is four different chores.** A theme is a file drop plus a
  rebuild. A component is a folder plus a rebuild. A finish is four hand edits in
  four files, kept aligned by rot-guard tests. Motion can't be registered at all.
- **The duplicated finish definition has already produced a bug.** On the print
  face, `halo` and `nimbus` paint solid slide color over their own wash, so the
  committed `examples/finish-backdrops.pdf` shows no accent at all on those two
  slides (pixel-sampled: pure white plus a gray rim). The Studio generator repeats
  the same layering (`finish-generate.ts:344`), so a Studio-made mesh or vignette
  finish very likely prints the same way. That second claim comes from reading
  the code, not from a render.

## 2. What already exists to build on

- **Identity is already decided for themes.** `2026-08-16-theme-identity-ownership.md`
  §4: *the manifest owns the name*; the filename and `@theme` are projections a gate
  verifies (`checkThemeIdentity`), and identity is **passed, never searched for**
  (`ThemeStore.add(name, css)`). This note generalizes that rule; it does not
  replace it.
- **Components already have the target folder shape**: `<name>/<name>.<role>.<ext>`.
  All 71 manifests' `name` equals their folder name today. That agreement comes
  from discipline, not a gate: nothing checks it.
- **One schema gate already spans every manifest family**: `tools/manifest-schemas.js`
  `FAMILIES`. It checks shape and coverage, not identity.
- **The Studio already has one store and one zip format** for all four kinds:
  `asset-store.js` with `kind` = `theme` / `component` / `finish` / `scene`, and
  `lattice-asset/1` in `asset-bundle.ts`. The *idea* of a shared spine is already
  there; the shape is simply different from the repo's.
- **The Studio already derives a finish's print face from a recipe**
  (`finish-generate.ts`), and the Library's import already throws away a zip's
  finish CSS and `saveStudioFinish` regenerates it from the recipe (`Library.tsx:498-501`). The recipe
  is already the source for user finishes; only shipped finishes are hand-written.

## 3. The model

### 3.1 A package is a folder

```
<name>/
  <name>.manifest.json        required — owns the name, declares the type
  <name>.<role>.<ext>         the files the kind's descriptor names
```

The repo folder, the unzipped export and the Studio record all hold **the same
files under the same names**. A zip is that folder zipped — no envelope, no
renaming. A bundle zip is several such folders under `<type>/`.

### 3.2 The manifest owns the name

- `name` in the manifest is the identity. The folder name and every file's
  `<name>.` prefix are **projections**, and one gate checks them for every kind,
  not only themes.
- **Why not the filename?** A filename is the first thing to change in transit:
  a browser saves `brand (1).zip`, a user renames a folder, and the Studio's
  IndexedDB has no filenames at all. The manifest travels inside the package. On
  import the spine reads the manifest and **writes the projections to match it**;
  it never trusts a filename.
- The manifest gains two fields: `"type"` (`theme` | `component` | `finish` |
  `motion`) and `"format": 1`. A repo folder implies its type by where it sits,
  but a loose zip does not. `kind` is **not** used, because frame and tile
  manifests already use `kind` for a domain value (`root`, `surface`, …).

### 3.3 One descriptor per kind

The spine knows the four kinds through a small table: the root folder, the role
files, and which gate each file passes. Adding a kind means adding a row.

| Type | Repo root | Required files | Optional files |
|---|---|---|---|
| `theme` | `palettes/` | `manifest.json`, `.css` | `.essentials.json` (the Studio's inputs, so a theme reopens for editing) |
| `component` | `lib/components/<bucket>/` | `manifest.json`, `.styles.css`, `.gallery.md` | `.docs.md`; `.transform.js`, which makes it a **code package** (§3.5) |
| `finish` | `lib/finishes/` (new) | `manifest.json`, `.recipe.json` | none. The CSS is generated from the recipe (§3.6) |
| `motion` | `lib/motion/` (new) | `manifest.json`, `.scene.json`, `.poster.svg` | `.art.svg` |

The Studio's component `skeleton.md` becomes `gallery.md`, which is what the repo
already calls the same file. Motion takes the name `motion`, not `scene`, because
`scene` already names a component, a frame and a slide class.

Build outputs (`.gallery.*.pdf`, generated finish CSS) are **not** package
files: they don't travel, and the build regenerates them.

### 3.4 One spine, thin adapters

```
lib/packages/                pure, no fs, bundles into the browser (like resolve-finish.js today)
  kinds.js                   the descriptor table (§3.3)
  read.js                    files → validated package: schema, identity, per-file gates
  write.js                   package → files, with projections rewritten from the manifest
  index.js                   packages → the generated index; the add / list / remove registry
```

Each surface adds only the input/output it needs:

| Surface | Adapter | Operations |
|---|---|---|
| **Build** | fs folder walk | discover every shipped package, gate it, and write **one** `packages.generated.json` |
| **Engine** (npm API) | none — in memory | `packages.add(pkg)`, `packages.list({type})`, `packages.remove(type, name)` |
| **CLI** | fs + zip (`jszip` is already a root dependency) | `lattice packages list \| add \| export \| remove` (§6) |
| **Studio** | IndexedDB + zip | the Library's existing import / export / edit / delete, moved onto the spine |

`packages.add` dispatches on type: a theme calls `ThemeStore.add(name, css)`; a
component or finish appends its sanitized CSS and adds its name to the lint
vocabulary; a motion package registers nothing in the engine (§5). This one call
replaces the hand merging `StudioShell.tsx:1856-1872` does today to teach the
linter and pickers about saved names.

The generated index **replaces** `FINISH_REGISTER`, `finish-catalog.ts`, the theme
catalog and the four theme folder walks. It does **not** replace the component
catalogs the build derives from manifests (stage catalog, chart registry, guide
handles). Those are projections of a manifest's *contents*, not registration,
and they keep working. `loadAll` becomes a thin wrapper over the spine's walk.

### 3.5 Trust: data is gated, code needs the user's consent

28 of the 71 shipped components carry a `.transform.js`, wired in by a static
`require` in a generated registry. The owner chose to let portable packages carry
JavaScript too (§9 Q4), behind a trust prompt, so charts and other transform
components can be shared. That splits every package into two tiers.

**Data files: always gated, never prompted.** CSS, JSON, Markdown and SVG pass
their gate on every import: CSS through the existing theme/component gates and
then `sanitizeStyleText` (HARD RULE #22), SVG through the slide sanitizer, JSON
through the kind's schema. A data-only package imports without a prompt. Imports
get the same size caps `.lattice` already enforces (`lattice-file.ts:18-19`);
today `asset-bundle.ts` has none.

**Code files: consent, then containment.** A package holding a `.transform.js`
is a **code package**, and every surface treats it the same way:

1. **Consent, pinned to the bytes.** Import shows the code files and asks. The
   answer is recorded against a SHA-256 of the code, so an updated package asks
   again. The CLI takes `--trust` or an interactive yes, and a non-interactive
   render of an untrusted code package **fails with the package named**. It never
   silently renders the component without its transform.
2. **A narrow contract, not the engine's internals.** A shipped transform imports
   engine modules freely. A user transform can't, because it runs across a message
   boundary. It receives the slide's data and returns an HTML string, which is
   async and time-limited. Contract v1 needs its own design pass (phase 6); the
   existing shipped transforms are the test corpus for how much it must carry.

   **Measured after this note merged: as written, the contract fits none of the 28
   shipped transforms.** Every one imports engine code. Counting the component
   transforms that import each helper:

   | Helper | Transforms | What it gives them |
   |---|---|---|
   | `transform-utils` | 21 | the chart family's shared string helpers |
   | `cartesian` | 15 | scales and axes |
   | `mark-detail` | 15 | per-mark interactive detail |
   | `svg-label` | 13 | label placement |
   | `html-lists` | 11 | walking the authored Markdown lists |
   | `svg-legend` | 10 | legends |
   | `coda` | 6 | a slide's trailing key-insight and source beats |

   And three need a live page, not a string:
   - **`state-chart`** measures its own layout with `getBoundingClientRect`
     (`state-chart.transform.js:792`), so it can't run anywhere that doesn't
     lay out text.
   - **`scene`** and **`team-profile`** have a runtime half that walks the rendered
     slide with `querySelectorAll`.

   So a useful contract v1 is not "data in, HTML out" alone. It must hand the
   sandboxed transform a **helper toolkit** across the message boundary: at
   least parsing, scales, axes, labels and legends, and a way to measure text.
   That toolkit is a published API, which means its surface, versioning and
   who may call what are phase 6's first design question, ahead of the sandbox
   itself.

   (Re-derive the table with a `require`/`import` scan of
   `lib/components/*/*/*.transform.js`, `_`-prefixed folders excluded; the DOM
   list with a grep for `document.`, `querySelector` and `getBoundingClientRect`,
   excluding comment lines.)
3. **Output is sanitized like any other untrusted markup.** A transform's HTML goes
   through `sanitizeSlideHtml` before it reaches a slide. The transform can't
   inject what an author couldn't have typed.
4. **Containment, per surface. Neither half is verified yet:**
   - **Studio:** a sandboxed iframe without `allow-same-origin`, so the code gets
     an opaque origin: no IndexedDB, no cookies, and no reach into the user's
     OpenRouter OAuth key (HARD RULE #24), under a `default-src 'none'`
     content-security policy, with the package itself in a worker, because a
     sandboxed frame can still navigate itself. Built and proven on the real Studio
     with a network log (`2026-09-24-code-package-contract.md` §10).
   - **CLI:** first designed as a child process under Node's `--permission` model.
     **Measured on our floor (Node 22.22): it blocks the filesystem and subprocesses
     but not the network** — `fetch` succeeded under `--permission`. So the owner chose
     a locked Chromium page instead, and it is built and measured: two walls, each
     stopping 34 hostile vectors alone, over Chromium's OS sandbox where the machine
     allows it (`2026-09-24-code-package-contract.md` §4 and §9).

**The cost the owner accepted.** Every code-package import becomes a security
decision a user has to make, and the CLI can't fully contain what they approve.
Phase 6 is critical, novel, high-blast-radius work, so it gets the full
adversarial trio (HARD RULE #25) on what actually ships. Code packages come
**last** in §8 so that none of phases 0–5 waits on it.

A shipped code package **can** be exported under this model. Its transform is
then held to the user contract on re-import, so a shipped transform that reaches
into engine internals exports as data-only until it's ported to the contract.

### 3.6 Finishes: the recipe is the source

Each finish is one `recipe.json`, and one generator (`lib/finishes/finish-generate.js`,
formerly the Studio's `finish-generate.ts`) writes both faces of its CSS. That deletes the hand-written
presets in `base.finish.css` and `BUILTIN_FINISH_RECIPES`, the hand-kept catalog, and the
rot-guard tests that kept them aligned. It also moves the print-face fix into one
place. The rule that fix follows: only the **bottom** full-bleed layer may end on
solid slide color. Every layer above it must end on the same color at zero
opacity, or be a hard-edged pattern.

**Resolved (2026-09-26, §10 phase 2):** the vocabulary grew four terms and the
build now generates all nine. The risk as first stated: the recipe vocabulary may not express every
detail of the 9 hand-written presets (`none` is the tenth register value and paints nothing). The first step of that phase is a
pixel-diff of generated against hand-written CSS for all 9. Anything the
vocabulary can't express either becomes a new vocabulary term or stays behind as
an explicit, gated hand-CSS exception. It is never dropped silently.

### 3.7 Names: shipped names are reserved, per type

- Names are unique per type. A theme and a finish may both be called `atrium`,
  because they never share a namespace.
- A user package may **not** take a shipped name of the same type. On import the
  spine renames the clash to `<name>-custom` and says so. That is today's finish
  rule, generalized; the reserved list comes from the generated index, so it can't
  drift the way `RESERVED_FINISH_NAMES` did.

## 4. Decks and exports

A deck names a theme, component or finish by name. Every export carries the
**user** packages the deck uses; shipped packages ride with the engine.

| Export | Change |
|---|---|
| `.lattice` project | gains `packages/<type>/<name>/…`, the same folders. This finally delivers `2026-06-16` §3b |
| Markdown | embeds used components as well as the theme and finish (fixes the `[]`) |
| Marp zip | bundles a user theme's CSS instead of falling back to `indaco`, and bundles component CSS |
| PDF / HTML | unchanged. They already bake in the CSS and the transforms' output |

A **code package** can ride only in a `.lattice` file, because Markdown and a Marp
zip can carry CSS but not a transform. Those two exports name the component they
couldn't carry and warn, rather than shipping a deck that silently renders it
without its transform.

## 5. Motion is the deliberate exception at the deck level

A deck **inlines** its motion (poster SVG plus an ```` ```anima ```` fence) and never
names it. That is why a Studio-made motion already renders from the CLI. We keep
that: a motion package is a library item that *Insert* copies into the deck, not a
dependency the deck looks up. Deleting a motion package therefore never breaks a
deck, and the package format still gives motion what it lacks today: a home in
the repo, a manifest, a zip that matches the folder, and a place in `list`.

## 6. The CLI

```
lattice packages list   [--type theme|component|finish|motion]   shipped + installed, with a SOURCE column
lattice packages add    <file.zip | folder> [--replace]          gate, then copy into the store
lattice packages check  <file.zip | folder>                      gate only; install nothing
lattice packages export <type>/<name> [-o file.zip]              zip one package (a shipped code package is refused)
lattice packages remove <type>/<name>                            installed packages only; shipped are read-only
lattice packages trust  component/<name> [--yes]                 approve an installed code package's code
lattice packages untrust component/<name>                        withdraw that approval
```

`add --trust` approves a code package's code without a prompt. A render that uses a code package
the user has not approved at its current SHA-256 fails with its name (contract note §9).

**Where the CLI keeps user packages:** a user-global `~/.lattice/packages/<type>/<name>/`,
overridable with a `LATTICE_HOME` environment variable (so CI and tests can point
it at a fixture) and, for one run, with a `--packages <dir>` flag. The owner chose
this over a project-local folder (§9 Q3): install once, use in every deck.

**The cost, and what pays it down.** The same deck can render differently on two
machines, and a CI job sees none of a user's packages unless it is given them.
Two things carry that cost:

- **Exports carry the packages a deck uses** (§4). A `.lattice` file, a Markdown
  export and a Marp zip all render on a machine without the author's
  `~/.lattice`.
- **A render that names a package it can't find fails with the name and the
  command that installs it.** It never falls back to another theme, which is
  exactly what the Marp zip does today and exactly what §1 calls a bug.

A project-local folder can be added later as a second, higher-priority search
root without changing the package format.

**No `edit` command.** A package is plain text in a folder, so an editor is the
editing tool. A `lattice packages check` that runs the spine's gates is the one
addition worth having.

## 7. Deliberately not built

Each is cut because nothing in §1 needs it, and each one would be a permanent cost:

- **Per-package versions and a dependency resolver.** The only dependency between
  packages is a theme's `extends`. It resolves by name, and an export bundles a
  user parent alongside its child.
- **A remote registry, marketplace, `install` from a URL, or package signing.**
- **Forms (frames, cells, tiles) as portable packages.** They are the engine's
  own structure, not user content. They may reuse the spine's walk later.

## 8. Order of work

Each phase ships on its own and leaves the tree green.

0. **Standalone bug fixes.** These don't wait for the spine: the Markdown export
   dropping components, the Marp theme fallback, theme and component name
   shadowing, zip size caps, and the halo/nimbus print face (export sign-off with
   dark + light renders, per the Quality Bar).
1. **The spine core** (`lib/packages/`), the manifest `type`/`format` fields, the
   identity gate for every kind, and `packages.generated.json`. Themes and
   components are discovered through it, and no file moves yet.
2. **Finishes become packages** (`lib/finishes/<name>/`), with the generated CSS
   and the pixel-diff described in §3.6.
3. **The Studio store and zip move onto the spine.** Old `lattice-asset/1` zips
   still import through a one-way reader.
4. **CLI `packages` commands** over `~/.lattice`, and `.lattice` embedding.
5. **Themes into folders** (§9 Q2), and a shipped motion library seeded from the
   example decks.
6. **Code packages** (§3.5): the transform contract v1, consent pinned to a hash,
   and the Studio iframe and CLI child-process containment, with the full
   adversarial trio on what ships. Last, so that no earlier phase waits on it.

## 9. Owner decisions (settled 2026-09-23)

1. **Identity: the manifest's `name`.** Filenames and folder names are checked
   copies, and import rewrites them from the manifest. This extends the 2026-08-16
   theme rule to every kind.
2. **Themes move into `palettes/<name>/` folders**, like every other kind. Measured
   cost: 67 non-test source files reference a theme path (`grep -rlE "palettes/[${a-z'\"\` ]|'themes'|\"themes\""`
   over `lib tools docs/src lattice-emulator.js build-css.js`, `.js/.mjs/.ts/.tsx/.astro`,
   tests excluded; counting tests, JSON, YAML and shell raises it to about 150). The published `./palettes/*.css`
   import path survives through an `exports` remap to `./palettes/*/*.css`.
   Scheduled for phase 5.
3. **The CLI keeps user packages in a user-global `~/.lattice`**, not a
   project-local folder. §6 records the reproducibility cost and what pays it down.
4. **Portable packages may carry JavaScript behind a trust prompt**, not data-only.
   §3.5 records the design, and the measured limit: Node 22's `--permission` doesn't
   block the network, so in the CLI the prompt is the real boundary.

## 10. Progress

Each line names what landed, where, and what is still open. §1 stays as written:
it is the record of what was wrong.

- **Phase 0, export and shadowing fixes: done.** The Markdown and Marp exports
  carry the saved components a deck uses (`StudioShell.tsx` `usedLocalComponents`
  feeds both the preview and `ShareSheet`). The Marp bundle writes a saved theme's
  own CSS and fails with the theme's name when it can't bundle one; the `indaco`
  fallback is gone (`deck-export.js` `exportMarp`). Shipped theme and component
  names are reserved and a clash saves as `<name>-custom`
  (`library/reserved-names.ts`, fed by the generated `SHIPPED_THEME_NAMES` and the
  stage catalog's `COMPONENT_NAMES`), and a record saved under a shipped name before
  the guard no longer overrides the shipped item. Asset-zip import has the same size
  caps as `.lattice` import (`zip-limits.ts`).
- **Phase 0, the halo/nimbus print face: done, pending the owner's export sign-off.**
  `base.finish.css` now states THE BOTTOM-LAYER RULE: only the bottom full-bleed
  layer ends on solid `--fin-canvas`, and every full-bleed layer above it ends on
  `rgb(from var(--fin-canvas) r g b / 0)`. Halo's vignette and nimbus's top three
  blooms and vignette follow it, and so does the Studio generator
  (`finish-generate.ts` `fadeClear`). Corner and strip patches (ledger's fold,
  strata's hairline) keep their solid end: in print a zero-opacity end fades
  faster, because PDF rasterizers interpolate color and opacity separately, and a
  small patch hides nothing. `test/unit/css/finish-bottom-layer.test.js` checks
  every shipped preset. Measured with poppler and Ghostscript: the halo spotlight
  core goes from 255,255,255 to 246,250,252 in light, and a nimbus bloom from
  255,255,255 to 235,243,248. The vignette rim reads 2 to 4 levels lighter than
  before, for the same interpolation reason.
- **Phase 1, the spine core: done.** `lib/packages/` holds `kinds.js`, `read.js`,
  `write.js`, `index.js` and the build's walk `fs.js`. Themes and components are
  discovered through it: `loadAll`, the theme catalog, `listThemeManifests` /
  `listThemeFiles` and the new `checkPackageIdentity` share the one walk, and
  `tools/build-packages-index.js` writes the committed `packages.generated.json`
  (33 themes, 71 components, 28 of them code packages). The component schema accepts
  `type` and `format`, **optional in the repo**, where the folder implies the type;
  `write.js` stamps both on every package it writes, so a loose zip says what it is.
  Stamping all 104 shipped manifests would be churn with no reader today. The THEME
  schema does not take them yet: `manifest-schema-equivalence.test.js` pins that
  schema's exact mutation corpus and requires every property to be carried by a
  shipped theme, so the fields land in phase 5, when every theme manifest is rewritten
  into its folder anyway. Until then a Studio-exported theme's stamped manifest is a
  valid package but not yet a valid `palettes/` manifest; phase 3 or 5 strips or accepts
  the two fields.
  Writing the failing arm of the identity gate found a real gap: a renamed component
  folder didn't fail anything, it vanished, because the walk only looked for
  `<folder>/<folder>.manifest.json`. `loadAll` had the same blind spot. The walk now
  lists a folder's lone manifest whatever its prefix, and the strict read names the
  mismatch. The rest of the tool walks over `palettes/` (contrast audits, the scorecard,
  the docs portal) still read the folder directly; phase 5 moves them onto the spine
  when themes become folders.
- **Phase 2, finishes become packages: done, pending the owner's export sign-off.**
  (The registration half landed first; the CSS half is the last paragraph of this entry.) Each of the 9 presets is now
  `lib/finishes/<name>/` (manifest: name, label, blurb, picker swatch, `order`;
  plus `<name>.recipe.json`). `tools/build-packages-index.js` generates
  `lib/finishes/builtin-finishes.generated.js`, and `FINISH_REGISTER`, the lint vocabulary,
  the Studio's `finish-catalog.ts`, `BUILTIN_FINISH_RECIPES` and `RESERVED_FINISH_NAMES` all
  read it. That removed three of the four hand registrations. The fourth, the CSS,
  stayed hand-written in `base.finish.css` until the CSS half below.

  **The §3.6 pixel-diff, run before any CSS moved.** Each preset was rendered through
  the CLI twice, once with the hand CSS and once with `generateFinishCss(recipe)`,
  and compared per slide (share of pixels differing by more than 2%). The first pass
  exposed recipe DATA drift, now fixed in the packages: halo's spotlight sat in the
  corner instead of at 50%/42%, loom's glow on the wrong side, and meridian's and
  halo's texture pitches were one pixel off. So "Start from preset" in the Studio did
  not reproduce those presets. After the fix, with no ghost glyph:

  | preset | print light | print dark | screen light | screen dark |
  |---|---|---|---|---|
  | atrium | 0.60% | 0.60% | 0.62% | 0.62% |
  | meridian | 0.00% | 0.00% | 0.00% | 0.00% |
  | strata | 0.50% | 0.49% | 0.67% | 0.50% |
  | halo | 0.00% | 0.00% | 0.00% | 0.00% |
  | ledger | 0.00% | 0.00% | 0.38% | 0.00% |
  | nimbus | 0.00% | 0.00% | 0.00% | 0.00% |
  | loom | 0.00% | 0.00% | 0.00% | 0.00% |
  | savile | 0.00% | 0.00% | 0.00% | 0.00% |
  | gallery | 0.00% | 0.00% | 0.00% | 0.00% |

  Three gaps the vocabulary can't close, and a fourth that only shows with a glyph:
  - **atrium**'s margin rule is 0.47cqi; the vocabulary's `bar` is ledger's 1.1cqi.
  - **strata**'s top hairline strip (`100% 0.31cqi`) has no wash term.
  - **ledger**'s screen fold is hand-tuned (22% to 65%); the generator's rich face is
    formulaic (19% to 60%).
  - **Text marks.** With the demo deck's glyphs (`Q3`, `AB`, `04`), meridian, savile
    and gallery differ on 5–6% of pixels: the shipped CSS anchors the ghost glyph to a
    corner with flex alignment, and the generator centers it and shifts it with a
    transform. A generated rule also uses `section.finish.finish-<name>` (two
    classes), which outranks the one-class deck overrides the demo deck relies on
    (`section.finish-meridian { --fin-mark-text: "Q3" }`), so it has to emit the
    shipped one-class selector.

  So generating the shipped CSS today changes exported bytes on five of nine presets.
  That is a direction call with a sign-off attached, so it is left for the owner; the
  follow-up names three ways forward.

  **The owner chose (a) on 2026-09-25, and it is done (2026-09-26).** The generator moved
  to `lib/finishes/finish-generate.js`, a CommonJS leaf the Studio re-exports with types
  (`finish-generate.ts`) and the build requires. `tools/build-packages-index.js` runs it
  over every recipe and rewrites a marked region of `base.finish.css`; the build runs that
  region step (`--finish-css-only`) before `lattice.css`, and `build:check` fails on a hand
  edit inside the region. `checkFinishPackages` now also fails on a hand-written preset
  rule outside it, which would win or lose against the generated one by source order. The
  generated rule keeps the shipped one-class selector and the shipped `-opaque` mirrors, so
  the OPAQUE FLIP and `finish-none` are untouched. The vocabulary gained the four details:
  mark `rule` (0.47cqi), `wash.hairline` (the `100% 0.31cqi` strip, exempt from the
  bottom-layer rule as a strip), `mark.anchor: "corner"` + `mark.inset` (flex alignment
  from the placement, no transform), and `edge.rich` (the fold's screen stop and accent).
  Two formula changes close the rest: the rich face lifts a texture by 2, not 3 (all seven
  shipped textures were +2), and the frame keyline is sized in `--_sec-1cqi` like the
  shipped gallery; gallery's recipe says intensity 14 (40%). The monogram now mixes at 9%
  like the numeral. Three slot values changed with no visible effect: meridian's glyph
  padding is `0 1cqi` (was `0 1cqi 0 0`; the extra left padding sits on the side the
  right-aligned glyph does not touch), halo's texture repeats (was `no-repeat`; the rings
  tile is the whole slide) and strata's bands sit `top left` (was `center`; the layer is
  `cover`). Re-measured against the hand CSS with the demo deck's glyphs, as the
  share of pixels differing by more than 2% and the largest channel difference:

  | preset | print light | print dark | screen light | screen dark |
  |---|---|---|---|---|
  | atrium | 0.00% · 0 | 0.00% · 0 | 0.00% · 2 | 0.00% · 2 |
  | meridian | 0.00% · 0 | 0.00% · 0 | 0.00% · 4 | 0.00% · 3 |
  | strata | 0.00% · 0 | 0.00% · 0 | 0.02% · 6 | 0.00% · 4 |
  | halo | 0.00% · 0 | 0.00% · 0 | 0.00% · 3 | 0.00% · 2 |
  | ledger | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 |
  | nimbus | 0.00% · 3 | 0.00% · 3 | 0.00% · 4 | 0.00% · 4 |
  | loom | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 |
  | savile | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 |
  | gallery | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 | 0.00% · 0 |

  What still differs is rich-face hand tuning that no one formula reproduces: meridian's
  duotone (11%, mid stop 48% vs 10%, 42%), strata's bands (7/5% with a 35% stop vs 8/7%,
  30%), halo's spotlight (85% × 75% to 62% vs 80% × 70% to 60%, where gallery's is the
  latter), atrium's glow (95% vs 90% tall), and nimbus's vignette (82% with 58/60% stops
  vs halo's 78% and 60/62%, the one print-face difference). Each is within 6 of 255 levels;
  adding a knob per preset for them would grow the vocabulary with terms only one preset
  uses, so they were left to the formula. `test/unit/core/finish-generate.test.js` pins
  the region and the four terms.
- **Phase 3, the Studio's zip on the spine: done.** A Studio export is now the package
  folder itself: `<name>/<name>.manifest.json` plus role files, or
  `<type>/<name>/…` in a bundle, with no envelope (`package-zip.ts`, through the spine's
  browser bundle `packages-core.generated.js` from `tools/build-packages-core.js`). A
  component's files take the repo's names (`styles.css`, `gallery.md`, not `.css` and
  `.skeleton.md`), and a finish ships its recipe only, since the CSS regenerates.
  `lattice-asset/1` zips still import through a one-way reader. Import trusts the
  manifest, not the file names: a folder saved as `harbor (1)` imports as `harbor`,
  and the toast says what was renamed or left out. A package carrying a
  `transform.js` is refused by name until phase 6. Each Studio record now carries
  what a package held that the record doesn't model (`PackageCarry`: the full
  manifest, a component's `docs.md`, a recipe's exact text). With that,
  `package-roundtrip.test.ts` shows repo package → zip → Studio → zip is
  byte-identical for a component, a theme and a finish, and
  `library-package-roundtrip.spec.ts` shows the same on the real Library.
  The carry lasts until the record is edited: the faculties save what they model and
  pass no carry, so an edited repo component exports without its `docs.md`. That is
  the safe direction, since an export never writes a stale manifest over an edit.
  A theme package's `essentials.json` is not CSS but becomes CSS when Fabricate
  reopens it, so import keeps only slug-named hex values from it (HARD RULE #22).
  Three things changed shape to get there. A finish or motion name may start with a
  digit (the Studio has always saved "2024 Launch" as `2024-launch`); a theme or
  component name, used bare as a `@theme` or a class, may not. The motion
  `poster.svg` is optional, because the Studio has always allowed a scene without one. The `@theme` helpers moved out of
  `parse.js` into `lib/palette/directive.js` (re-exported, API unchanged), so the spine's
  browser bundle is 15.7 KB instead of 63 KB.
- **Phase 4, the CLI's packages: done.** `lattice packages list | add | check | export
  | remove` (`lib/packages/cli.js`, dispatched from `lattice-emulator.js` before any
  render argument is parsed) works over `lib/packages/home.js`'s store:
  `--packages <dir>`, else `$LATTICE_HOME/packages`, else `~/.lattice/packages`.
  `add` runs the Studio's own gates, not a copy of them: the refusing rules moved into
  the leaf `lib/packages/import-gate.js`, the caps into `limits.js`, and the selector
  rename into `rename.js`, and the Studio's `import-gate.ts`, `zip-limits.ts` and
  `reserved-names.ts` now import those leaves. A shipped name installs as
  `<name>-custom` with its `@theme` or its selectors and gallery rewritten, a package
  with a `transform.js` is refused by name, and `add` will not overwrite an installed
  package without `--replace`.
  The render path looks up a theme it doesn't ship in the store, and fails with the name
  and the `add` command when it isn't there. An installed theme may import the base
  theme and nothing else, the Studio's own rule, so the two front doors refuse the same
  packages.
  An installed component's CSS is embedded into the deck with the Studio Markdown
  export's bridge (`lib/packages/render.js`), so the engine needs no second path for
  it; a component the deck already embeds keeps the deck's copy. `lattice` is reserved
  as a theme name, as the Studio reserves it. `packages export` of a shipped component
  works from a repo checkout only, because the npm package leaves galleries out.
  A `.lattice` project now carries the saved theme, components and finishes the deck
  uses as `packages/<type>/<name>/` folders (§4). They come back out through the
  Library's reader, and opening the file routes them through the one import funnel
  (`library/import-parsed.ts`, which the Library's `.zip` import uses too), so a
  project file is never a side door around the gates. A carried package that replaces
  a saved one of the same name keeps the old version in its history, and the toast
  says so.
  `jszip` moved from `devDependencies` to `dependencies`: the CLI reads and writes zips
  at run time (`packages add <zip>`, `packages export`, and the image-set `.zip` output).
  It used to arrive only through `pptxgenjs`'s dependency on it, which a strict installer
  such as pnpm does not expose to Lattice.
- **The adversarial trio on phases 0–4 (PR #2336).** A red team, a Munger inversion and an
  independent checker ran on what ships, and these findings were fixed before merge:
  - **Opening a `.lattice` overwrote saved assets.** A carried theme named `brand` replaced
    your saved `brand` in place, and every other deck of yours that said `theme: brand`
    changed with it. Opening a file now never writes over anything (`keepMine` in
    `library/import-parsed.ts`): an identical item is skipped, and a different one is saved
    under a free name (`brand-2`) that the opened deck is rewritten to use. A `-custom`
    rename reaches the deck the same way, and so does a workspace restore of a backup made
    before names were reserved. A `.lattice` no longer brings motion into the Library at
    all: a deck carries its motion inline (§5), so nothing needs it.
  - **A component could take a slide class the engine owns.** A package named `finish`,
    `print` or `dark` restyled every slide the engine stamps with that class. Those names
    are reserved for components as well: the deck linter's modifier vocabulary, every
    `section.<class>` in the engine's CSS and the `tint-*`/`mark-*`… families, generated
    into `lib/packages/reserved-classes.generated.js` and read by the CLI's registry and
    the Studio's save path.
  - **The CLI store was gated only at `add`.** A package unzipped into
    `~/.lattice/packages` by hand, or a `--packages` folder, rendered ungated. The render
    and `list` now run the same gate (`lib/packages/gate.js`).
  - **`add` said "added" for a theme no deck could use** (no `@theme` line). `add` now
    reads back strictly what it will install, the way the render reads it.
  - **The two front doors disagreed.** The CLI accepted a theme importing a shipped
    palette, which the Studio refuses, and only the Studio read a zip with its manifest at
    the root. Both now match the Studio.
  - **Smaller:** an old-format zip passed a theme's colors through unfiltered; a
    `.transform.JS`, `.mjs` or `.cjs` file rode along as an asset (any script now makes a
    code package); `export`/`remove` could not name a finish whose name starts with a
    digit; file names from a zip reached the terminal with their control characters; a
    finish saved before the print fix kept the defect until re-saved (its CSS is now
    regenerated from the recipe on read); a deck naming a component nobody has rendered it
    unstyled without a word (the CLI now warns); and the finish files called the recipe
    "the look" when `base.finish.css` is still what renders.
  What was found and deliberately NOT fixed here is in
  `followups.d/2336-p3-packages-trio-followups.md`.
- **Remote references in markup: done (follow-up items 2 and 3).** A package carries markup,
  not only CSS, in two places, and both could reach the network from the Studio origin.
  `lib/core/remote-ref.js` is the one predicate for both. A target is remote when it names a
  scheme other than `data:` or is protocol-relative; a relative path is not, because it
  resolves against the page that shows it. (That is looser than `css-scan.js` `urlIsLocal`,
  which holds a component STYLESHEET to `#fragment` and `data:` only.)
  - **A component's sample slide is refused on import when it fetches.** The gate RENDERS the
    gallery through the engine and reads the result with `remote-ref.js` `remoteRefsInHtml`
    in both the CLI (`lib/cli/gallery-gate.js`) and the Studio (`library/gallery-gate.ts`),
    refusing wherever that reader is unsure how a browser builds the markup. (Until Segno R4,
    2026-11-03, each half parsed it with its own spec parser: parse5, `DOMParser`.) It reads every element: an attribute that loads (`src`,
    `srcset`, `href` on anything but a link, `xlink:href`, `poster`…), a `url()` or string in
    a style, a presentation attribute or a `<style>` body, a SMIL `<set>`/`<animate>` that
    sets `href`, a meta refresh, and the text of a Mermaid fence (its `img:` shapes and
    `themeCSS` load at run time). It also refuses any remote link reference definition, used
    or not: a definition renders nothing where it is written, yet the first definition of a
    label wins across the whole deck the slide is inserted into, so it can hand the deck's
    own `![logo]` a remote target. The engine exposes `referenceTargets()` for that read.
  - **Why render first.** The first cut scanned the markdown source with regexes, and the
    red team found eleven spellings it missed, each a place where a regex disagreed with
    markdown-it, the HTML5 parser or a component transform: a fence closed by a longer
    fence, an escaped backtick, a reference definition in a blockquote or on the next line,
    Unicode case folding of a label, `&bsol;` and `&#X3A;`, an `image-set()` string holding
    a `)`, a `/*` in prose hiding a style attribute, the `logo:` front matter key, and the
    `video` component's `poster` bullet. The rendered check holds on all of them
    (`test/unit/core/gallery-remote-refs.test.js` keeps each as a row), and the CSS scan is
    now a tokenizer rather than a regex for the same reason. A final checker on the rendered
    version found two more on the CLI's PDF render, both fixed: a Mermaid label spelled with
    Mermaid's own entity codes (`https#58;#47;#47;…`, which Mermaid decodes after the page has
    the fence, so the scan now decodes them first), and a nested document (`srcdoc`, and a
    `data:` document in an `iframe`, `object` or `embed`, which load whatever they hold), plus
    `imagesrcset`. A third checker pass on that fix found four more, all fixed and each a test
    row: a Mermaid fence inside an HTML block (plain text in the page, yet the CLI export
    draws it, so the gate now also scans every fence `lib/core/mermaid-fences.js` finds in the
    source), a slashless `http:host/x` in Mermaid text (a `file:` page resolves it), `&#58`
    without its semicolon, and a `data:` scheme split by a tab or led by a control
    character. The Mermaid class match is now the runtime's own substring rule, so a
    `mermaid-x` fence it would draw is scanned too. A fourth pass found two more, both fixed:
    a CRLF or lone-CR gallery (the fence walker matched nothing raw, while the CLI converts
    line endings before drawing, so both doors now convert them first), and a tab inside a
    slashless scheme (`ht<TAB>tp:host`, or Mermaid's `ht#9;tp:`), which the URL parser drops.
    It found no false positive across 305 tracked decks, galleries and baselines.
  - **Why the gate now uses an allowlist in two places.** Four passes found 11, 2, 4 and 2
    bypasses, and every late one lived in the same two families: a URL spelled some new way
    inside Mermaid text, and a nested document. Refusing spellings one at a time can't end,
    so both families now refuse the CONSTRUCT whatever it points at. A gallery's Mermaid
    may not use an image shape (`img:`), an HTML media tag in a label, a `src=`/`href=`
    attribute, a markdown image, a `click` directive, `url()`, `image-set()`, `themeCSS`,
    `@import`, `//`, or an entity code (`MERMAID_FORBIDDEN` in `lib/core/remote-ref.js`).
    A gallery may not contain an `iframe`, `frame`, `object`, `embed`, `portal`,
    `fencedframe` or `applet` at all. Measured against the tree first: 0 of the 163 Mermaid
    fences in 352 tracked files and 0 of 305 decks and galleries trip it. Plain words stay
    legal (`diagram.gallery.md` labels a node `src/`), and so does `R&D`.
  - **Front matter, the fifth pass.** A final checker found two bypasses outside both
    families, both in front matter, which the gate's own render prints nothing from: Insert
    splices a gallery after a `---`, so its front matter becomes an ordinary slide; and the
    CLI's `readGlobalStyle` pastes a front-matter `style:` key into the export's stylesheet,
    matched line-wise so an indented `style:` inside another key's block counts. The gate now
    also renders the gallery AS INSERTED, and reads the front-matter block with the Mermaid
    allowlist plus a refusal of any `style:` line. All 71 shipped component galleries open
    with front matter (`marp`, `theme`, `paginate`, `header`) and pass.
  - **Scripts, the sixth pass.** A review of the render containment found that a deck script
    could still send WebRTC UDP and a DNS lookup past the proxy (fixed there), and that the
    gate never read `<script>` at all. The gate now refuses an inline `<script>`, a `data:` or
    `javascript:` script source, any `on…=` event handler and any `javascript:` URL. An empty
    script loaded by a relative path stays legal: the shipped diagram gallery loads the
    vendored Mermaid that way, and a package cannot supply such a file, since any script file
    makes it a code package.
  - **Scripts, the seventh pass.** An independent checker on the sixth pass found that the
    source check read only `src`, while an SVG `<script>` names its file in `href` or
    `xlink:href`: `<svg><script href="data:text/javascript,…">` passed the gate and ran in
    Chromium. All three attributes are now read. The same review showed a `<meta
    http-equiv="refresh">` to a `data:` page running that page's script in a subframe, so a
    refresh is now refused whatever it points at. Still legal, and recorded rather than closed:
    a relative script `src` resolves against the Studio origin or the author's disk, so it can
    load code the package did not supply, though never code the package wrote. (Closed by an
    allowlist of the vendored builds: item 14 below.)
  - **Both doors, one wording.** The Studio's `refuseImportedComponent` (the Library zip and
    a `.lattice`, through `import-parsed.ts`) and the CLI's `refusePackage` at `add`, `check`
    and `list` refuse with `remote-ref.js`'s `galleryRefusal`. A slide that cannot be checked
    (the engine failed to load or to render) is refused, not waved through. The CLI's render
    path skips the gallery (`forRender`): it embeds a component's CSS and never its gallery.
    Fabricate shows the same finding live on the Component tab as a WARNING: your own
    component still saves, and the warning says a recipient's import will refuse it. All 84
    shipped galleries pass, in about 20 ms each after a one-time ~300 ms engine load.
  - **Motion art** keeps `sanitizeSlideHtml`'s profile (which leaves remote references on
    purpose, since a deck's own images are remote) and then loses every attribute that
    fetches from another origin (`scene-library.ts` `stripRemoteRefs`). It runs on every
    save and again on every read, so a record saved before the fix is drawn without its
    beacon too. Line-art has no use for the network, so nothing legitimate is lost; a
    same-document `url(#id)` stays. DOMPurify already drops `<set>`, `<animate>` and
    `<style>` from it.
  - **What this does not close.** A DECK is still allowed to load remote images: a deck's own
    images are legitimately remote, so `sanitizeSlideHtml` keeps them, and a deck someone
    sends you can beacon in the preview and in every export. This change closes the package
    doors, where the markup rides in under a name the user trusts. The root fix for decks is
    at the render boundary: an `img-src` policy on the preview frames with a visible "load
    remote images" switch, and an export option that inlines or strips them. That is
    recorded in `followups.d/2336-p3-packages-trio-followups.md`. (The workspace restore,
    which saved library items without the import gates, is closed: item 12 below.)
  The e2e `library-remote-refs.spec.ts` imports both through the real Library and asserts,
  against a control fetch that proves the log works, that the browser made no request to the
  beacon host.
- **Trio follow-ups 1, 4, 6 and 9.**
  - **1, the CLI half: done.** A shipped name hides an installed package of the same name,
    and that is now said out loud: the render path warns when the deck's theme, or a
    component it uses, is shipped AND installed, and `packages list` marks the installed row
    as hidden. The Studio half and a user namespace stay open as the owner's call.
  - **4, the streaming inflate: done.** `lib/packages/zip-read.js` `readEntryCapped` inflates
    an entry through JSZip's `internalStream` and stops at the chunk that takes the running
    total past the cap. The CLI's `add` and the Studio's `readBudget` (asset zips and
    `.lattice` packages) both read through it. Measured on a 51 KB zip whose 50 MB entry
    declares 10 bytes: the capped read stops after 1.06 MB against a 1 MB cap, in 125 ms;
    `entry.async()` inflates all 50 MB before JSZip's own size check throws.
  - **6, the `process.execPath` spawn: declined.** Running `packages` in-process needs the
    rest of `lattice-emulator.js`'s top-level code not to run, and the only in-file way, a
    top-level `return`, is legal CommonJS that Biome refuses to parse. The clean fix is a thin
    bin entry that dispatches before loading the renderer, and it is worth building together
    with a single-executable build, which does not exist yet. Nothing ships on a runtime other
    than Node today.
  - **9, escaped selectors: done.** `renameComponentSelectors` decodes each class token's CSS
    escapes before comparing, so `.\6b pi` and `.k\70 i` are renamed with `.kpi`.
- **Trio follow-ups 12, 13 and 14 (the portable-packages continuation, 2026-09-25).**
  - **12, the workspace restore: done.** `workspace-backup.ts` `restoreWorkspace` runs every
    theme and component in a backup through `import-gate.ts`, the same gates as a Library zip,
    PER ITEM. A refused item is skipped and named in the restore toast, and every other item,
    and every deck, still restores. It is not a whole-file refusal because the gate has
    measured false positives, and one in your own backup must not cost you the rest of it; the
    skipped item is still in the file you hold. The verdicts are taken before any state is
    imported, and the backup's shipped-name renames follow only the items that passed. A
    scene the store will not take is skipped and named too, where it used to abort a restore
    whose decks were already in. Finishes need no gate: the store regenerates their CSS from
    the clamped recipe. The `.lattice` reader now reads its deck and manifest through the
    same running `readBudget` as its packages; before, an entry that understated its size
    was inflated in full before JSZip's own size check threw. The e2e
    `workspace-restore-gate.spec.ts` restores a hostile backup through the real Workspace
    sheet and asserts, against a control fetch, that the browser made no request to the
    beacon host.
  - **13, the resolver rule: pinned, and it does more than this note said.** Measured on
    Chromium 131: `MAP * ~NOTFOUND` maps every host, the proxy's own `127.0.0.1` included, so
    with the rule in place a listener on the proxy port receives nothing. Without it, every
    request, host names and IP literals alike, arrived at that listener as a proxy request
    naming its target. So the rule is the layer that holds if the dead proxy turns out to be
    alive, and the "a listener on port 9 would see raw-IP requests" caveat in
    `offline-chromium.js` was wrong and is corrected. `export-remote-subresource.test.js`
    launches Chromium with the shipped arguments, moves only the proxy onto a live loopback
    listener, and asserts 0 requests; its control drops the rule and sees the host names.
    Deleting the rule from `OFFLINE_CHROMIUM_ARGS` fails the arm.
  - **14, relative scripts: closed.** A gallery `<script>` may load only Lattice's vendored
    builds (`remote-ref.js` `VENDORED_SCRIPTS`: the names `marp-bundle.js`
    `RUNTIME_SCRIPT_SRCS` emits plus the unminified runtime, behind `./`, `../` and an
    optional `dist/`, and Mermaid's published `node_modules/mermaid/dist/mermaid.min.js`).
    Any other relative or root-relative source is refused. A unit test fails if the engine
    grows a runtime script the list lacks. Measured first: 0 of 377 tracked decks and
    galleries trip it.
- **Trio follow-up 15, the workspace backup's size caps: done (2026-09-25).**
  `restoreWorkspace` reads every entry through a running budget (`zip-limits.ts`) and checks
  each entry's declared size before anything inflates, so an honest bomb is refused at once
  and a liar is stopped at the cap. Three budgets, because the entries differ by orders of
  magnitude in what is legitimate: the manifest, `workspace.json` and the unreadable-scenes
  file share the 64 MB package cap (the state came out of localStorage, whose quota is
  5–10 MB); `library.zip` is read as bytes under the 25 MB asset-zip cap that `unpackBundle`
  already enforced on it; `refdocs.json` gets `MAX_REFDOCS_BYTES`, 256 MiB. That number is
  measured, not guessed: a 5 MB PDF, the reference-doc limit, rides as a 6.7 MiB data URL, so
  eight make 53 MiB and 36 make 240 MiB, which took about 6 s and 1.8 GB of Node memory to
  read and parse. 256 MiB holds 38 maximum-size docs and is half of Chrome's longest string
  (about 512 MiB), above which the export could not have written the file at all. Every read,
  and the parse of both side files, now happens before any state is imported, so a size
  refusal, or a `refdocs.json` that does not parse or is not a list, no longer leaves a
  half-restored workspace. The on-disk file itself is not capped: a large file is not an
  amplification, and JSZip holds it either way. What the caps do NOT bound is the cost of
  parsing what they admit, and the band between the restore cap and the export's own ceiling:
  follow-up 17, below, closes both. `workspace-backup.size.test.ts` counts the bytes JSZip
  actually inflates, so it shows each liar stopped within a chunk of its cap, not only
  refused; the old code also threw on a liar, but after inflating it in full.
  `docs/e2e/workspace-backup-size.spec.ts` drives the same restore through the real Workspace
  sheet: a 196 KB backup that inflates to 192 MiB is refused in about 3 s with Chromium's JS
  heap at 126 MiB, and a 67 MiB-refdocs backup restores all ten docs. It also has the
  declared-size refusal for each entry, the no-half-restore arms, and a control: a real
  `packWorkspace` backup with 67 MiB of reference docs still restores.
- **Trio follow-up 16, the unreadable scene's key: done (2026-09-25).** `scene-library.ts`
  `putUnreadableScene` drops the `id` the backup row carries and looks the name up among
  scenes. `putAsset`'s id path is a blind put, so the kept id let a row naming one of your
  themes' ids replace that theme with a scene record, and scenes are not versioned. The §7c
  intent that made the id worth keeping still holds: a working scene of the same name is kept
  and the unreadable copy declined, and an unreadable one of the same name is updated in
  place, so a repeated restore leaves one record. `scene-library.unreadable-id.test.ts` runs
  the three cases on a fake-indexeddb store; all three fail at the previous code. On the real
  surface, `workspace-backup-size.spec.ts` restores a row carrying a seeded theme's id through
  the Workspace sheet in Chromium: the theme survives, and on the previous build it came back
  as a scene record.
- **Trio follow-up 17, what the caps admit: done (2026-09-25).** Found by the checker on item
  15, then hardened by a second checker and the full adversarial trio (red team, inversion,
  checker) on the same PR.
  - **Parse cost.** The byte caps bound the inflate, not what `JSON.parse` builds, and a value
    can be two bytes: 64 MiB of `{},` is 22 million objects (1.4 GB of Node heap), and 256 MiB
    of `1,` is 134 million numbers, which real Chromium built in 4 s at the edge of a tab
    crash. `lib/packages/json-guard.js` `parseJsonCapped` counts every object, array and comma
    outside a string first, in one pass, and refuses past `MAX_JSON_VALUES`, one million. It is
    a CommonJS leaf so every door shares it: each JSON file a workspace restore reads, a
    `.lattice` manifest, every package manifest, and a package's `essentials.json`,
    `recipe.json` and scene spec, in the Studio (`package-zip.ts`, `asset-bundle.ts`, which
    also reach a backup's nested `library.zip`) and in the CLI's package reader (`read.js`,
    `gate.js`). The first cut counted only objects and arrays, which let a scalar array
    through, and missed `essentials.json` and `recipe.json` on the package-folder path, whose
    raw file was also carried into the saved record and so into every later backup; both are
    fixed, and a refused file is no longer carried. The Studio loads the guard on first use
    (`zip-limits.ts` `jsonGuard`): a static import put it on the eager path and over the route
    budget by 0.1 KB. Measured: 200 decks at the store's chat cap (`CHAT_CAP`, 60) is 36,201
    values, 1/28 of the cap; the scan stops a 64 MiB flood in about 60 ms; the real CLI refuses
    a 58 KB package whose manifest is 30 million values in 0.6 s at its 109 MiB baseline, where
    a plain `JSON.parse` of the same text takes 787 MiB.
  - **The core refuses, the side lanes degrade.** `manifest.json`, `workspace.json` and
    `library.zip` still refuse the whole restore before anything is written. The reference docs
    and the unreadable scenes are side lanes (`readLane`): one that is oversized, not JSON, not
    a list, over the value cap or longer than `MAX_BACKUP_ROWS` (2,000; each row is an
    IndexedDB write) is skipped and named in the restore's "Not restored" list, and the decks
    and library still restore. The first cut refused the whole restore for these, which swapped
    the old partial restore for none on the one path a backup exists for (the inversion's
    finding). Every unreadable-scene row the restore does not store is named, junk rows
    included, and one whose name is not a slug is declined rather than saved, since the name
    becomes a folder in every later backup; a poster or art that is not text is stripped and
    the scene kept. A refdocs row that is not a named record is skipped without a write. The
    refusals name the part that failed, the library included. The unreadable-scenes lane now
    has its own 64 MiB budget rather than sharing one with `workspace.json`, which raises the
    most a hostile restore can inflate from about 409 MiB to about 473 MiB (64 of text, 25 of
    `library.zip`, the library's own 64 once unpacked, 256 of reference docs, 64 of unreadable
    scenes).
    The "Not restored" list used to be shown for about a second, until the automatic reload
    cleared it, which made a skipped lane of reference docs effectively silent. It now rides
    the reload in `sessionStorage` (`workspace-backup-meta.ts`) and is shown again on the
    restored Studio until dismissed. A first cut instead skipped the reload until the user
    clicked; the final checker found that this left a live editor over the store the restore
    had just rewritten, where one keystroke wrote the stale deck back, so the reload stays
    immediate (`engineering/gotchas/studio-playground.md`).
  - **Two store reads that scaled with the shelf.** `asset-store.js` `listAssets(kind)` and
    `putAsset`'s name lookup read the whole store and filtered in memory, reference-doc PDFs
    included, so each unreadable-scene row read every PDF; the restore's per-row lookup made
    that 41 ms a row with three 6.7 MiB docs on the shelf. Both now read through the `kind`
    index, and the restore reads the scene shelf once (`unreadableSceneShelf`): 50 rows went
    from 2,072 ms to 15 ms (fake-indexeddb, measured with the red team's scripts; not a bench
    scenario). It speeds every save of a new asset too. `workspace-backup.size.test.ts` counts
    IndexedDB reads during a 30-row restore: no whole-store read, and one index read per row.
  - **The warning, the owner's call: warn, and still save.** `packWorkspace` reports what it
    wrote (the `refdocs.json` size in UTF-8 bytes, the unit of the size the zip declares, and
    its row count; `library.zip`'s packed size, file count and unpacked total; the state's
    size), and `backupRestoreGaps` names every SIZE limit a restore would hit, so no warning
    means no size limit will refuse the file. The first cut checked only the library's packed
    size, and missed a library that packs small and unpacks past the 64 MiB cap (the last
    checker's finding). The value cap is not checked: nothing the Studio writes comes near it.
    The Workspace sheet shows it for 15 s (`DEGRADED_TOAST_MS`). Measured on the real surface
    with 40 docs, 260 MiB in all. Found on the way: Chromium kills the tab on a single
    IndexedDB value of 256 MiB or more; no real reference doc gets near that (the import caps
    a doc at 5 MB), so it constrains test fixtures, not users.
- **Trio follow-up 11, remote images: done (2026-09-26), pending the owner's export sign-off.**
  The owner chose (2026-09-25) to block a deck's web images by default, with a visible "load
  them?" switch, and exports following the same choice. Measuring first found the preview frames
  and the CLI already contained, and the Studio's raster exports NOT: its capture frame passed
  `csp: false` and fetched every remote image at export. Now one kernel,
  `lib/core/remote-ref.js` `blockWebImages`, swaps each web image for a drawn placeholder and
  each web `url()` for a hatch, in the CLI, the Studio (preview, Present, the Stage, every
  export) and the Playground; the Studio strip names the sites and loads them per deck and per
  origin (`IndexEntry.webOrigins`, which join the policy's `img-src`/`media-src`). Own decks are
  not trusted automatically, since authorship cannot be told from content, and a restored backup
  never carries the choice. The full record is the 2026-09-26 revision at the top of
  `2026-09-01-export-remote-subresource-posture.md`. Evidence: `docs/e2e/web-images.spec.ts` on
  the real Studio against a real local server, 0 requests from the preview and from a PDF export
  while blocked, and requests after "Load them" (the control); the CLI arms in
  `export-remote-subresource.test.js`; `examples/web-images.pdf`.
- **Trio follow-up 18, a malformed `workspace.json`: done (2026-09-26).** A backup whose
  state had the right top-level shape and a wrong type inside (`"chats": null`) reached
  `importStudioState` and failed with "Cannot read properties of null (reading 'welcome')".
  `malformedWorkspaceState` (`workspace-backup.ts`) now checks the parsed state before
  anything is written: `index` a list of decks with an id and a title; `sources`,
  `checkpoints` and `chats` objects keyed by deck with a string, list and list per deck; and
  `settings`, `instructions` and `onDeviceInstructions` the right type when present (a
  pre-split backup lacks them). A refusal names the file and the field ("`chats` should be an
  object of chat histories by deck, but it is null") and says nothing was changed.
- **Phase 5, themes into folders: done (2026-10-06); the motion library is not started.** Every
  shipped theme is now `palettes/<name>/<name>.css` beside `palettes/<name>/<name>.manifest.json`, one
  folder per theme like every other kind, and `kinds.js` gives themes the `folder` layout. The one
  blocker recorded in `followups.d/2314-p4-themes-into-folders.md`, an external desktop wrapper
  that might read flat theme paths off disk, is gone: #2552 records that the desktop app is built in
  this repository and does not exist yet, so no embedder outside the repo reads `palettes/`.
  - **The published path still resolves.** `package.json` `exports` maps `./palettes/*.css` to
    `./palettes/*/*.css` and `./palettes/*.manifest.json` to `./palettes/*/*.manifest.json`, beside
    `./palettes/*`. Node ranks pattern keys by specificity, not by their order in the file (the
    checker reordered them in a packed consumer and every subpath resolved the same), so the order
    is only for reading; the followup's "the more specific pattern has to come first" was wrong. Measured from a packed tarball on Node
    22.22: `@laticent/lattice/palettes/indaco.css` resolves to `palettes/indaco/indaco.css`, the
    manifest likewise, and `palettes/theme.schema.json` and `palettes/README.md` through `./palettes/*`.
    A pattern holds one `*`, so the folder path `@laticent/lattice/palettes/indaco/indaco.css` does
    NOT resolve through `exports`; the flat name is the published one. A consumer that read
    `node_modules/@laticent/lattice/palettes/<name>.css` off disk must read the folder path now, and
    so must a CDN's raw file URL (unpkg, jsDelivr), which ignores `exports`.
  - **A parked `palettes/_name/` folder is skipped** by the gates and the builds, as every package
    walk skips `_` folders. A flat `palettes/_wip.css` used to be read by the theme gates; a deck
    can still name `theme: _wip` and the CLI renders it, ungated, as it renders any folder it finds.
  - **Outputs stay flat.** `dist/palettes-min/<name>-min.css`, the Marp export's `palettes/<name>.css`, the
    Marp kit and the docs site's `…/playground/v/<hash>/themes/<name>.css` are build outputs and
    keep their layout: a Marp user still registers one folder of theme files.
  - **One walk.** `lib/packages/fs.js` `listFolderPackages` replaces `listFlatPackages` for the
    theme gates in `check-ownership.js`. The tools and tests that listed `palettes/` themselves go
    through `lib/palette/files.js`: `themeEntries` keeps the old flat listing's shape (base names,
    loose files included) and `themePath` maps a base name back to its folder, so each walk changed
    in two calls, not in its logic. `themeTarget` writes a test's mutated copy of the corpus in the
    folder shape. The manifest-schema sweep reads the theme family as folders (the flat branch is
    gone, and a parked `palettes/_name/` is skipped by both walks), and each theme manifest's
    `$schema` is now `../theme.schema.json`.
  - **Why the tests were trusted after the move.** The walks that found nothing after the move
    FAILED rather than passing empty: the suite asserts "saw 0" in a dozen places (the theme set,
    the palette set, the dark wrappers), so a walk still reading the flat layout shows up red. One
    gate had no such floor, `checkPackedRootReach`, which would have checked zero files in silence;
    it was found by reading every remaining `readdirSync` over a themes directory, not by a test.
  - **Closed since (2026-10-07):** the theme schema's `type` and `format`, and the shipped motion
    library. See the next entry.
- **Phase 5, the rest: done (2026-10-07).** Phase 5 is complete.
  - **The theme schema takes `type` and `format`** (trio follow-up 7, done; ticked 2026-12-11).
    `palettes/theme.schema.json` declares
    `"type": "theme"` and `"format": 1`, optional as in the component schema, and all 33 shipped
    manifests carry both (`new:theme` writes them). A theme the Studio or `lattice packages export`
    writes is now a valid `palettes/` manifest as written; `packages-spine.test.js` round-trips
    `indaco` and `indaco-dark` through `writePackage` and validates the result. The two fields are
    one-value `enum`s, not `const`s: `manifest-schema-equivalence.test.js` holds the schema to the
    retired walker, which checks `enum` and has no `const` arm, so a `const` would have widened the
    ajv-only margin. The corpus grew 55 → 59 (one `enum` mutation per field per seed), the margin
    stayed 4, and the legal variants went 216 → 220
    (`2026-09-01-manifest-schema-gate.md` has the table).
  - **The shipped motion library.** `lib/motion/<name>/` holds four scenes, seeded from the
    example decks and chosen so each shows a different verb: `rotor` (a `built` scene: spin and
    orbit), `pipeline-beats` (draw, one part per beat), `arrivals` (slide paired with a fade) and
    `ring-marker` (draw, then highlight). Three example scenes were left out on purpose: the
    all-at-once pipeline (`motion-asset.md` says the motion adds nothing there), the second
    "flow" pipeline (the same drawing and plan as `pipeline-beats`) and the bead-less rotor (the
    same scene, minus one part). Each package carries a manifest (`label`, `description`,
    `engine`, `order`, gated by `lib/motion/motion.schema.json`, a new family in
    `tools/manifest-schemas.js`), its scene, a poster and, for an `svg` scene, the drawing. The
    kind still lets an IMPORTED scene omit its poster, as the Studio always has; a SHIPPED one
    must carry it, and `packages-spine.test.js` says so.
  - **What lists and inserts them.** `lattice packages list --type motion` lists them from
    `packages.generated.json` with no CLI change. `tools/build-packages-index.js` writes
    `lib/motion/scenes.generated.js`, which the Studio's Library loads on demand (the Studio
    route's eager budget has under a kilobyte of headroom) and lists on its Motion tab under
    "Shipped with Lattice". Insert goes through the same `slideSkeleton` as a saved scene, so a
    shipped scene lands as a copy with fresh ids; a `built` scene has no line art, so its poster
    is the drawing. Every drawing passes `parseScene` and `sanitizeSceneAssets` on the way in,
    and `shipped-scenes.test.ts` asserts the sanitizer changes none of them. The shipped cards
    are insert-only: no select, Share or Delete, and they never count toward the Library's
    total, so an empty shelf still reads as empty on the All tab.
- **A palette a bundler can import: done (2026-10-07).** Found while proving the folder move
  resolves through Vite (#2568): `import '@laticent/lattice/palettes/cuoio.css'` fails in Vite 8.2.2
  with `[postcss] ENOENT: no such file or directory, open 'lattice'`, on the folder layout and the
  old flat one alike, because the theme's first rule is Marp's `@import 'lattice'`. The fix
  publishes a second form rather than changing the theme file, which Marp still reads by name.
  - **What ships.** `tools/build-default-bundle.js`, which already flattens engine + cuoio into
    `dist/lattice-default.css`, also writes `dist/palettes/<name>.css` for all 33 themes: the
    theme with its comments stripped, `@import 'lattice'` dropped and a theme import (`@import
    'cuoio'` in `cuoio-dark`, the three-deep `a11y-achromatopsia` → `a11y-base` → `onyx`) replaced
    by that theme's resolved body. `package.json` `exports` maps `./palette/*.css` to it. A web
    app imports `@laticent/lattice/css` and then one palette, which is the composition the
    default bundle's own banner already told consumers to use. The 33 files add 320 KB, unpacked, to
    the package; a flattened engine per theme would have added about 85 MB, unpacked.
  - **Why not a recipe.** A Vite alias for `lattice` makes the plain import build, but every
    consumer would write it, and each dark variant would need an alias for its base too. A
    published form needs no configuration.
  - **Measured.** From a packed tarball in a scratch Vite 8.2.2 project: the plain theme import
    fails as above; `css` + `palette/cuoio.css` and `css` + `palette/cuoio-dark.css` build, and
    the bundle carries cuoio's `--brand-accent:#7a5a10`, the dark pin and the engine's fonts.
    `docs/src/lib/published-palette.test.ts` runs the same builds through Vite's API in the docs
    suite (the one CI job with Vite and a built `dist/`), including the failing arm, and
    `test/unit/tools/palette-bundle.test.js` pins the generator: one palette per theme, no
    `@import` or `@theme` left, cuoio equal to the default bundle's token block, a variant
    opening with its base, a cycle or a missing import refused by name, and the `exports` entry
    resolving from Node. That last arm runs in the root unit job on every PR; the Vite arm runs
    only where the docs job runs.
  - **Rendered, the palette pair is not a slide renderer (measured 2026-10-07, after the merge
    ask).** The card's one open item was a rendered page, so it was measured: six component
    galleries (title, big-number, cards-grid, split-compare, stats, quote; 51 slides) in
    `indaco` and `cuoio-dark`, each slide screenshotted in Chromium at 1280×720 and diffed
    against the CLI's own HTML render of the same deck with `compare -fuzz 3%`, the regression
    gate's threshold.
    - `css` + `palette/<name>.css` built by Vite: **0 of 51 slides match**, in either palette.
      The engine stylesheet does not give the slide its width and height (its `@size` lines are
      comments that only Marp reads; `composeCss`'s scaffold applies them), and with the slide box supplied by hand
      (the scaffold's own rules, as a third import) it still fails on most slides, 4 of 51 matching
      in `indaco` and 5 of 51 in `cuoio-dark`, all of them `split-compare` slides: a palette's `light-dark()` tokens resolve once on `:root`, so a `dark` slide
      inherits the light values the renderer re-resolves per slide (Marpit's `:root` →
      `section` pack, `packTheme`). Type and spacing drift too. The same holds for
      `lattice-default.css` and the README's browser embed, which predate this PR.
    - `render()` from `@laticent/lattice/engine`, with `lattice` and the palette chain
      registered by `addThemes`, its `css` and `html` put in a page: **51 of 51 match, 0 px
      over fuzz, in both palettes**, once a dark palette's page sets `color-scheme: dark`
      (without it the browser canvas is white and shows through the slide's top rule, 2,560 px
      per affected slide). The recipe was run from a consumer's side, every file resolved
      through the package `exports`.
    - webpack 5.111.1 (`css-loader`, `mini-css-extract-plugin`) behaves as Vite does: the theme
      import fails with `Can't resolve 'lattice'`, and the palette imports build with the
      tokens and the 37 `@font-face` rules of the engine CSS imported beside them; the palette files carry
      none.
    So the docs changed, not the files: the palette is published for tokens (a bundler, an
    app's own UI), the README and the themes guide say plainly that it is not a slide
    renderer, and they point to `render()` for slides. A packed palette form (tokens scoped to
    the slide, as `packTheme` does) would close the gap without the engine, but it is a new
    published surface and a design question, so it is not built here.
  - **The README's browser embed** linked the Marp theme file BEFORE the engine, so the theme's
    `@import 'lattice'` 404'd and the engine's own `:root` tokens (26 of them, the
    `--diagram-*` family among them) overrode the palette's on source order. It now links the
    engine, then `dist/palettes/<name>.css`.
- **The packed palette form, prototyped and measured (2026-10-07, p11).** The follow-up
  `followups.d/2580-p3-packed-palette-form.md` asks the owner to choose between (a) publishing a
  stylesheet pair that renders slides without the engine and (b) keeping `render()` as the one
  slide path. The prototype was built so the choice rests on numbers, and it is **not published**:
  nothing in `package.json` `exports` or `dist/` changed.
  - **The candidate.** Two files, both built from functions `lib/engine/css.js` already exports.
    `slides.css` is `scaffold()` + `packTheme(dist/lattice.css)` + the 16:9 geometry stamp, run
    through `hoistImports`: the sheet `composeCss` writes for a 16:9 deck without panes, minus the
    palette (1.15 MB, the base's comments stripped). Each
    `palette/<name>.slides.css` is `packTheme(dist/palettes/<name>.css)`, the palette's tokens
    moved from `:root` onto every slide (353 KB for all 33). A consumer links `slides.css` once and
    swaps a palette file to change palette.
  - **Measured.** `tools/palette-slide-parity.js` is the #2580 harness, now committed: the CLI's
    HTML render is the reference, `engine.render()`'s slide markup goes in a plain page under each
    candidate stylesheet, and every slide is diffed with `compare -metric AE -fuzz 3%`.

    | Decks | Palette | `render()` css | packed pair | today's pair |
    |---|---|---|---|---|
    | six galleries, 51 slides | indaco | 51/51 | **51/51** | 0/51 |
    | six galleries, 51 slides | cuoio-dark | 51/51 | **51/51** | 0/51 |
    | a two-slide panes deck | both | 2/2 | **0/2** | 0/2 |
    | quote gallery at `size: story`, first 7 slides | both | 7/7 | **0/7** | 0/7 |

    Every match is 0 px over the fuzz. The `story` row stops at slide 7 because the CLI splits
    that deck into 12 slides and `render()` does not, so later slides compare different content.
  - **What the two failures are.** A panes slide loses its component styling: the list cards and
    the table's styling (header labels, row rules, row tint) are gone, because `composeCss` adds a `lat-pane` twin for each rule
    that reaches a pane's body (`widenForPanes`, decided per deck), and a published sheet cannot
    know the deck. A `story` slide keeps the 16:9 box, because the scaffold writes one size. Both
    are fixed by construction, so a published form would be documented as "16:9, no panes", with
    `render()` for everything else.
  - **What (a) would cost.** About 25 lines in `tools/build-default-bundle.js` (the two loops
    above), two `exports` entries, a unit test beside `test/unit/tools/palette-bundle.test.js`,
    1.5 MB unpacked in the package, and a public contract that must keep matching the CLI.
  - **Whose slides it serves.** The packed pair styles markup; it does not make any. The only
    source of `<article class="lattice">` markup is `render()`. The CLI renders through the same
    engine but writes flat `<section data-lattice-slide>` HTML with its own stylesheet. So the
    packed pair's only real input is `render()`'s markup, and `render()` already returns a
    stylesheet that matches 51 of 51. So (a) helps a consumer that renders once
    (at build time or on a server) and then changes palette in the browser without rendering again,
    or that ships many decks and wants one cached engine sheet instead of a sheet per render (1.16
    MB for the quote gallery in indaco).
  - **Through a bundler (measured the same day, after the merge ask, to raise the card).** The
    numbers above link the candidate files from a plain page; a consumer imports them through a
    bundler, so the pair was built with Vite 8.2.2 from a package whose `exports` map the two
    files, and the built stylesheet became a fourth arm (`--bundled`). It matched **47 of 51** in
    each palette. The 4 misses were the `accent` slides, whose solid top bar came out as the
    spectrum gradient: Vite's default CSS minifier, lightningcss 1.32.0, rewrites
    `border-image: none` to an empty `border-image:`, which the browser drops. Today's published
    `@laticent/lattice/css` export minifies the same way through Vite. Two declarations in the
    engine had the shorthand (`accent` in `lib/shared/shared.styles.css`, `tone-edge` in
    `lib/base/base.variants.css`). Both now reset the longhand, `border-image-source: none`, which
    draws the same and survives the minifier. Afterwards the bundled pair matched **51 of 51** in
    both palettes, and 10 of 10 on `examples/status-markers.md`, the deck that uses `tone-edge`.
    The CLI's own renders did not move: 102 gallery slides and the 10 status-marker slides are
    pixel-identical before and after the fix, with no fuzz.
    `test/unit/css/border-image-none-shorthand.test.js` keeps the shorthand out of `lib/` and
    `palettes/`, and `engineering/gotchas/css.md` has the symptom.
  - **Status.** Decided 2026-10-13 (p13): **(a), published.** The owner's reason is the product goal,
    not a named consumer: Lattice should be universal and hassle free, so an embedder gets live palette
    swap without running the engine. The recommendation had been (b) unless a consumer needed the swap.

- **The packed palette form, published (2026-10-13, p13).** `tools/build-default-bundle.js` now writes
  `dist/slides.css` and `dist/palettes/<name>.slides.css` (33), reached through a new `./slides.css`
  `exports` entry; the existing `./palette/*.css` pattern already exposes the palette files. The
  parity harness's `packed` arm links those files, so it measures what ships. Measured on the six
  galleries (51 slides): `render()` 51/51, packed 51/51, today's pair 0/51, in `indaco` and `cuoio-dark`,
  linked from `dist/`. Through a Vite 8.2.2 build (`--bundled`, relative asset URLs) the packed pair
  matched **19/51 in indaco and 51/51 in cuoio-dark** until one fix. A light palette starts with
  `:where(:root) { color-scheme: light }`, which `packSelector` prepends `section ` to, so the rule
  matched a slide's descendants and never the slide. Natively that is harmless. lightningcss lowers
  `light-dark()` to a `--lightningcss-light` / `--lightningcss-dark` toggle that `color-scheme` must
  set on the same element, so on the slide the toggles were unset and `--bg-alt` read
  `#f2f5fa#002847`: white cards, black text. The packed build now writes that selector as `:root`, which
  packs onto the slide. After, Vite: **51/51 in both palettes**. Without the one-line change, the unit
  test in `test/unit/tools/palette-bundle.test.js` and the Vite test in
  `docs/src/lib/published-palette.test.ts` both fail. `packTheme` itself is unchanged: it also serves
  the CLI, the Studio and `render()`, and the dead descendant rule is harmless to them.
  - **Limits, stated in the files' banner, the README and the themes guide.** 16:9 only, no panes. The
    quote gallery at `size: story` (0/7) and the two-slide panes deck (0/2) did not match in the
    prototype and are not claimed. `render()`'s own `css` covers them.
  - **Measured after the merge (2026-10-14).** The harness ran every shipped palette, 33 of 33, six
    galleries and 51 slides each. `render()` css: 66/66 lines at 51/51. Packed, linked from `dist/`:
    33/33 palettes at 51/51. Packed, through a Vite 8.2.2 build of each pair (`--bundled`, relative
    asset URLs): 33/33 palettes at 51/51. The checker had also compared all 33 palettes against the
    engine's own composition and found them equal apart from the `color-scheme` selector.
  - **Not measured:** webpack, and a consumer's own markup (`followups.d/2678-p3-packed-form-webpack-and-ci-gate.md`). The sheet is 1.2 MB unpacked and the 33 palette files add about 350 KB.
