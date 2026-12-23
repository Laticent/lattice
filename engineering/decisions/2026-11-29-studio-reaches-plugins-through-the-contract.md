---
status: in-progress
summary: >
  The Studio and the site reach plugins only through the plugin contract. The spine (one registry, one host per side, one
  settle barrier) already exists; the Studio and the site still named plugins by hand. Four contract additions (`insert` /
  `label` / `editor`, `assets`, `check`, a browser-safe bake table) and one move (anima into its plugin) close that, the
  inline-typed pattern (math's `$…$`) becomes a named, gated part of the contract, and one design voice serves every
  library adapter. A ratchet in the ownership gate (`studioNamesPlugin`) counts the names left and reaches 0 by the last PR.
  Approved 2026-11-29, hold lifted 2026-12-04; line `studio-plugin-contract`, issue #3666.
---

# The Studio reaches plugins through the contract: one hosting spine, one plugin contract (2026-11-29)

**Status:** approved by the owner 2026-11-29 and amended 2026-12-04 (§0). S1 and S2 shipped in #3804; S3 is built (§8.5). Line
`studio-plugin-contract`, [#3666](https://github.com/Laticent/lattice/issues/3666). S5 is built (§8.7). The audit (§2) was read at `main`
`0acb9ab9`; its cites that later slices build on were re-checked on `683489f` (§8.4). S6 is built (§8.9).

**The owner's words (2026-11-29, command center):** "my expectation is they share a hosting spine. and that we have a
plugin contract. my main concern is the studio doing special things for each which doesn't scale. I do understand math
is special in that it can be typed and doesn't require fence code. this is a good thing and it is a know use case and
pattern of plugins we want to make sure has a contract and is secure."

## 0. Decisions

1. **2026-11-29, the plan approved** (command center event `bf9ca6b8-4c50-4df1-8e77-eb303951e704`, recorded on #3666
   comment 7264442991): option 1, the full plan, with a budget of 12 agents, at most 2 sessions at once, and reversing
   `typography.md`'s Mermaid note so Mermaid text scales with `--fs-*` (§5).
2. **2026-11-29, on hold**, and **2026-12-04, the hold lifted, amended** (command center event
   `419e46f8-e0c0-43f9-b8c6-f7413ab6d063`, recorded on #3666 comment 7414363024):

   | Step | When | Change from 11-29 |
   |---|---|---|
   | S0: set browser KaTeX limits (`maxSize`, `maxExpand`) | before rc.1 | new; split out of S6 (§4.1 point 3) |
   | S1–S3 | now | none |
   | S4 | after #3776 merges | waits for the Architect rename, which touches the same files |
   | S5 | after #3562 merges | size and faces only: Mermaid's colors come from core tokens on #3562 |
   | S6, S7 | after rc.1 | they move exported bytes, so they stay out of release week |
   | Loading-state contract | after rc.1 | a design round only (#3666, comment 7275798123) |
   | LPM | — | stays a 0.x draft, outside 1.0; this line's fields are recorded in `spec/LPM.md` §12 |

   Since the draft, #3663 and #3664 merged: S5's gate on #3663 is met, and #3664's d3 axis-font fix is done, so it
   leaves S5.
3. **2026-12-06, re-planned: Plugin 1.0 before GA.** The owner picked it in the command center (event
   `ce3be0a5-c0ff-4b29-bc64-1a1f2a03c5d7`); the plan is #3666 comment 7450321187, and the owner approved it (event
   `7df8b98a-1a8e-48d8-95b2-eb9b15005e24`, recorded on comment 7450343781). S8 is added for Mermaid's remaining names,
   and S9 ratifies LPM 1.0. Shipped so far:

   | Step | PR |
   |---|---|
   | S0: browser KaTeX limits | #3803 |
   | S1: the names table and the ratchet; S2: `insert`, `label`, `editor` | #3804 |
   | S3: `assets`; `katexUrl` goes | #3808 |
   | S4: `check` and the export's `figure` | #3835 |
   | S4: `remoteRefs` as data | #3845 |
   | S5: the design voice | #3829 |

4. **2026-12-06, S7's shape: anima is a workspace library** (the owner, answering the worker's question in its
   session: "the best outcome: safe, secure, sustainable and scalable"). §3.5 as amended below.

## 1. The answer

**The spine already exists, and the engine, the CLI and the runtime use it.** One registry is built from the manifests (`registry.generated.js` and the `*.generated.*` tables), one host serves each side: `host.js` for markup, `host-browser.mjs` for the browser, `host-bake.js` for the CLI. One settle barrier covers every capture (`data-lattice-settle`). The 2026-09-27 note promised "the engine, the runtime, the CLI export and the Studio all read it. None of them names a plugin in its own code." **For the Studio and the site, that promise is not kept.** They name plugins in **64 places**. Three problems carry most of that:

1. The anima plugin's whole browser half lives in the site (`docs/src/lib/anima/*`). Its manifest declares only a fence.
2. KaTeX's stylesheet and font URL is handed through 33 files as its own `katexUrl` value.
3. Mermaid checking (`studio/mermaid-check.ts`, `mermaid-parse.ts`), the Studio's export bake (`export/deck-export.js:901-910`) and its security scan (`lib/core/web-ref-readers.js:76-127`) each run on their own path, outside the plugin.

**The second gap is the design voice.** No plugin reads type and color through a shared port. The host offers every hydrator a token reader, `ctx.token` (`host-browser.mjs:254`), and **no plugin calls it**. The adapters each work it out alone:

- **Mermaid** keeps a hand-written table, `MERMAID_VAR_MAP` (`mermaid/shared/mermaid-theme-map.js:70`), filled by two readers that can disagree:
  - the CLI bake reads it with a regex over `:root` blocks only, and a missing token comes out as `#000000` (`lattice.js:1747-1802`);
  - the live preview reads it with `getComputedStyle`, and a missing token comes out as `''` (`mermaid.hydrate.js:185-216`);
  - the font size is a literal `14px` (`:87`), and the pie chart's text is 18, 20 and 22px (`:290-294`).
- **function-plot** measures `--fs-meta` with a probe element. On `main`, d3 sets the axis font to `sans-serif`; open PR #3664 fixes that.
- **The chart family** has 29 px font sizes in SVG units. Its Node text-width table assumes the shipped fonts, not the palette's `--font-*`.
- **anima** has a third copy of the color probe, with a `#888888` fallback (`docs/src/lib/anima/backends/paint.ts:16`).
- **KaTeX** uses its own fonts and sizes in em, outside the `--fs-*` roles.

**The plan:** route the Studio through the spine with four contract additions and one move, make the inline-typed pattern a named, gated part of the contract, and add one design voice beside #3663's palette contract.

## 2. Audit

The audit counts each mechanism once, so one row can cover several lines.

- **SPECIAL** means the Studio, the site or core code names a plugin.
- **LEGIT** means a generic hook that happens to be built for one plugin today.

The totals: SPECIAL 64, LEGIT about 22, and about 924 lines that name a plugin only in a comment.

### 2.1 SPECIAL: the Studio knows a plugin by name

| Plugin | Where (file:line) | What it does | Who should own it |
|---|---|---|---|
| mermaid | `studio/mermaid-check.ts:78`, `mermaid-parse.ts:6-7,28,101`, `StudioShell.tsx:142,4385,6713` | Pulls the mermaid fences out with a regex, imports Mermaid's own files to parse them, and feeds the errors to the Studio's model as grounding | **new `check` role** (§3.3) |
| mermaid | `architect-agent.ts:367,986-987`, `architect.ts:1502,1513` | A model prompt channel named "Mermaid parse errors" | the same `check` role, with diagnostics labeled by the plugin's `title` |
| mermaid | `export/deck-export.js:61-62,901-910,1124` | Selects `pre[data-lattice-hydrate="mermaid"]` and imports `bakedFigureOpenTag` | the Studio export walks `[data-lattice-figure]` and calls each plugin's existing `bake` contract (§3.4) |
| mermaid | `library/gallery-gate.ts:59`; `lib/core/remote-ref.js:109,130,340,535-568`; `web-ref-readers.js:76-127`; `door-attr.mjs:72,96,175` | Mermaid's remote-reference and forbidden-directive scan; a hand copy of the drawn-fence name; a `data-mermaid-` attribute allowlist | a declared **`remoteRefs`**, as manifest data, run for every fence a plugin owns (first planned as `services.remoteRefs`; §3.3, §8.7); attribute prefixes declared in the manifest |
| mermaid | `playground/editor.js:32-170`, `grammar-vocab.js:107`, `mermaid-arrows.js`, `context-sources.js:81-97` | A hand-built CodeMirror language and completions | the existing `highlight` role, plus `editor.grammar` (§3.1) |
| mermaid | `lib/core/chart-narration.js` (34 lines), `style-markdown-scan.mjs:65`, `content-policy.js:98-110` | Read-aloud text, scan hints, and a hand list of vendor files | a `narrate` role (later); the existing `payload` field, through a generated list |
| math | `lib/ensure-katex.ts`; `render-engine.ts:159`; `lib/engine/katex-browser-stub.js:28-36` | A loader written for KaTeX alone, polling `window.__latticeKatexReady` | the generic payload loader (`ensure-plugin-data.ts` already exists) |
| math | **`katexUrl` in 33 files**: studio.astro, playground.astro, PlaygroundApp, preview-pool.tsx:220, studio-stage, present/stage-window, deck-preview, deck-render, single-slide-render, playground-engine, studio-warm, `lib/core/subresource-csp.mjs:193-201` | KaTeX's stylesheet URL passed as its own value; a check for the string `'katex'` in the HTML | **new `assets` field** (§3.2): one `pluginAssets(uses)` list |
| math | `theme-fetch.ts:111-177`; `share-export.ts:181,886-1055,1344`; `player-caps-browser.ts:14-52` | KaTeX font faces filtered out; KaTeX fonts inlined into the shared file; a `katexCss` capability for the player | the same `assets` field: the export inlines any plugin's fonts, through one call site |
| math | `lib/compose/raw-block.ts:10-12,92-110` | Finds math in `PLUGIN_GRAMMAR` by name and installs its rules at anchors it writes itself (`escape`, before `fence`), bypassing the host's install order | the `host-grammar.mjs` install with each rule's declared anchor (§4) |
| math | `ComposeView.tsx:3437` (`inline_math` node view), `RawPanel.tsx:89-171`; `lib/deck-find.ts:143-209,301` | A math-only editor node; a hand-written `$…$` scanner so find and replace skips math | **`inline.editor` + `opaque`** (§4) |
| math | `detect.generated.mjs` `{ math }` imported by name in 5 files (StudioShell:69, share-export:29, render-engine:27, single-slide-render:48, deck-source:7) | A generated registry, but picked by plugin name | iterate the registry; a `needs: ['assets']` query |
| math | KaTeX classes known to `lib/core` (relationship.js, slide-facts.mjs, split-envelope.js, guards-trim.js, fit-measure.js, overflow-probe.js); `calco/reader.ts:1000`; `ReadArticle.tsx:180,235` | `.katex` and `.katex-mathml` selectors in fit, trim, read-aloud and relationships | **a host marker `data-lattice-inline="<name>"`** plus a declared `plainText` service (§4) |
| math | `lib/engine/index.js:251-285` | `math: false` and `mathOutput` handled as one-off engine options | keep as a documented shim over `plugins.disabled` and per-plugin options (already decided 2026-09-27 §4.5) |
| anima | `docs/src/lib/anima/*` (compile, hydrate, backends, schema); `playground/anima-scenes.ts`, `anima-host-sel.ts:50-190`; `DeckPreview.tsx:732-1198`, `PlaygroundApp.tsx:58-1444`; `single-slide-render.ts:1364`; `lib/core/overflow-probe.js:1559` | The plugin's browser half lives in the site, and each surface mounts it by name | **move into `lib/plugins/anima`** as a `hydrate` pass, `styles` and `draw` (§3.5) |
| anima | `studio/motion/skeleton.ts:126`, `slide-provenance.ts:320-366`, `motion-sheet.ts:174-183` | Writes the `anima` fence tag; handles the `chart-anima` class | `fences.<n>.insert`; `registers` data |
| several | `InsertControls.tsx:125-127` (`'mermaid'`, `'math'`, `'functionplot'`) and `:154-158` (one entry per inline kind) | The Insert menu names each plugin | **`fences.<n>.insert` / `inline.<n>.insert`** (§3.1) |
| several | `ComposeView.tsx:4106` (a CSS list of `data-lang=mermaid\|anima\|functionplot\|latticeplot\|math`), `chat-figures.ts:9-63` `FIGURE_LANGS`, `compose/fence-catalog.ts:79-82`, `compose/code-commands.ts:330`, `lib/core/code-shape.mjs:541`, `door-attr.mjs:74` | Hand lists of fence and class names | `fences.<n>.{label, layout}` + existing `render.figureClasses` → `studio.generated.mjs` |
| inline kinds | `compose/inline-objects.ts:125-185, 278, 336, 763-772`; PillEditor / AvatarPanel / IconGrid | Each kind typed by hand, and a fake `{plugin:'checks'}` entry | the generic `inline.<kind>.slot` record path, which `installedPluginKinds()` already uses at InsertControls.tsx:172 |
| chart-family | `playground/map-complete.js:22-23` (imports `kinds/map/*.basemap.json`, not in `hostApi`); `lib/lastmod.mjs:72-76` | Reaches into the plugin folder | the existing `data` role (`ctx.data()`); `extension-points.generated.json` |

### 2.2 LEGIT: generic hooks (about 22)

These read a generated table or a generic marker. They are the shape every row in §2.1 should take.

- `slide-thumb.tsx:23` `sourceHasDrawnFence`
- `article-projection.ts:33` `RUNTIME_DRAWN_FENCES`
- `present-guide.ts:7` `DRAWN_FENCE_CODE`
- `PluginsSettings.tsx:8`, `OffFencesNotice.tsx` `admitPlugins`
- `InsertControls.tsx:172` `installedPluginKinds()`
- `studio-warm.ts:164` `drawnLibraryUrls`

The rest are catalogs and copy: nav, `/plugins`, the landing page, and the model's knowledge text.

### 2.3 Fonts, sizes and colors, per plugin

These are checked against `engineering/typography.md` (the 12 `--fs-*` roles) and the palette tokens.

| Plugin | How it reads them | Defects |
|---|---|---|
| code (highlight.js) | CSS only: `--font-mono`, `--fs-body-compact`, `--code-*`, `--syntax-*` | none; this is the model |
| sparks | CSS only: `--fs-meta` × 0.85, `--chart-catN` | uses the older `--chart-catN` names rather than `--cat-N-mark`; a named color `black` inside `light-dark()` |
| math | `--warn` for errors (`math.render.js:142`), `--text-heading` from the layout, display sizes in em (1.5, 1.75, 2.4) | KaTeX's own fonts, which no palette controls; sizes outside the `--fs-*` roles |
| function-plot | CSS `var()`s, plus a probe of `--fs-meta` with a magic 45 | d3's `sans-serif` on the axes (#3664 open) |
| mermaid | a JS table of about 96 colors and `--font-body`, with two readers | px literals 14, 18, 20 and 22, plus `14px !important` in its stylesheet. typography.md:325-330 keeps Mermaid "independent of the scale" on purpose; §5 proposes reversing that, which is the owner's call. The two readers treat a missing token differently: `#000000` on the CLI bake (`lattice.js:1795-1800`) and `''` in the preview, where the empty string is load-bearing because it makes a slow webview retry (`mermaid.hydrate.js:225-229`). The parity test feeds both one fake reader by design (`diagram-theme-parity.test.js:63,168`), so drift between the two real readers goes unchecked |
| chart-family | role fonts in CSS; 29 px sizes in SVG units, scaled by `ctx.textScale` (`lib/transformers/chart-text-venue.js`, typography.md §"Chart text follows the venue"); a Node text-width table | the width table is keyed to the shipped fonts, not the palette's `--font-*` |
| anima | `var()` strings resolved in `docs/src/lib/anima/backends/paint.ts:16` | a third color probe; a `#888888` fallback in site code |

## 3. Design: the Studio reaches plugins through the contract

**The rule:** no code under `docs/src` names a plugin, and neither does `lib/core`, except the generic host modules. A surface reads generated tables and the host's markup (`data-lattice-hydrate`, `data-lattice-figure`, and the new `data-lattice-inline`). Every new field below is manifest DATA or a role module. The resolver checks each one, and `tools/build-plugin-registry.js` projects them into `studio.generated.mjs`, one table, so the Studio imports one thing.

**The gate:** a new `checkPluginMigration` arm, `studioNamesPlugin`, run by the existing ownership gate in `npm test`. It is not a new CI job. It counts plugin names (taken from the manifests, never a hand list) in code lines under `docs/src/{layouts,lib,playground}` and `lib/core`, skipping comments and the catalog files it lists. It starts as a ratchet. Its baseline is whatever the gate counts on its first run, per name occurrence; the audit's 64 is a hand count per mechanism, so the gate's number will differ. The baseline must reach 0 by the last PR. An added name fails it, and so does a count the baseline still holds but the code no longer reaches.

### 3.1 `insert`, `label`, `editor`: what the Studio shows

```jsonc
"fences": { "mermaid": { "as": "code",
  "label": "Diagram", "insert": { "hint": "A flowchart, sequence or state chart", "icon": "git-fork", "starter": "flowchart LR\n  A --> B" },
  "editor": { "grammar": "highlight" } } }         // the CodeMirror language comes from the plugin's own highlight role
// NEW: label, insert, editor. Class stems REUSE the existing render.figureClasses
// (plugin.schema.json:375-379, gated by drawnFigureClasses at budget 0), widened to cover code-shape and door-attr.
```

This replaces:

- the Insert menu's hand entries (`InsertControls.tsx:125-127`, `:154-158`);
- `fence-catalog` and the ComposeView CSS list;
- `chat-figures` `FIGURE_LANGS`;
- `code-commands`, `code-shape` and `door-attr` class stems;
- the playground's Mermaid language.

`icon` names a shape from the drawn-icon set, not a typed glyph (HARD RULE #29). Inline kinds take the same `insert` field.

### 3.2 `assets`: stylesheets and fonts a plugin needs in a document

```jsonc
"assets": { "styles": ["katex-css"], "fonts": "katex-fonts", "when": "used" }
```

`assets` adds no new file list. It **names keys of the existing `vendor` block**, which already pins `katex-css` and `katex-fonts` with their sha256, and it reuses `payload`'s `when` vocabulary. The only new thing is the role: "this vendor file belongs in a document's `<style>` / `@font-face`".

The host gives each surface one function, `pluginAssets(deckSource) → [{ plugin, styleUrl, fontFaces }]`, driven by `detect`. It is the one input for:

- preview frames, the present window and the warm-up;
- the CSP subresource list;
- `theme-fetch`'s font-face list;
- share-export's font inlining, the player's capabilities and the Export-to-Marp bundle.

`katexUrl` goes away. Two #22 consequences:

- an asset stylesheet that lands in a `<style>` of an assembled document goes through `sanitizeStyleText` at **one** call site, where today share-export has its own;
- the vendor `sha256` pins already in the manifest stay the integrity check.

### 3.3 `check`: diagnosing a fence before it draws

A **new role**, `<name>.check.js` exporting `check(body, ctx) → Promise<Diagnostic[]>`. It runs in the browser's draw frame, which is where `mermaid-parse` already runs. The Studio calls `pluginChecks(deck)` once for every plugin that declares `check`, and feeds the results to:

- the Studio's grounding;
- the model's prompt, under a channel named by the plugin's `title`;
- the lint panel.

Diagnostic IDs keep the `<plugin>/<id>` namespace.

**Why `check` is not a `lint` rule (HARD RULE #7).** A `lint` rule is pure and synchronous and runs through `lint-core.js`. A Mermaid parse needs the library, which loads asynchronously in a browser frame. So `check` stays a separate role, and its results never enter `lint-core` or the lint panel. They go to the model's grounding and to the figure's own error surface. Anything that can be checked synchronously from the source stays a `lint` rule.

**`remoteRefs` is manifest DATA, not a service** (the owner, 2026-12-05, replacing the `services.remoteRefs(body) → Ref[]`
this paragraph first planned). **Plugins do not define their security model** (the owner, the same day): walls and
sanitizers belong to the host, and they only narrow (2026-11-01-plugin-contract-hollywood.md). Three guarantees:

1. **The host owns enforcement.** The floor for a drawn fence's text (`lib/core/web-ref-readers.js`
   `BASE_FENCE_FORBIDDEN`: HTML media tags, fetch attributes, Markdown images, `url()`, `image-set()`, `@import`, `//`
   paths, entity codes) and the #22 sanitizer always run, for every block a runtime pass draws from its text, whatever
   a plugin declares, declares nothing, or is switched off. No reader of the floor consults plugin admission. A plugin
   drawn in the browser (`hydrate: "browser"`, and every zip or npm plugin) is not scanned: the page's content security
   policy (`lib/core/subresource-csp.mjs`) alone guards its fence text.
2. **A manifest only narrows.** Its rows add to the floor (`mergeFenceRefs`): a row with a floor row's `what` widens
   that row (either pattern refuses), a new row is added, and a decode name the floor reads keeps the floor's reading.
   The floor itself reads every drawn text as a library would, its ampersand-less `#58;` and `#colon;` included, so no
   plugin has to remember to turn a reading on. An allow-shaped field fails the schema.
3. **The host validates the patterns.** The resolver refuses a pattern that does not compile, reads back differently
   (it is written into a literal), carries a flag other than `i`, repeats a group, or uses a back-reference (where
   catastrophic backtracking lives: `(a+)+$`, `(a|a)*`, `(a*){25}`), each by name. No shipped row needs a repeated
   group, so the rule refuses them all rather than guess which are safe. The regex census,
   which must decide every literal the build writes, is the wall for every other slow pattern (it tracks Mermaid's
   `click` row as polynomial today).

The plugin declares only what its library adds (Mermaid: the `img:` shape, the `click` directive, `themeCSS`) and the
noun a refusal names. The build writes it as regex literals into
`lib/core/fence-refs.generated.js`, and the one scanner reads the floor and those rows for every fence a plugin owns,
in the door, both gallery gates, `remote-ref.js` and the linter. A service could not do it: the code door's sanitizer
page and the Studio's eager `remote-ref.js` can load only require-free `lib/core` leaves, and a service returns nothing
for a plugin switched off (§8.7).

### 3.4 The Studio export uses the bake contract

`deck-export.js` already waits on `[data-lattice-hydrate]`. Its figure bake selects `[data-lattice-figure]`, never `pre[data-lattice-hydrate="mermaid"]`. It cannot read `bake.generated.js`: that table is Node-only and lazily requires a subprocess bake. So the build writes a **browser-safe projection**, `figures` in `studio.generated.mjs`, built from each plugin's `hostApi` (Mermaid's `shared/baked-figure-tag` is already listed there). The export imports that table, not the plugin folder. **Exported bytes must not move.** A byte-identical Studio PDF of the diagram gallery is that PR's evidence; if a single byte moves, the PR stops for the owner's sign-off.

### 3.5 Anima moves into its plugin

`docs/src/lib/anima/{compile,hydrate,backends,schema}` moves to `lib/plugins/anima/` as:

- a `hydrate` pass (the runtime drives it through `passes.generated.js`, as it drives Mermaid's);
- `styles` (`.anima-prehide` leaves `single-slide-render.ts`);
- a `draw` entry.

DeckPreview and PlaygroundApp stop mounting it by name. This is the largest slice and the one most likely to move pixels, so it goes last and carries a pixel check of the motion gallery.

**Amended 2026-12-06 (§0 item 4): the source stays a workspace library; the plugin imports it.** Anima is about
2,300 lines of TypeScript, and two rules decide where TypeScript can live:

- **LPM §2:** a plugin's `shared/` holds `.js`, `.cjs` and `.mjs` modules only, enforced by the package-identity gate.
  The same section lets a plugin import the workspace libraries (`@laticent/*`).
- **npm:** `lib/` ships to npm as is, and Node will not strip types from a file under `node_modules`. A `.ts` file
  under `lib/` that Node ever loads breaks every installed copy.

So `docs/src/lib/anima` becomes the private workspace library `@laticent/anima`, with no build of its own: its entry
is `index.ts`, and each consumer compiles it from source. A built `dist/` was tried and dropped: the site resolved the
folder through it beside the source and carried two copies of the core (+646 B gzipped on the Studio's eager JS).
LPM §2 lets `lib/plugins/anima` import it, but a private library is never on npm, so nothing under `lib/` may
`require` it at run time: an installed engine could not resolve it. The plugin's `hydrate` pass, `styles` and `draw`
entry are generated JavaScript that a build step bundles from the library, the way `lib/export/anima-player-bundle.generated.mjs`
and Cenno's chart-reveal bundle already reach `lib/`. Publishing anima as its own package would be the owner's call. Moving the TypeScript into the plugin folder was weighed and dropped: it needed a spec change, a
gate change and a publish exclusion to hold. S7 lands in two PRs: the library first, with no change to any shipped
byte, then the plugin's pass and the surfaces that stop naming anima.

## 4. Inline-typed plugins: a first-class part of the contract

Math's `$…$` is the model for this pattern, and pills (`` `{LIVE}` ``), checks, sparks, icons and avatars are already in it. The contract has two ways to declare it today:

- **delimiter-typed**: `syntax` with `kind: "inline"` and `triggers` (math's `$`);
- **tagged inline code**: `inline` (pills, untagged; icons `^{…}`).

Both are in-tree only (§4.10 of the 2026-09-27 note). What is missing is what a **surface** needs, and a security contract written down in one place.

**One declaration covers both forms:**

```jsonc
"syntax": { "math_inline": { "kind": "inline", "triggers": ["$"], "anchor": { "after": "escape" },   // shipped today
  "atomic": true,                         // NEW: the editor, find/replace, spellcheck and the model's edits treat the span as one unit
  "editor": { "node": "atom", "preview": "render" },   // NEW: or "record" + slot, as pills already use
  "marker": "inline" } }                  // NEW: the host wraps the output in data-lattice-inline="math"
```

The name is `atomic`, not `opaque`: `opaque` already exists with another meaning (block rules only: "lint-core skips it", `plugin.schema.json:528-530`).

**What the host then guarantees, and what the Studio stops doing:**

- **One install.** Compose's raw-block, the boundary parser and the engine all install inline rules through `host-grammar.mjs`, in the host's order, with each rule's declared anchor. `raw-block.ts`'s by-name lookup goes away.
- **One scanner.** `deck-find.ts` asks the host which source ranges are opaque (`opaqueRanges(source)`, built from `detect` and the parser). It writes no `$` scanner of its own.
- **One marker.** Rendered output is wrapped by the host in `<span data-lattice-inline="<name>">`. Fit, trim, read-aloud and relationships select the marker and call the plugin's declared `plainText` service. `lib/core` stops knowing `.katex`.

### 4.1 Security, under HARD RULE #22

Inline syntax is the most exposed shape: it runs on every slide, over prose anyone can paste. The contract makes these six points **build- and test-checked**, not habits:

1. **Trust channel.** `syntax` and `inline` code load only from `lib/plugins/`. Zip, Studio, AI-made and npm plugins cannot carry either (2026-09-27 §4.10; 2026-10-16 threat model §6). Unchanged, restated as part of the contract.
2. **Output is untrusted at every gated sink.** HARD RULE #22 names four sink shapes, each gated by `checkPreviewHtmlSinks`:
   - a preview builder, which owes `sanitizeSlideHtml`;
   - a whole-document `<style>`, which owes `sanitizeStyleText`;
   - a CSS re-wrap;
   - a post-sanitize injection.

   A plugin's output reaches the Studio, the playground, `--player` and the Export-to-Marp bundle only through those. **The CLI's plain `.html`, and the PDF, PPTX and PNG captured from it, are the documented exception.** They keep the deck's own HTML live by design (sink note §10, §14), so on the CLI the inline contract leans on points 1 and 3, not on a sanitizer.

   **One allowlist, owned by the plugin.** KaTeX's output vocabulary is written down three times today:
   - `ADD_TAGS` in `lib/core/sanitize-slide-html.mjs:69` (`semantics`, `annotation`);
   - `KATEX_VOCABULARY` in `lib/plugins/host-katex-wall.js`;
   - `KATEX_ALLOWLIST` and `canonicalKatexHtml` in `lib/export/marp-bundle-math.js:189,529`.

   The contract moves them into one manifest field, which all three read:
   ```jsonc
   "sanitize": { "tags": ["semantics", "annotation"], "attrs": ["encoding"], "why": "KaTeX 'htmlAndMathml' emits MathML for screen readers" }
   ```
   The build refuses an entry with no `why`. That makes #22's "a new allowlist entry carries its justification" mechanical, and the field replaces three lists rather than adding a fourth.
3. **Library limits are declared once.** A manifest field, `limits`, holds the limits that keep a library safe:
   - **KaTeX on the CLI** already runs inside a wall: `host-katex-wall.js` runs it in QuickJS/WebAssembly with a 128 MB memory cap, a 256 KB stack and 5,000 ms per formula, then checks the output against its vocabulary. Those numbers move into `limits`.
   - **KaTeX in a browser** has no wall. `katex-browser-stub.js` calls KaTeX directly with its defaults: `trust: false`, which already blocks `\href`, `\url`, `\includegraphics` and `\htmlClass`; `maxExpand` of 1000; and `maxSize` unbounded. **That is the one real gap.** The browser render gets an explicit `maxExpand` and `maxSize` from `limits`, and the time budget the host already applies.
   - **Mermaid**: its `securityLevel` goes in the same field.
4. **Hostile fixtures are part of conformance.** Every inline plugin's `fixtures.md` carries a `## hostile` group, run by the existing conformance harness:
   - a script breakout (`$\text{</span><script>}$`);
   - a `javascript:` link (`$\href{javascript:alert(1)}{x}$`);
   - an expansion bomb (`\def\a{\a\a}`);
   - a `` `{x" onmouseover="…}` `` pill.

   Each must render inert (escaped source or the declared `degradesTo`) and stay inside the time budget. The resolver refuses an inline plugin with no hostile group.
5. **Diagnostics are text.** `ctx.report` detail renders as text, never markup. Unchanged, now listed.
6. **Collisions and swallowed triggers fail the build** (2026-09-27 §4.4). Unchanged, now listed.

## 5. The design voice: one port every library adapter reads

**Amended 2026-12-04 (§0):** S5 keeps size and faces. The color half below lands on #3562, where the owner chose "Mermaid derives its colors from core tokens"; S5 reads what #3562 ships rather than building a second color path.

**`lib/palette/voice.js`**, beside #3663's `lib/palette/contract.js`. It holds the roles a library sees, as data, in **two halves that resolve differently**.

**Color: read by token, validated against the contract.**

```js
VOICE.color = {
  text:    { ink: 'text-body',    ground: 'bg' },
  heading: { ink: 'text-heading', ground: 'bg' },
  muted:   { ink: 'text-muted',   ground: 'bg' },
  error:   { ink: 'warn',         ground: 'bg' },
  catLabel: (n) => ({ ink: 'cat-on-fill', ground: `cat-${n}-fill` }),   // a label sits on its fill, not on the canvas
  // … one row per (ink, ground) a library actually paints; Mermaid's subcontainer grounds included
}
```

Each role is an `{ink, ground}` pair, and a unit test checks every pair against #3663's `contractPairs()`, which is keyed `ink|ground` exactly as `check-seam.js` keys it. That is the reuse (HARD RULE #15): the voice adds no second contrast list, and no library can paint a pair the palette never promised. **What it does not do:** it proves the voice table sits inside the contract. It does not prove what Mermaid actually paints. #3663's stated limit, that JS-set inks are reachable only by rendering, still stands, and its rendered-cell matrix (session C) remains the proof.

**Size: derived from the venue, not read as a token.** `--fs-meta` resolves to a container-relative `calc(N * cqi * --fs-scale * …)`. The CLI bake's `:root` regex has no layout and cannot turn that into the literal px Mermaid's `themeVariables` need. So size is not a token read. A text role names its `--fs-*` role (`tick → --fs-meta`, `title → --fs-h3`, …), and the px a library receives is that role's ratio times the venue factor the chart family already uses: `ctx.textScale` (`lib/transformers/chart-text-venue.js`, typography.md §"Chart text follows the venue"). One mechanism, already shipped and already documented, now shared with the libraries.

**Faces** are read by token (`--font-body`, `--font-label`, `--font-mono`), which both readers can resolve.

**One resolver, two readers, three states.** `resolveVoice(read)` takes the host's existing `ctx.token` in the browser (finally used) and the bake's existing `readToken` on the CLI. A read is one of:

- `resolved`;
- `pending`: the preview's load-bearing `''`, which keeps a slow webview retrying instead of painting black (`mermaid.hydrate.js:225-229`);
- `missing`: a `voice/missing-token` diagnostic plus the contract's fallback, replacing the bake's silent `#000000`.

A second parity test runs **both real readers** on rendered palettes, light and dark, across the palettes. The existing fake-reader test stays: it checks the map, which is its stated job.

**What adapters may do:** read `ctx.voice` (bake and hydrate) for type and palette. A new ownership arm, `adapterReadsVoice`, refuses these in `lib/plugins/**` adapter JS:

- `getComputedStyle`;
- `'--` token strings;
- `font-family` literals;
- px font literals.

It excludes `vendor/`, and it lists the reads that are layout measurement, not voice: the flowchart and state-chart layouts, `standalone-svg.js` and `figure-scope.mjs`.

**Sizes overturn a documented choice.** typography.md:325-330 keeps Mermaid "independent of the scale" on purpose, and :319 anchors KaTeX's em to the scaling container. Moving Mermaid's 14, 18, 20 and 22px onto `--fs-*` roles via `textScale` reverses the first. That is a canonical doc's meaning, so it is part of the owner's plan approval, not something a PR decides alone. KaTeX's em anchoring already follows the scale and stays.

**Fonts:** a library never picks a face. KaTeX keeps its math faces (a math face is part of the notation, not a palette choice), declared once as `assets.fonts` with `role: "notation"`. Its surrounding text and error box take `voice.type.body`. d3's `sans-serif` is overridden through `voice.type.tick` (#3664's fix, folded in).

**Adapters that move onto it:**

- `mermaid-theme-map.js` (its `MERMAID_VAR_MAP` becomes voice role → Mermaid key, and its px literals become `--fs-*` roles);
- function-plot (its `--fs-meta` probe and the 45 go);
- anima `paint.ts` (it moves with §3.5);
- the chart family's text-width table, which becomes keyed by the palette's resolved face, not a shipped face name.

**This changes exported bytes.** Mermaid at 14px moves to `--fs-meta`, and pie text moves to roles. So that PR stops for the owner's sign-off with dark and light renders of the diagram and chart galleries.

## 6. What this note does not change

- Section transforms and deck-wide passes stay first-party (2026-09-27 §4.3).
- The trust channels stay as they are. No new channel may carry code.
- `math: false` stays as a shim.
- No new CI job or hook: both new arms run inside the existing ownership gate in `npm test`.
- #3663's contract, fence and baselines are read, never edited. A change to them goes through the fence (`tools/lib/fence.js`).

## 7. Independent check (HARD RULE #25, one `checker`)

The checker found 13 issues, and all are applied above:

1. The four #22 sink shapes were misnamed, and the CLI `.html` exception was missing (§4.1 point 2).
2. KaTeX's vocabulary already exists three times. `sanitize` now replaces those lists rather than adding a fourth.
3. The CLI KaTeX wall was missing. The limits gap is browser-only (§4.1 point 3).
4. `classStems` duplicated `figureClasses`. It is reused.
5. `assets` duplicated `vendor`. It now names vendor keys.
6. `opaque` clashed with an existing field. The new field is `atomic`, and the note marks which fields are new.
7. `bake.generated.js` is Node-only. The export now reads a browser-safe `figures` projection (§3.4).
8. typography.md already covers chart text through `textScale`. The note reuses it and states the reversal it proposes.
9. A CLI reader cannot resolve a cqi size. Size is now derived from the venue factor (§5).
10. The contract has no pair IDs. Voice roles are `{ink, ground}` pairs checked against `contractPairs()`, and the note no longer claims to close #3663's rendering limit.
11. The preview's `''` is load-bearing. It is kept as the `pending` state.
12. `check` overlapped `lint`. The reason it is a separate role is now stated.
13. `adapterReadsVoice` would have caught vendor code and layout measurement. Both are excluded.


## 8. As built

### 8.1 S1: the table and the ratchet

**`lib/plugins/studio.generated.mjs`**, projected by `tools/build-plugin-registry.js` with the other generated tables.
Plain frozen data; it ships in the Studio's startup JavaScript, so it holds only what a surface reads. S1 projects every
fence (its plugin, its `body` grammar, its alias names, and `drawn`: `pass` or `browser` when a browser draws it); S2 adds
the fields of §3.1.

**`studioNamesPlugin`**, the plugin migration's tenth arm (`tools/check-ownership.js`), run by
`test/unit/plugins/migration-ratchet.test.js` and `checkPluginMigration` in the ownership gate. No new CI job. Its
envelope, as built:

- **Where:** code under `docs/src/{layouts,lib,playground}` and `lib/core`. Comments are blanked with TypeScript's
  scanner, so a `//` inside a string is not a comment. Tests, generated files, `.d.ts` and vendored `dist/` builds are
  exempt, and so are two catalogs: `docs/src/lib/nav.mjs` (the site's navigation) and
  `docs/src/lib/architect-knowledge.js` (the model's knowledge text).
- **What:** names read from the manifests, never a hand list. For every plugin that brings a fence or a library
  (`fences`, `payload`, `vendor`): its name, its fences and aliases, the npm packages it vendors, and its payload's
  global. Each counts in four spellings: as itself (`'mermaid'`, `data-lang=mermaid`), as a camelCase prefix
  (`katexUrl`), inside a camelCase word (`ensureKatex`), and in CONSTANT_CASE (`KATEX_VOCABULARY`).
- **Not counted:** a name right after a Markdown fence opener (```` ```mermaid ```` in a sample deck is authored content),
  a name after `layout=` (a layout), a capitalized name that is a JavaScript global (`Math`), and a name that is also a
  layout (`math` is `lib/layouts/math/math` too, so the bare word is ambiguous; the math plugin is counted through
  `katex`). Plugins whose names are plain words and that bring no fence or library (`code`, `image`, `pills`, the
  inline kinds) are outside it: no static count can tell `'image'` the media kind from `'image'` the plugin. The inline
  kinds' own row in §2.1 is closed by its slices, not by this count.
- **Narrower than §3's rule, for now.** §3 says no code under `docs/src` names a plugin; the gate scans the three roots
  the plan named, in script files. `docs/src/pages/*.astro` (`studio.astro` and `playground.astro` carry `katexUrl`) and
  `docs/src/styles/*.css` are outside it. S3 widens the scan to `docs/src/pages` in the PR that removes `katexUrl`, so
  that widening lands with a falling count. **Known limit:** in JSX text, a URL's `//` reads as a line comment, so a
  name after it on the same line is not counted (none in the tree at the first count).
- **The baseline** is per occurrence, `tools/studio-plugin-names-baseline.json`: each file's count per name, held
  exactly. A new name fails; so does a count the code no longer reaches. `npm run studio-names:bless` writes it and
  refuses to raise any count.

**The first count:** 474 names in 77 files at `683489f` (katex 214, mermaid 143, anima 100, function-plot 14,
latticeplot 3). The audit's 64 is a hand count per mechanism; this is per occurrence, so the two differ, as §3 said they
would.

### 8.2 S2: `label`, `editor`, `insert`

As designed in §3.1, with three changes found while building it:

1. **No `editor.grammar`.** A fence's `body` already names the grammar that colors it (`mermaid`, `json`, `tex`), and
   it is what the Compose picker used. Reusing it (HARD RULE #15) left `editor` for what a source editor says about the
   fence: `layout` (the layout the one-line hint names) and `note` (the line under the picker row).
2. **`insert.order` and `insert.layout`.** `order` keeps the Insert menu in the order it had. `layout` is the layout a
   slide made for the figure alone takes, which the chat's figure tile reads. It differs from `editor.layout` on purpose:
   a plot pairs with the `math` layout, and the chat has always drawn it on `content`.
3. **The class stems read `drawn`, not `figureClasses`.** `render.figureClasses` is the drawn plugin's output class,
   counted as a selector by `drawnFigureClasses` at budget 0. Adding `functionplot` there would count the math
   layout's `.functionplot` rule; adding `katex` would count `lib/core`'s `.katex` selectors, which are S6's. So
   `code-shape.mjs` takes the browser-drawn fence names from `STUDIO_FENCES` (`drawn`), and `katex` stays a host
   typesetter stem beside `mjx` and `hljs` until S3's `assets` names it. **`door-attr.mjs` waits for S4:** the CLI's
   sanitizer page inlines it with exactly one import rewritten (`lib/packages/code-door-worker.js`,
   `DOOR_ATTR_IMPORT`), so it cannot import the table; its stems move with `remoteRefs`, which reaches it through
   `remote-ref.js` (§8.7).
4. **Every row carries every key.** A field a manifest leaves out projects as `null`, so a TypeScript reader sees one
   row shape, not a union that hides the optional keys.
5. **The picker's order follows the Insert menu.** The fences the Insert menu offers come first, by `insert.order`
   (Diagram, Equation, Plot), then the rest (Motion). Before, Motion was second.
6. **The chat writes an equation as a `math` fence**, the plugin's own, where it wrote a `$$` block. The two render the
   same (the math plugin's fence is documented as "the same as a `$$` block"); the figure tile is not exported.
7. **Before the inline editors load, Insert offers Check too**, disabled and saying why, like Pill, Spark, Avatar and
   Icon. Before, Check alone was hidden until then. A kind is offered once its editors load if the Studio has them
   (`InsertControls.test.tsx` pins both orders).
8. **The zip door takes an allowlist of fence keys** (`body`, `aliases`, `placeholder`, `as`), as it already did for
   inline kinds, so a field added for in-tree plugins is refused until it is named on purpose.

Each field is in-tree only (`spec/LPM.md` §3.3, 0.14-draft): `lib/core/code-shape.mjs` refuses a zip plugin's fence that
carries one.

### 8.3 What S2 replaced

The Insert menu's fence and inline entries (`InsertControls.tsx`, their icons through `insert-icons.ts`, keyed by icon
name), `LATTICE_FENCES` (`fence-catalog.ts`), the ComposeView CSS list of engine fences (now `pre.cs-code[data-figure]`,
set from `isEngineFence`), `FIGURE_LANGS` (`chat-figures.ts`), `ENGINE_FENCE_CLASS` (`code-commands.ts`), and the plugin
half of `RUNTIME_CLASS_STEMS` (`code-shape.mjs`). The ratchet's baseline moved down in the same commit: 474 → 441 names,
77 → 73 files.

### 8.5 S3: `assets`, and `katexUrl` goes

As designed in §3.2, with these as-built details:

1. **The field.** `assets: { styles, fonts, when, marks }` on the math plugin, naming its `vendor` keys `katex-css` and
   `katex-fonts`. `marks` is new: the output classes (`katex`) that say a document holds the plugin, so a surface can
   ask "does this markup need the sheet" without naming KaTeX. S6's `data-lattice-inline` marker replaces it.
2. **The reader.** `lib/plugins/plugin-assets.mjs` derives each asset beside the runtime (`pluginAssets(runtimeUrl,
   need)`, where `need` is the markup or the plugin names a deck uses), as `drawn-library.mjs` does for Mermaid's
   library. The staged path is the vendor path less `vendor/` (`katex/katex.min.css`), the address the site has
   always served, so no surface's URL changed. The plan's `pluginAssets(uses)` takes the runtime URL too, because
   the address is beside the runtime. Its data is its own module, `assets.generated.mjs`, not part of
   `studio.generated.mjs`: the preview builders import it eagerly, and sharing the Studio table carried every fence's
   words into the Studio's, the Playground's and the home page's startup JavaScript (CI's route budget measured +802 B
   gzip each), the same reason `drawn-library.generated.mjs` stands apart.
3. **What went.** `katexUrl`, the stylesheet's URL, is gone from every page, island, bridge, frame builder and test.
   The preview, the Stage, the single-slide frame, the Read pane and the Share export read the reader. The CSP's
   `katexUrl` option became `assetUrls` (a list); the CLI never passed it, so its policy is unchanged. The name
   `katexUrl` survives in the warm-up, `render-engine.ts` and `shareMarp`, where it is a DIFFERENT file: KaTeX's JS
   bundle (`lattice-katex.js`), loaded by `ensure-katex.ts`, which the audit routes to the generic payload loader, not
   to `assets`. Those names stay, and the ratchet keeps counting them.
4. **Only the live previews link the sheet.** `buildSrcdoc` takes `pluginStyles`, an opt-in that the preview
   (`deck-render.js`) and the Playground's measuring frame set: the callers that passed `katexUrl` before. The Studio's
   export capture, Print and the player's measuring frame never linked it and take their math faces from the palette
   (`ensureKatexFaces`), so they still do not, and their bytes cannot move through this change (the checker's finding).
5. **#22: the guard stays at each sink.** The plan said the asset sheet would be sanitized at one call site. Built
   that way (once, where the sheet entered the Share export), the checker showed it was weaker: `splitKatexSheet`
   rejoins the text on either side of each `@font-face` block, so a `<` before a face and `/style>` after it come out
   of the split as a live terminator. So the export guards the rules and the faces each at its own `<style>`, as it
   did before, and the census stays at 5. One call site per sink is the real invariant; one per sheet is not safe here.
6. **The ratchet** now scans `docs/src/pages` too, as §8.1 promised. The features page and the Plugins hub are
   catalogs; the anima prototype (`proto/anima.astro`, 5) entered the baseline by hand in the same commit, as new
   coverage. The count fell from 441 names in 73 files to 364 in 57, all by migration.
7. **In-tree only:** the zip door refuses `assets` with `payload` and `vendor`.

### 8.6 S4 (PR 3): `check`, and the export's `figure`

As designed in §3.3 and §3.4, with these as-built details. `remoteRefs` (§8.7) is the next PR, from `main`, as the
desk set it (2026-12-05).

1. **The check role.** `contributes.check: true` and `<name>.check.mjs` exporting `check(body, ctx)`. The file is
   `.mjs`, not the `.js` §3.3 named: the Studio imports it as source beside `draw-host.mjs`, and a CommonJS module with
   its own `require` breaks the docs dev server's shim (`vite-cjs-lib-dev.test.ts`). It returns `Diagnostic[] | null`,
   not only `Diagnostic[]`: `null` is the "no answer" that `mermaid-parse.ts` already kept apart from `[]`, and the
   contract would lose it otherwise. "Runs in the draw frame" means what `mermaid-parse` did: the module runs in the
   page, and `ctx.draw` sends each job to the sandboxed frame under the plugin's own kind, so the page loads no library.
2. **The runner.** `checks.generated.mjs` lists each checking plugin's `title`, its fence names and its module, imported
   lazily. The extraction reads it eagerly for the fence names and titles; the alternative, a `check` flag on
   `STUDIO_FENCES`, measured worse (+816 B gzip against +341 B), because the Studio table then split into a chunk of
   its own. `plugin-checks.ts` (eager, the fence extraction the signature memo reads) and `plugin-checks-run.ts` (lazy,
   `pluginChecks`) replace `mermaid-check.ts` and `mermaid-parse.ts`; both name no plugin. Each plugin's answer is all or
   nothing: a fence with no answer, a malformed answer, or a deck past the bounds (40 fences, 20,000 characters each)
   leaves the plugin with no entry. Before, a deck past the bounds was reported clean for the fences it had not checked.
3. **The prompt.** The model reads `${title}: problems the plugin's own check reported …` and, when clean,
   `${title}: every one in this deck passes the plugin's own check.` The agent's `check_deck` says a plugin's fences
   were "not checked" when they are in the draft and it gave no answer; the host names those (`uncheckedTitles`), so the
   lazy agent imports no part of the extraction and the Studio island keeps it in its own chunk. The lint panel does not get these: §3.3's
   own "why not lint" paragraph rules it out, and its first list was wrong to include it.
4. **The export's `figure`.** §3.4 planned the table inside `studio.generated.mjs`, built from `hostApi`. Two things
   moved it. `studio.generated.mjs` is plain data in the Studio's startup JavaScript, and the bake is code the export
   alone runs. And once the Studio reached Mermaid only through the registry, the structure gate found all three of
   Mermaid's `hostApi` entries stale. So the bake is a declared role like `check`: `contributes.figure: true` and
   `<name>.figure.mjs` exporting `figure { openTag, finishRoot }`, listed in `figures.generated.mjs`. `deck-export.js`
   builds each wrapper with `openTag` and finishes each root with `finishRoot` (the CLI worker's background and xlink
   namespace, which was a second Mermaid branch in the export). Mermaid's `hostApi` list is gone and
   `HOST_API_CEILING` fell from 14 to 11 (followups.d/2630-p2-host-tools-read-plugins-as-data.md).
5. **Bytes.** The Studio's PDF and webpage exports of the diagram gallery, less its gitGraph slide, match `main`, and the
   CLI PDF of the whole gallery is byte-identical (the PR's evidence). The PDF comparison masks `/ModDate` and the XRef
   offsets it shifts; the webpage comparison maps Iconify's random element ids to their order of appearance. gitGraph is
   left out because Mermaid gives each unnamed commit a random id and prints it, so its Studio exports differ from run to
   run on any tree (followups.d/3666-p3-mermaid-random-ids.md).
6. **The ratchet** fell from 364 names to 340: `mastro.ts` 3, `mastro-agent.ts` 5, `mermaid-check.ts` 1,
   `mermaid-parse.ts` 7 and `export/deck-export.js` 8.

### 8.7 S5: the design voice

Read against `main` `14c8e492`, after #3562 (token system 1.0). What §5 still asked for, what #3562 made moot, and what
was built:

1. **Dropped, moot after #3562.** §5's `VOICE.color` as the source of Mermaid's palette, and `MERMAID_VAR_MAP` becoming
   "voice role → Mermaid key". #3562 put Mermaid's colors on core tokens through its own 166-key map, so the map stays
   Mermaid's and keeps naming tokens. What changed is WHO READS them: both readers are the host's now (point 3), so no
   plugin reads a token itself. §5's `catLabel(n)` pair (`cat-on-fill` on `cat-{n}-fill`) named tokens #3562 renamed;
   no adapter needs it, so it is not in the voice.
2. **`lib/palette/voice.js`.** Color roles `text`, `heading`, `muted`, `label`, `error`, each an `{ink, ground}` pair, held
   inside `contractPairs()` by `test/unit/theme/voice.test.js` (the error ink is `--warn` on `--bg`, as §5 drew it: the
   ink every plugin error surface already uses). Faces `body` and `mono`, read by token. Not `label` yet: the sketch
   finish re-points `--font-label` on `sketch-headings` slides too, and the CLI's offline reader re-points only for a
   hand-body scope, so the two paths would disagree there; it joins with its first consumer and that re-point. Text
   roles `label` (`--fs-meta`), `title` (`--fs-body-compact`), `key` and `value` (`--fs-body`), each within a pixel of
   the literal it replaced; `textPx` derives the px from `lib/typography/scale.js` (the source of every `--fs-*`
   value), not a second table. `resolveVoice(read)` reports `resolved`, `pending` or `missing` as §5 drew it.
3. **The host builds it, and the reader moved.** A plugin may not import `lib/palette` (tools/structure.js keeps it in
   its folder), so `lib/plugins/host-voice.js` builds the voice for each host and hands it over as `ctx.voice`: the
   bake's (`bakeVoice`, over `readScopeToken`), the runtime pass's (`browserVoice`, over the live section), and a
   hydrate's type half (`typeVoiceOf`, self-contained so the CLI export page can serialize it). Mermaid's browser
   reader moved unchanged from the pass (`openSectionReader`) to `lib/palette/voice-reader.js`, with `srgbToRgba` and
   `writtenSide`. §5 said the browser side would use `ctx.token`; that reader cannot resolve `light-dark()` to the
   spelling Mermaid needs, so the probe reader moved instead.
4. **Size: the slide's own `--fs-*`, from one table.** §5 named `ctx.textScale`, and the first build took the chart
   family's factor, `chartTextGrowth(venue)`. The inversion review on #3829 measured where that left the slide: it
   matched `--fs-meta` on a landscape laptop slide only (square 22.1 px against 36, story 30 against 36, portrait hall
   61.5 against 47.6, `scale-2xl` 15 against 22.5), because it ignored each shape's handheld default, the venue lifts
   and `scale-*`. The owner chose correctness over the narrower fix (2026-12-05: "a scalable and sustainable solution
   that is correct when we release"). So the venue and shape rules moved into one table, `lib/typography/venue-type.js`
   (`--fs-scale` and the meta, compact and chrome lifts per shape × venue, the `scale-*` rungs, the handheld
   exemptions). `tools/build-venue-type.js` writes the CSS rules from it into a GENERATED region of base.modifiers.css
   (`build:check` fails on a hand edit), `lib/core/resolve-venue.js` derives its step table from it, and `textPx` is
   the product the token computes: coefficient × reference width × `--fs-scale` × the role's lift. Where the slide is
   travels as `{ family, venue, scale }`: in the bake's scope (from `slideAt`, which applies the deck's `size:`,
   `venue:` and front-matter `class:` and the `keeps-laptop` rule) and its key, and from the live section's
   `data-family` and classes in the browser. `test/integration/voice/voice-type-parity.test.js` renders seven sizes ×
   seven deck venues × six slide forms and holds the voice, the CLI's `slideAt` and the cascade's computed tokens equal.
5. **`missing` replaced `#000000`.** The bake's `readPaletteToken` returns null on a miss; the voice warns
   `voice/missing-token` once per token and hands the library '' (Mermaid then derives that key itself). The preview's
   empty string stays `pending` and keeps its retry budget.
6. **Adapters moved.** Mermaid: `fontSize` and the three pie sizes are text roles, `fontFamily` the voice's body face;
   the pass's three other reads (the texture probe, the theme-landed wait, the font preload) go through `ctx.voice`.
   function-plot: the `--fs-meta` probe is gone; its 45 is named (`PLOT_WIDTHS_PER_LABEL`) and multiplies the voice's
   label px. The chart family's text-width table picks its row by the voice's body face (`bodyFamilyOf`, read from the
   type-set table, and `rowOfFamily`), replacing a hand list of class names (`INTER_SETS`); a type set whose body face
   has no measured row fails `text-measure-faces.test.js`.
7. **The gate.** `adapterReadsVoice`, the plugin migration's eleventh arm, inside `checkPluginMigration` (no new CI
   job). It counts five shapes in a library adapter's own JS (a plugin with `payload` or `vendor`: mermaid,
   function-plot, math), excluding `vendor/`. One file is sanctioned at its exact count: `mermaid.draw-shim.mjs`, whose
   reads are @font-face descriptors and a hidden tooltip's base style. Measured: 20 on `main`, 0 after.
8. **The second parity test.** `test/integration/voice/voice-reader-parity.test.js` runs the CLI's reader (lifted from
   lattice.js by source) and the browser's (in Chromium, on the preview's `composeCss` cascade) on every palette's chain,
   on a light and a `_class: dark` slide, and compares the whole Mermaid theme and the voice's colors and faces: 33
   palettes, both modes, no difference. Breaking `writtenSide` turns it red.
9. **Not done here.** KaTeX's surrounding text and error box, and the `assets.fonts` `role: "notation"` declaration
   (§5 Fonts), belong to the inline slice (S6). anima `paint.ts` moves with anima (S7).

### 8.8 S4 (PR 3b): `remoteRefs` as data, on the host's floor

As §3.3 now says, with these as-built details.

1. **The floor** is `BASE_FENCE_FORBIDDEN` and `BASE_FENCE_NAMED` in `lib/core/web-ref-readers.js`, the generic rows
   of Mermaid's old list (eight of its eleven, the entity row whole) and its decode table, which reads every drawn
   text's ampersand-less spellings too (on `main` only Mermaid's list did; a plugin that forgot to ask would have read
   less, the red team's finding). `mergeFenceRefs(policies)` adds the plugins' rows
   to it: a shared `what` ORs the patterns into the floor row, at the floor row's place in the refusal; a new row goes
   before the floor row its `before` names (Mermaid's `img:` before the media tag, `click` before `url()`, `themeCSS`
   before `@import`), so a refusal still names the same construct first. An empty list, or `[undefined]`, is the floor.
2. **The table.** `lib/core/fence-refs.generated.js`, written by `tools/build-plugin-registry.js`, holds `FENCE_REFS`
   (by plugin: `noun`, `named`, `forbidden` as `[what, /literal/, before]`), `DRAWN` (each runtime-drawn
   fence with its plugin and three literals: `marks` for a class, `info` for an info string, `opener` for a fence-shaped
   line), `CLASS_PART` (the code door's class rule) and `DRAWN_HINT` (the linter's pre-filter). Every regex is a
   literal, so the census sees it; a fence name is checked plain before it is written into one. It is the first
   registry output under `lib/core`, because its readers are: the code door's page inlines remote-ref.js's
   `./sibling.js` files and nothing else (`lib/packages/code-door-worker.js:50-53`).
3. **Every match counts.** A class naming two drawn fences is read against both plugins (`drawnFencesOf` filters);
   the image blocker and the linter do the same. Front matter, which Insert turns into a slide, is read against the
   floor and every plugin's rows (no row dropped for a repeated label).
4. **The resolver** refuses `remoteRefs` on a plugin whose runtime pass does not draw its fences, and every pattern
   error by name (`remoteRefPatternErrors`). A runtime-drawn plugin with no `remoteRefs` is read against the floor.
5. **Pinned.** `test/unit/core/fence-refs.test.js` holds each guarantee with a failing arm, measured: the floor removed
   fails 5 tests, a shared label that replaces instead of widening fails 2, a plugin that redefines a floor name fails 1,
   no backtracking check fails 2, the floor's bare-hash entity spelling dropped fails 2, Mermaid's `click` row weakened fails 1. Every row's `refuses` examples are read
   through the fence reader, a drawn block, the page, front matter and the CLI gallery gate.
6. **Unchanged, proven by difference.** A harness runs `main`'s scan and this one over every Markdown file in the tree,
   every fence in them, seven seeds of the Mermaid and web-reference fuzzers, the beacon payloads and 3,000 HTML soups,
   through every reader and the linter's security rules, and compares each output exactly, order included (a refusal
   names the first finding). The adversarial trio repeated it on the door, the image blocker's arguments and the real
   sanitizer page. The PR body carries the counts.
7. **The ratchet** loses every Mermaid name in `remote-ref.js`, `web-ref-readers.js`, `door-attr.mjs` (and its
   `functionplot`), `fence-shaped-bodies.js` and the Studio's gallery gate. `door-attr.mjs` keeps the retired
   `data-mermaid-` prefix in `ENGINE_DATA` on purpose (an old marker stays refused); the ratchet does not count it.

### 8.9 S6: the inline contract, and security as the host's

As §4 and §4.1 say, with one design point changed and these as-built details. Spec: `spec/LPM.md` 0.18-draft, §3.5 and §3.6.

1. **No `sanitize` field.** §4.1 point 2's draft let a manifest declare a tag and attribute allowlist. That RELAXES the
   sanitizer, which the Hollywood note forbids ("walls and sanitizers belong to the host, and they only narrow") and the
   owner's 2026-12-05 answer settled ("plugins do not define their security model"). As built, a manifest declares its
   output kind (`render.output`: `html` or `mathml`) and the host owns one profile per kind in the security spine's
   table, `lib/core/output-profiles.js` `OUTPUT_PROFILES`, each group with its `why`. It replaces the three lists §4.1
   named: the slide sanitizer's `ADD_TAGS` now adds every profile's `slideTags`; the wall (`host-katex-wall.js`) checks
   each element against the attributes ITS group allows (the old list was flat); the Export-to-Marp bake builds its
   grammar from the same groups and keeps its stricter style-value rule. The draw frame's `draw.output` was already this
   shape (`preview-draw-host-impl.ts` `PROFILES`).
2. **`limits`** are the profile's ceilings, each `to: "library"` (KaTeX's `maxSize`, `maxExpand`, `trust`) or
   `to: "wall"` (`timeMs`, `memoryBytes`, `stackBytes`, the wall's three, moved out of the wall). A manifest may only
   lower a ceiling. The host binds `ctx.wall(lib)` to the plugin's kind and bounds and passes the library bounds LAST on
   every call, in Node and through the browser stub; the browser bundle reads the same numbers from
   the host's build of that bundle (`tools/build-katex-provider.js`, an esbuild `define`): a plugin may not import a host file
   (`npm run structure`'s plugin boundary). S0's `katex-limits.mjs` is gone.
3. **The three guarantees** of #3845, pinned by `test/unit/core/output-profiles.test.js`: (1) the host enforces: the
   wall refuses output off the profile per element and fails closed, a plugin that declares `html` still gets the full
   sanitizer, and a renderer that passes `trust: true` and huge bounds gets none of them; (2) a plugin only narrows:
   `effectiveLimits` keeps every ceiling against any request, and the schema has no field that adds vocabulary;
   (3) the host validates: the resolver refuses an unknown kind and every out-of-bounds limit by name, and
   `outputProfileErrors` censuses the table (a reason on every entry; no fetching, scripting or handler attribute; no
   raw-text or integration-point element; no covering position; no fetching style function).
4. **Unchanged, proven by difference.** The wall's PARITY and SWEEP tests (every shipped formula in three output modes,
   and every command in KaTeX's source) pass the per-element check byte for byte. The Export-to-Marp bake, run by
   `main`'s module and this one over the same 6,910 typesets: 6,898 identical, and the 12 that differ were written out as
   TeX before and are baked now (`\smallint` carries `largeop`, `\newline` carries `linebreak`, which the wall already
   admitted and the bake's narrower list did not).
5. **The marker.** `syntax.<rule>.marker` and `fences.<name>.marker`: the host (`host.js` `markOutput`) wraps an inline
   rule's drawn output in `<span data-lattice-inline="<plugin>">` and stamps a block's root element, so `p:has(> …)`
   and every selector on the display block hold. A degraded render is not marked: it is the author's source.
   `data-lattice-inline` joins `HOST_MARKERS`, so an author cannot forge it. `math.services.js` `plainText` carries the
   MathML-mirror reading relationship.js wrote (and its reasons); relationship.js, slide-facts, guards-trim, fit-measure,
   the calco reader and the bake-off proto select the marker. This is the slice's one change to rendered bytes.
6. **One install, one set of ranges, queries by name.** `installGrammar` gains `only` and `wrap`, and Compose's
   raw-block installs every `atomic` rule through it (no lookup by name). `lib/plugins/inline-contract.mjs` gives
   `opaqueInlineRanges` and `opaqueBlockLines` from the same rules on a CommonMark parser, and `deck-find.ts` lost its
   two `$` scanners; `test/unit/plugins/inline-contract.test.js` holds them to the engine over every shipped line.
   `detect.generated.mjs` gains `DETECT` (by plugin) and `QUERIES` (by question: `usedOutsideCode`, `blockOpener`).
7. **The Studio's KaTeX paths became plugin paths.** `ensure-katex.ts` became `ensure-plugin-libraries.ts`, driven by
   the manifest's new `assets.library`; the palette fetcher's KaTeX faces became each plugin's faces, found by the shared
   file-name prefix of its font directory (`assets.generated.mjs` `faces`); the Webpage export inlines any plugin's sheet
   (`player-core`'s cap is now `pluginSheetCss`); Compose draws a math node with the host's `renderTyped`
   (`ctx.surface: "editor"`, MathML alone) instead of its own KaTeX. The ratchet's `katex` count is 0; the line's total
   stands at 153 (anima 79, mermaid 74).
8. **Hostile groups.** Every plugin with an inline rule or an inline kind (math, pills, checks, icons, avatars, sparks,
   image, video) ships `hostile:` cases; the build counts them and the resolver refuses an inline plugin with none; the
   conformance harness holds every one to no script element, no handler, no script address, and the time budget.
9. **The adversarial trio (#3864), and what it changed.** The red team: `findMarked` looked back from each textual
   match, so one 168 KB image alt of marker text took 7.5 s; it is now one forward walk over the tags (91 ms at
   128,000 copies), counted in `test/benchmark/relationship-scaling.test.js`. A failed typeset was marked, and its TeX
   read as the formula's words; the renderers now throw on a failed typeset, so the host shows the source UNMARKED, and
   the Export-to-Marp bake writes such a formula as TeX text. The conformance harness's hostile check now parses the
   render with parse5 and applies the security table (a slash before a handler, a `>` in a quoted value, an
   entity-encoded scheme, `srcdoc`, an HTML `data:` link, a covering or fetching style), with its own failing arm; the
   bake refuses a position the profile does not admit. The checker: `overflow-probe.js` and `split-envelope.js` still
   read KaTeX's `katex-mathml` and `katex-display` classes, which the ratchet does not count (a hyphenated spelling);
   they now read the marker (`[data-lattice-inline] span:has(> math)`; a display `<p>`'s own marker). The build now runs
   `outputProfileErrors` and checks the schema's kinds against the host's (it was the tests only). Nine guards had no
   failing arm; each has one now, measured. `renderTyped` honors `editor.preview: "source"`. The inversion: a `$$` that
   cannot open a block is drawn as inline math across lines, and find and replace wrote into it; `opaqueBlockLines` now
   protects every line an inline span crosses.
10. **Left as it was, and why.** Compose's node types keep their names (`inline_math`, a `raw_block` of kind `math`, now
   the owning plugin's name): a generic typed node is a Compose model change, recorded for the desk. Mermaid's own KaTeX
   (diagram-label math) is S8's (followups.d/3666-p2-mermaid-katex-limits.md). The CLI's `cli-deck-sheet.js` and
   `player-core.mjs` still know KaTeX's sheet; the ratchet does not read `lib/export`.

### 8.10 S7 (PR 2): the live host

§3.5 said anima would become a `hydrate` pass the runtime drives inside the frame. As built, it is a **live host** that
the page around the frame runs, because the code it replaces already ran there. The Studio, Present, the Playground
and the home page's baked slides drive Anima from the parent page. That keeps Zdog and anime.js out of the in-frame
runtime and lets one scene host serve every frame (2026-06-19-css-3d-charts-feasibility.md). Moving it into the frame
would grow every preview's runtime and move pixels. Moving it into the contract moves neither.

1. **The field.** A manifest's `live: { module }` names a subpath of a private workspace library
   (`@laticent/anima/live`). The module exports `createLiveHost(options)` and returns `{ sync, pause, dispose, watch }`.
   The registry build checks that the module is a private library's listed export. It writes
   `docs/src/lib/plugin-live.generated.ts`, in the site, because no file under `lib/` may import a private library
   (§3.5). LPM §3.4 and §12 record the field (0.18-draft).
2. **One reader.** `docs/src/lib/frame-hosts.ts` runs every plugin's live host over one frame and names no plugin.
   DeckPreview, PlaygroundApp and `landing/baked-slides.tsx` call `createFrameHosts`, and none of them names anima.
   The page reads a deck's front matter for the hosts (`getSetting`) and lends them its services: the slide sanitizer
   (HARD RULE #22, the page's choice, never the plugin's), the SVG bake loader and the undrawn-fence selector.
3. **What moved into the library.** The scene host (`playground/anima-scenes.ts` became `lib/anima/scene-host.ts`),
   the motion gate (`playground/anima-host-sel.ts` became `lib/anima/motion.ts`), and chart motion
   (`lib/chart-anima.ts` became `lib/anima/chart.ts`, `lib/chart-anima-hydrate.ts` became `lib/anima/chart-hydrate.ts`).
   They import nothing outside the library folder now, so `checkAnimaBoundary` holds them too. The site's sanitizer,
   bake and fence selector arrive as `services`. Identifiers inside the library drop the library's own name
   (`ChartAnimaStyle` became `ChartMotionStyle`, `createAnimaScenes` became `createSceneHost`).
4. **The live entry is the gate.** `live.ts` imports only `motion.ts` (no dependencies), so the static import every
   preview page makes costs what `anima-host-sel.ts` already cost. The scene host, its backends and the sanitizer load
   lazily, only when a slide has something to move, as before. The Playground passes `eager`, because its old host
   was a static import and its first paint can already move.
5. **Exported bytes.** The scene player (`ANIMA_PLAYER_JS`) is byte-identical. The chart player (`ANIMA_CHART_JS`)
   keeps its length (23,261) but not its bytes. Built without minification and split by module, all 13 of its modules
   hold the same code as on `main` once the renamed identifiers are mapped back. Only their order changed: `schema.ts`
   and `chart.ts` now come before `compile.ts` and `hydrate.ts`, because the moved imports sort differently. `chart.ts`
   imports only `schema.ts` and types, so nothing reads a name before it is defined. The minifier's short names follow
   that order. So a chart-motion deck's exported `.html` changes bytes but not behavior, and the owner signs the renders.
6. **The ratchet** falls from 285 to 231 names. Anima falls from 79 to 25, and DeckPreview, PlaygroundApp and the four
   moved files reach 0. What is left names the library, not a host: the Motion Studio and its scene library (15), the
   motion settings panel's import of the motion register (2), two search-keyword strings (3) and the anima prototype
   page (5). Those need a decision on how a plugin's editor reaches the Studio, which the plan did not cover. It is
   with the owner.

### 8.4 Cites re-checked on `683489f`

`katexUrl` is in 33 files; `ctx.token` has 0 callers; the Insert menu named `mermaid`, `math` and `functionplot` at
`InsertControls.tsx:125-127` (S2 removed them); `MERMAID_VAR_MAP` is at `mermaid-theme-map.js:71`; the ComposeView CSS list is at
`ComposeView.tsx:4125`; `RUNTIME_CLASS_STEMS` is at `code-shape.mjs:545` and `RUNTIME_CLASS_PART` at
`door-attr.mjs:74`. The other §2.1 cites are the draft's, read at `0acb9ab9`; each later slice re-reads the ones it
builds on.

## References

- #3666, the line's issue: the plan, the draft of this note and the owner's answers.
- `engineering/decisions/2026-09-27-plugin-system.md` (the spine and the migration ratchet, §7).
- `engineering/decisions/2026-11-01-plugin-contract-hollywood.md` (the host calls; the plugin owns its dependencies).
- `spec/LPM.md` §3.3 and §12; `lib/plugins/README.md`.
