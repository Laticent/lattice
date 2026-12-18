# lib/plugins — the plugin host

A **plugin** teaches Lattice something new — a syntax, a fence — that works on any slide, as one
folder with a manifest. A **component** (a slide class) may be designed around a plugin; the
component declares that dependency, and a plugin never names a component. The design, the decisions behind it and the order the rest of the integrations move in
are `engineering/decisions/2026-09-27-plugin-system.md`; the contract a plugin from
outside the tree is written against is `spec/LPM-1.0.md`; this file is the working guide, and its last section,
"Reference: the built-in plugin API", is the API the plugins in this folder use. Start a new plugin with
`lattice packages new plugin <name>`, which writes a folder that builds and passes the harness.

**Three classes of plugin**, named for what an author can do with them (the same words in the Studio's
Plugins tab, the website and the manifest):

| Class | Author-facing label | What it means | Plugins |
|---|---|---|---|
| **Embedded** | Always on | Part of how Lattice reads and draws every slide. Loads on every render; no deck list, default list or `--disable-plugin` can turn it off, and it has no row in the Plugins tab. In-tree only (`"embedded": true` in the manifest). | `meta` (how a deck is read: the slide-comment keys), `pills` (`` `{LIVE}` `` and `` `@pill{…}` ``, the one pill every component builds on), `checks` (the six answers: `` `[x]` `` and `` `@check{pass, label=…}` ``, the registry, the drawing and the grammar every component that scores a list reads) |
| **Essential** | Comes with Lattice | Ships in the tree and loads by default; a deck may narrow it. What this file called a "shipped plugin" before 2026-10. | `math` (`$…$`, `$$…$$`, ` ```math `; the `math` slide class requires it), `function-plot` (` ```functionplot `, drawn in the browser; `math` lists it as optional), `anima` (` ```anima `; the `scene` slide class requires it), `mermaid` (` ```mermaid `, drawn by the runtime in a browser and by its bake on the CLI; the `diagram` slide class requires it), `icons` (`` `^{database, c3}` ``; the flowchart, hub-spoke and state-chart slide classes list it as optional), `avatars` (`` `!{Ada Okafor}` ``), `sparks` (`` `~{12 14 17}` ``), `chart-family` (the `kernel` extension point every chart fills; see "Extension points" below), `legend` (`` `@legend{…}` ``, chart callouts and keys; the heatmap lists it as optional, and an author turns it off with the `legend:` register) `code` (every fence no other plugin claims, syntax-highlighted; the `code` and `compare-code` slide classes require it; see "The code renderer" below), `video` (`` `>{"https://youtu.be/…"}` `` or `` `@video{…}` ``, a poster that links to the clip, on any slide; the `video` slide class requires it) and `image` (`` `@image{photo.jpg}` ``, with Markdown's `![title](src)` as its alias; the `image` and `collage` slide classes require it). `image` and `video` share one display layer (`lib/core/media-display.js`, `lib/base/base.media.css`): frames, finishes, tones and sizes |
| **External** | From *author* | A plugin somebody else wrote: a zip from the Studio Library or `lattice packages add`, or an npm package listed explicitly. Always a deliberate choice, and the only class a deck must name. | none ship in the tree |

An embedded plugin may require only embedded plugins (an essential one could be switched off under
it), and may claim the untagged record `` `{…}` `` (`contributes.inline.<kind>.untagged`): only an
embedded plugin, and only one. It may also declare a SHORTCUT kind (`contributes.inline.<kind>.shortcut`): a short
spelling that is not a record and opens with one character no other kind claims, as the check's `[x]` opens with `[`.
`meta`, `pills` and `checks` are today's embedded plugins; the designs are
`engineering/decisions/2026-10-17-pills-plugin.md` and `2026-10-18-checks.md`. The website introduces the ten an
author writes at /plugins/, from `docs/src/content/catalog/plugins/`.

**A plugin's mark** is its manifest's optional `icon`: path data tagged `line`, `accent` or `fill`,
drawn by `plugin-icon.mjs` in the active theme's colors (spec/LPM.md §3.1). It is data rather than
an SVG file, so a mark can carry no color, element or script of its own and travels on every
channel unchanged. The website's Plugins hub draws it from here.

## A plugin is a folder

```
lib/plugins/<name>/
  <name>.manifest.json    required — what it contributes; validated by plugin.schema.json
  <name>.docs.md          required — the author's contract (HARD RULE #6)
  <name>.fixtures.md      required — the conformance cases the harness runs
  <name>.syntax.mjs       the GRAMMAR: markdown-it rules + detect(source). Pure; no library imports
  <name>.render.js        the RENDERERS: what each token and fence becomes. May load a library (math loads KaTeX)
  <name>.hydrate.js       the BROWSER half: hydrate(el, ctx) draws one placeholder. Self-contained.
                          Or, with render.exec.hydrate "pass", createPass(ctx): a document pass the
                          runtime drives (Mermaid's), bundled and never serialized
  <name>.bake.js          the CLI half: bake(source, ctx) draws the figures into the Markdown. Node-side
  <name>.highlight.js     highlight(hljs): a highlight.js grammar for the plugin's code fences
  <name>.dispatch.js      the module that calls an extension point's fillers (the chart family's
                          section dispatch and chart frame). Shipped exactly when the plugin offers a slot
  <name>.styles.css       token-only CSS, bundled into the plugin slot of dist/lattice.css
  <name>.global.css       the plugin's DOCUMENT-LEVEL rules, declared by `contributes.globalStyles`. In-tree
                          plugins only (an imported plugin's is refused, lib/core/code-shape.mjs). Its
                          styles.css may hold no rule that styles html, body or :root in any form. The sheet
                          holds bare html/body/:root rules setting counters or the plugin's own --<name>-*
                          properties only, never !important. build-css bundles every global sheet into one
                          `extensions-global` module FIRST, so any core rule of the same specificity wins.
                          A vendored library's own document-level rule (KaTeX's `body{counter-reset:…}`) is
                          restated here word for word and the vendored copy dropped; one the sheet does not
                          restate fails the build (lib/plugins/global-styles.js)
  vendor/                 the third-party libraries the plugin OWNS a committed copy of (its manifest's
                          `payload.vendored` for the browser library, `vendor` for the rest — KaTeX,
                          the bake's ZenUML and mermaid-cli page: file, version, SHA-256). Every surface
                          reads the copy (payload-path.js) and the build fails one that drifts; refresh
                          it from node_modules with `npm run vendor:plugins`. IN-TREE ONLY, like shared/
  shared/                 the plugin's own shared modules (.js/.cjs/.mjs, and a README.md) that its
                          role modules import — Mermaid's init directive, render worker, reorientation
                          and motion roles. IN-TREE ONLY: the one subfolder the plugin kind admits
                          (lib/packages/kinds.js `plugin.codeDirs`); the importers read top-level
                          files only, so a zip's copy is dropped, never installed
  styles.generated.css    a stylesheet a build tool writes, bundled right after styles.css (the chart
                          finishes' rules, tools/build-chart-finish-css.js)
  kinds/<name>/           the component packages the plugin OWNS, one folder each (manifest, transform,
                          styles, docs, gallery), read and gated as components (lib/packages/kinds.js
                          `plugin.kindsDir`, lib/packages/fs.js `listComponentFolders`). The chart family's
                          28 chart kinds live here; the catalog still lists each on its own line
```

The grammar and the renderers are separate files on purpose: the boundary parser and the docs
site's pre-scan need the grammar without the library behind it.

## What loads a plugin

Every plugin is loaded **explicitly**, and the host decides it once per render, from the deck's
source (`host-grammar.mjs` `admitPlugins`; plugin-system §9 decisions 6 and 9):

- **the embedded set** — admitted first, on every render, whatever else is configured: it ignores the
  default set, the deck's list and `disabled`.
- **the default set** — every essential plugin, so a deck that lists nothing renders as it always
  did. A host may narrow it: `createEngine({ plugins: { defaults: [] } })`.
- **the deck's `plugins:` list** — an import list in the front matter, `plugins: [math, mermaid]`.
  It only adds: listing a default plugin changes nothing, and there is no removal syntax. A name
  no plugin has is a render diagnostic (`plugin/unknown-plugin`) and a `lint:deck` warning
  (`unknown-plugin`). `deck-plugins.mjs` is its one reader and writer; the Studio's Plugins tab
  (deck settings) writes it.
- **a component that requires it** — a slide class whose manifest declares
  `plugins: { requires: [...] }` loads those plugins for any deck that uses the class.

A loaded plugin loads what it `requires`. The host's `disabled` switch then turns a plugin off
whatever loaded it. Using a plugin's syntax loads nothing: `usesPlugin` (its `detect`, its fence
names) decides only when a loaded plugin's payload loads and its bake runs — and warns
(`plugin/used-not-loaded`) when the deck uses a plugin no route loaded.

**The browser half follows the engine's markup.** A fence the plugin draws later (`as: "code"`)
renders as the same code block either way, so for a deck that did not load the plugin the engine
marks its `<pre>`: `data-lattice-off="mermaid"`. The runtime's pass, the drawn-fence probes
(`drawn-probe.mjs`) and the preview's ink-withholding rule all skip a marked `<pre>`, so every
surface that shows the engine's render — the Studio's preview and export, `--fluid`, `--player` —
draws nothing of that plugin. Admission is deck-wide, so the Studio's one-slide renders take the
whole deck's answer (`LatticePlayground.pluginAdmission`). Two readers that do not run the engine follow it too: an Export-to-Marp bundle (Marp renders it)
records the plugins its producer left off in its settings block, `pluginsOff`, and the bundled
runtime marks them before any pass (`mark-off.mjs`); the Studio's lint and slide mapping point their
boundary parser at the deck's `off` set first (`docs/src/lib/plugin-admission.ts`), and so does the
Playground page's lint (`docs/src/playground/editor.js`), which re-lints when the host changes its
defaults. An author's raw HTML is held to the same answer (`author-markup.js`): the host's figure
marker names (`data-lattice-hydrate`, `-config`, `-settle`, `-final`, `-off`) are renamed
`data-author-…` wherever author markup spells them, so a deck cannot forge a pending figure
(`data-lattice-figure` is kept: a bake writes it into the Markdown the engine reads); and the `language-<fence>` class of an unloaded plugin becomes `language-off-<fence>`, so a
raw `<pre><code class="language-mermaid">` stays code like the fence. The CLI admits once per run and hands the answer to the engine, `bakeDeck`
and the boundary parser (`setBoundaryPluginsOff`). A host narrows the set with
`createEngine({ plugins: { defaults } })`, `--default-plugins` on the CLI, or
`LatticePlayground.setPluginDefaults` in a browser.

## The manifest says what, the modules say how

```jsonc
{
  "type": "plugin", "format": 1, "name": "math", "api": 1,
  "title": "Math", "description": "…",
  "requires": [], "optional": [],                     // other plugins, by name
  "contributes": {
    "syntax": {                                       // keyed by the TOKEN TYPE each rule emits
      "math_inline": { "kind": "inline", "anchor": { "after": "escape" }, "triggers": ["$"] },
      "math_block":  { "kind": "block",  "anchor": { "before": "fence" }, "triggers": ["$"], "opaque": true,
                       "scansAhead": "^[ \\t]*\\$\\$|\\$\\$[ \\t]*$" }
    }
  },
  "render": { "parity": "equivalent", "degradesTo": "source" }
}
```

**Every block rule declares `scansAhead`.** `false` when the rule decides from its own lines,
as every CommonMark block rule does. Otherwise a pattern matching each line its decision
depends on, opener and closer alike: `math_block` opens on `$$` only if some later line ends
with `$$`, which can sit slides away. The Studio's incremental slide index re-parses only the
region an edit touched, and rebuilds the whole deck when either version of that region holds
such a line (`docs/src/lib/deck-outline/deck-outline.ts`). The build refuses a block rule without it.

`<name>.syntax.mjs` exports each rule **under the token type it emits**
(`export { mathBlockRule as math_block }`) plus `detect(source)`; `<name>.render.js` exports
`renderers`, one per declared token. The build checks that every declared token has both, and
that `renderers` holds nothing the manifest does not declare. Named rule exports let a bundler
keep only the rules a consumer imports — the boundary parser takes the block rules alone.

**What reaches a plugin from outside, and what it reaches** (`tools/structure.js`, run by
`build:check`): a plugin imports its own folder, the workspace libraries and the plugins it `requires`; the
host hands it everything else through `ctx`. Code outside reaches it through the generated tables and its `services`. A
`queries` export on the syntax module (beside `detect`) offers other pure detectors through the grammar
table. An in-tree plugin may also list files in `hostApi` for the linter, editors, Marp export and
Studio, a bridge that only shrinks (`followups.d/2630-p2-host-tools-read-plugins-as-data.md`).

A renderer is `(token, ctx) → string`. `token` is a frozen view of the markdown-it token (`type`,
`content`, `markup`, `info`, `map`, `block`, `hidden`), never the token array or `env`. `ctx` is
frozen and carries everything the host offers: `ctx.name`, `ctx.options` (this plugin's
`createEngine({ plugins: { options: { <name>: … } } })`), `ctx.family` (the deck's box family),
`ctx.report`, `ctx.service`, `ctx.data()` and the rest (`spec/LPM.md` §5.1). Keep no state in
closures — the engine reuses its parser across renders; `ctx.scratch()` is the per-render memo.

## Fences

A plugin claims fence names in `contributes.fences` and exports a renderer per name from
`<name>.render.js` as `fences`:

```jsonc
"fences": { "functionplot": { "aliases": [{ "name": "fnplot", "deprecated": true }], "body": "json" } }
```

The host owns `md.renderer.rules.fence` ONCE — a table from every fence name and alias to its
plugin's renderer, and everything else to the code renderer (below). It replaced the old
wrapper chain, where each fence plugin wrapped the previous rule and registration order decided who
won. A fence renderer is `(token, ctx) → string`, `token.content` the body; a fence with a
browser half returns `<div class="…" ${ctx.hydrateAttrs(token.content)}></div>`. A name two plugins
claim, or one a code language owns (every highlight.js name and alias), fails the build — with one
exception: when a highlight.js upgrade later adds a language named like a fence the committed
registry already ships, that plugin keeps the fence and the build warns. A deprecated alias still renders and reports `<name>/deprecated-alias`, which the manifest
must declare. A fence counts as use: the host derives a plugin's `detect` probe from its fence names.

## The code renderer

Every fence no plugin claims goes to ONE plugin that declares `contributes.codeRenderer`: today
`code` (`lib/plugins/code/`). Its `<name>.render.js` exports `codeRenderer`,
`{ highlighter, render(token, ctx, base, info) }`:

- `base(highlight)` is markdown-it's own fence rule, run with that `highlight` callback (null for
  plain text). Every fence's markup (`<pre><code class="language-x">`, its attributes, the escaping
  of an unknown language) comes from it, whoever colors the code.
- `highlighter` owns highlight.js. The engine names no plugin and imports no highlight.js: its
  `languages` capability is `codeHighlighter().languages` (`host.js`), and the host registers each
  plugin's `contributes.highlight` grammar on `highlighter.hljs`.

A claimed fence never reaches the code renderer, so it cannot restyle a drawn figure. A fence
declared `as: "code"` (Mermaid) does reach it, because it is code until its plugin draws it. A
second plugin that declares `codeRenderer` fails the build, naming both. With the code plugin off
(`createEngine({ plugins: { defaults: [] } })`, or a host that disables it), a fence renders as
escaped plain code. A zip plugin may not declare it (`PLUGIN_DATA_CONTRIBUTIONS`). Design:
`engineering/decisions/2026-10-15-code-plugin.md`.

## Extension points

A plugin may OFFER a slot that components FILL (`contributes.extensionPoints`, one per plugin in
api 1). The chart family is the one in tree:

```jsonc
"extensionPoints": {
  "kernel": { "bucket": "chart", "role": "transform", "entry": "transformSection", "description": "…" }
}
```

A filler declares the slot's BLOCK (`block`, default the slot name), so a chart's existing
`"kernel": { … }` block IS the fill; the slot adds who may fill it (`bucket`) and what the plugin calls (`role`,
`entry`: `bar/bar.transform.js` exporting `transformSection`). The build writes the slot into
`extension-points.generated.json`, keyed by block, which the component loader (who may declare `kernel`),
`tools/build-chart-registry.js` (the dispatch table) and `tools/check-ownership.js` (each filler's
module and export) read instead of a bucket list of their own.

**Filling a slot is requiring the plugin.** The build adds every filler to `COMPONENT_PLUGINS`, so
a chart class loads the family on a narrowed host and reports `plugin/component-needs-plugin` when
the family is switched off. Switched off, the family passes each chart section through as written
and marks it `data-lattice-off="chart-family"`; the runtime's DOM pass skips a marked section.

The resolver fails a slot whose plugin ships no `<name>.dispatch.js` (and a dispatch with no slot), a block two plugins read, a bucket two slots claim, a block that is not an
object block of the component schema, and a component that declares the block outside the slot's
bucket. In api 1 only in-tree components fill a slot; a slot that plugins fill (an icon pack) is
reserved as a later, additive field.

## A fence rendered as code, and the bake

Mermaid's fence is declared `as: "code"`: the plugin owns the name (no other plugin may claim it,
and it counts as use), but the engine renders it as the highlighted code block it always was —
the host leaves it to the code renderer, so it has no renderer and no aliases. The plugin draws it later, in two places:

- **In a browser, the plugin's PASS draws it** (`render.exec.hydrate: "pass"`):
  `mermaid.hydrate.js` exports `createPass(ctx)` rather than a per-placeholder `hydrate(el, ctx)`,
  because Mermaid's palette is global and every fence must be grouped by the palette its slide
  resolves and rendered on one serial queue. The runtime finds the pass through the registry
  (`passes.generated.js` `PASSES`) and drives it at three points — `boot`, `run` (every content
  pass) and `onMutations` (the observer's microtask) — and names no plugin. The pass is bundled,
  never serialized, so it may require the kernels it shares with the bake. It reads its fence
  names from `ctx.fences`, tags each fence's `<pre>` with the host's markup
  at boot (`data-lattice-hydrate="mermaid"` and the settle state below — `hydrating` while a draw is
  in flight), and asks the host for the library (`ensureLibrary`), which loads the plugin's
  `payload` from beside the runtime exactly as it loads a hydrator's. So no page threads a URL, and
  every capture waits on a diagram through the one barrier. A surface that must tell "this render
  still owes a drawing" before the runtime ran reads `drawn-probe.mjs` (the fence as a DOM
  selector, in rendered markup, in Markdown source, and the library's address beside a runtime
  URL) instead of naming Mermaid.
- **On the CLI, its bake draws it** (`contributes.bake`, `render.exec.bake: "subprocess"`):
  `<name>.bake.js` exports `bake(source, ctx)`, and `host-bake.js` runs every active plugin's bake,
  in dependency order, over the deck's Markdown before the engine renders — only for a deck that
  uses the plugin. `ctx` is frozen: the export's GENERIC services (`BAKE_SERVICES` — the palette
  readers, the Chromium to use, the deck's orientation, …; `bakeDeck` refuses any other) plus
  `name` and a fresh `state` the caller reads back — Mermaid's bake publishes the generic re-bake
  hook there, `state.rebake`, which the image-set export's cross-scheme look reads. On the CLI a bake that throws or returns no text fails the export, naming the
plugin (`strict`); a single diagram Mermaid rejects is degraded inside the bake, as before.

The resolver requires the bake of any plugin a pass draws: the CLI export page carries no
runtime, so nothing else would draw it there.

**Its grammar and its stylesheet are its own** (`contributes.highlight`, `contributes.styles`):
`installPlugins` registers `mermaid.highlight.js` on the code renderer's highlight.js under the code
fence (for every installed plugin, a switched-off one included — its fence is the one that stays
source), and `mermaid.styles.css` is bundled into the plugin slot like any plugin's CSS.

## The browser half: hydrate and the settle state

A plugin whose fence becomes a placeholder declares `contributes.hydrate` and ships
`<name>.hydrate.js` exporting `hydrate(el, ctx)`. ONE function for every browser surface: the
runtime bundles it (`hydrate.generated.js`), and the CLI export page — which runs without the
runtime — gets it serialized by `hydrate-script.js`. So it must be **self-contained**: no require,
no import, no module-level helper — the build refuses a require, an import, and anything in the
module outside `hydrate()` itself, and `test/unit/plugins/hydrate-host.test.js` runs every hydrator
on both surfaces over its own fixtures. A library global must be a function (`ctx.lib`). `ctx` carries what it needs:

| `ctx` member | What it is |
|---|---|
| `ctx.lib` | the library's global, from the manifest's `payload` (`functionPlot`) |
| `ctx.decodeConfig(el)` | the fence body the renderer packed |
| `ctx.settle(el, state)` | report `error` (after showing it); returning settles `rendered` |
| `ctx.token(el, name)` | a token's computed value on that element |

`host-browser.mjs` does the rest: it loads the library (`payload`, fetched beside the runtime by
its file name; inlined into the page by the CLI, so an `--html` or `--fluid` export draws on a
machine that is not the exporter's), times out a hydrate past `budgetMs` (default 4000), and keeps
the state in markup, where any capture can read it:

| `data-lattice-settle` | Meaning |
|---|---|
| `pending` | written by the ENGINE, so a capture that starts before any script ran still waits |
| `hydrating` | a host is drawing it; every other pass — and a second host on the page — skips it |
| `rendered` · `error` | drawn · failed, with the failure shown on the slide |
| `unavailable` | the library never came; the author's source is shown. Recoverable |
| + `data-lattice-final` | closed by a capture (or a budget); nothing touches it again |

A runtime-drawn fence carries the same markup on its `<pre>` (written by the runtime, not the
engine) and no `data-lattice-config`: its content already is the author's highlighted source, so a
release leaves it in place and the plugin's CSS shows it for `unavailable`. The runtime's host
leaves that `<pre>` to the runtime's pass; any other element carrying the plugin's name is an
author's, and is released at once. `drawn-library.mjs` gives a page the library's address beside a
runtime URL (the Studio's diagram checker, its warm-up) and the `<link rel="preload">` a frame
builder writes for a document with a drawn fence.

**The drawn figure carries the host's marker.** A plugin that draws a figure (its pass, its bake)
writes `data-lattice-figure="<name>"` on the container it draws into, beside its own classes
(declared as `render.figureClasses`). Everything outside the plugin — the Studio export's SVG bake,
the standalone-SVG export, the CLI player capture, Anima's diagram host, the Guide's figure
selector, the diagram layout's CSS, the fit and label gates — selects `[data-lattice-figure]`, never
`.mermaid` or `.mermaid-svg`; `checkPluginMigration`'s `drawnFigureClasses` arm holds that at 0.
`--disable-plugin <names>` switches plugins off for one CLI run, for the engine and the bakes alike.

Every capture waits until no placeholder is `pending` or `hydrating` — the CLI's PDF/PNG/PPTX and
`--player` bake (`settleBarrierScript`), and the Studio export (`deck-export.js`,
`PENDING_FIGURES`). The selector requires `[data-lattice-hydrate]`, so an author's own element
carrying the attribute is never waited on, and a placeholder naming a plugin the page has no
browser half for settles `unavailable` at once. A layout
that sizes a figure selects the host's marker, `[data-lattice-hydrate]`, never a plugin's class.

## A live host, around the frame

A plugin whose output comes alive in a preview (Anima's scenes and chart motion) can bring a **live host**: code the
page around a preview frame runs, never the frame or an export. The manifest's `live: { module }` names a subpath a
private workspace library exports (`@laticent/anima/live`), and the module exports `createLiveHost(options)`. The build
lists live hosts in `docs/src/lib/plugin-live.generated.ts`, and `docs/src/lib/frame-hosts.ts` runs them, so no page
names the plugin. The page lends every host the same options: the frame, the deck's front-matter values and its
services, the slide sanitizer among them. The table imports each entry eagerly, so the entry stays a small gate that
loads its heavy half when a slide needs it. Note: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9.

## What the host guarantees, so a plugin does not have to

- **Install order.** The host installs every rule, in dependency order. An anchor names a
  markdown-it rule (`escape`, `fence`, …), never another plugin's.
- **Collisions fail the build by name**: two plugins on one trigger character in one ruler, two
  emitting one token type.
- **Fail-soft at render.** A renderer that throws or returns a non-string becomes the manifest's
  `degradesTo`; the rest of the deck renders.
- **The boundary parser agrees.** Every block rule is installed there too, so a plugin block's
  body can never become a slide break.
- **Disabling cascades.** `createEngine({ plugins: { disabled: ['x'] } })` turns `x` off and every
  plugin that `requires` it; `optional` users keep running. (`math: false` still works.) A deck's
  `plugins:` list cannot turn a disabled plugin back on.

## Components that need a plugin

A component designed around a plugin declares it in its **own** manifest — the plugin never names
the component:

```jsonc
// lib/components/math/math/math.manifest.json
"plugins": { "requires": ["math"] }     // "optional": [...] for one it works without
```

A required plugin is LOADED for every deck that uses the class (see *What loads a plugin*).
The build fails when a component requires a plugin that does not exist, and when its own gallery
(`<name>.gallery.md`) uses a plugin's syntax or fence without declaring it (the build runs every
plugin's rules over every component gallery).
At render, a slide whose required plugin is switched off still renders — the layout, and the
plugin's fallback — and `render()` returns a `plugin/component-needs-plugin` diagnostic.

## Fixtures

````markdown
## inline math typesets

```markdown
The area is $\pi r^2$.
```

- renders `class="katex"`
- omits `<h1`
- detect true
````

`test/unit/plugins/conformance.test.js` runs every case, and on every case also checks that
`detect` finds whatever the parser turned into the plugin's tokens, and that each declared token
is exercised by some case. `npm run test:plugins` runs the harness and the resolver tests.

## The build

`tools/build-plugin-registry.js` (a `npm run build` step) resolves every plugin and writes its
committed files — never edit them:

- `grammar.generated.mjs` — manifests + grammar, in dependency order (ESM; no renderer library)
- `registry.generated.js` — the grammar plus the renderers (what the engine installs)
- `blocks.generated.mjs` — the block rules as a straight-line installer, for the boundary parser
  (it ships in the Studio's startup JavaScript, so it skips the generic host)
- `hydrate.generated.js` — each browser half and the library it waits for (the runtime bundles it)
- `passes.generated.js` — each document pass (`render.exec.hydrate: "pass"`) and its fence names;
  only the runtime requires it
- `styles.generated.js` — the stylesheets, in dependency order, for `tools/build-css.js`
- `bake.generated.js` — each Node-side bake, required lazily (`host-bake.js` runs them)
- `drawn.generated.mjs` — the code fences a browser runtime draws, and each such plugin's
  `payload` (plain data; `drawn-probe.mjs` is the hand-written reader browser surfaces import)
- `studio.generated.mjs` — what the Studio and the site show of each plugin: every fence, its
  plugin, body grammar, aliases, whether a browser draws it, and its in-tree Studio fields
  (`label`, `editor`, `insert`); and every inline kind's Insert entry (plain data; a surface reads
  it instead of naming a plugin; spec/LPM.md §12, 0.14-draft)
- `assets.generated.mjs` — every plugin's document `assets` (0.15-draft), its own module because the
  preview builders import it eagerly; `plugin-assets.mjs` is its reader: a page hands its runtime URL
  and the markup it will show, and gets the stylesheets and font directory beside the runtime
- `checks.generated.mjs` — every plugin that checks its own fences (`contributes.check`, 0.16-draft): its title,
  the fence names it answers to, whether it draws in a frame, and its `check.mjs`, imported lazily; the Studio's
  `pluginChecks` (`docs/src/components/studio/plugin-checks-run.ts`) is its reader
- `lib/core/fence-refs.generated.js` — what each runtime-drawn plugin's `remoteRefs` (0.17-draft) adds to the host's
  floor for its fence text, as regex literals, and the drawn fences' class, info and opener tests: require-free
  CommonJS beside its reader (`lib/core/web-ref-readers.js`, whose floor always runs), because the code door's
  sanitizer page loads nothing else
- `figures.generated.mjs` — every plugin's browser-safe `figure` role (`contributes.figure`, 0.16-draft), imported
  statically; the Studio's Webpage export (`docs/src/components/studio/export/deck-export.js`) bakes each drawn live
  figure into the CLI's shape with it

The resolver also holds the manifest to the files for the phase-B contributions: a declared fence
has a renderer and no renderer is undeclared, `hydrate` ⇔ a self-contained `<name>.hydrate.js`
(or, for a pass, one exporting `createPass`), `check` ⇔ `<name>.check.mjs` and a fence to check, `figure` ⇔ `<name>.figure.mjs` and a `figure-baked` surface, `highlight` ⇔ `<name>.highlight.js` and a code
fence to register it under, `styles` ⇔ `<name>.styles.css`, and `tokens` is exactly the set of
`var(--…)` reads in it.

`npm run build:check` fails when they are stale, and `checkPluginMigration` in
`tools/check-ownership.js` fails when code outside `lib/plugins` hand-names a plugin's token, or a
fence wrapper re-grows in `lib/integrations/markdown-it/plugins.js` (budget 0 since phase B), and
counts the three hand idioms a runtime-drawn plugin's browser half grew before the host could
answer for it: `language-<fence>` rosters (`drawnFenceClasses`), a hand-threaded library URL
(`drawnLibraryUrls`, `mermaidUrl`) and a private settle state in code or CSS
(`drawnSettleStates`, `data-mermaid-state`). All three are 0 since phase D's browser half, and
the budget only falls. Three more count the plugin doing its own work rather than the engine doing
it by hand: a browser plugin named in `lib/runtime` code (`runtimePluginNames` — 139 before the
pass moved, 0 since), a plugin's stylesheet or grammar left in `lib/integrations/<plugin>/`
(`pluginAssetsOutside`, 2 → 0) and a plugin's bake record read by name (`bakeContextByName`,
`contexts.get('mermaid')`, 1 → 0), and a drawn plugin's own figure class used as a selector
outside it (`drawnFigureClasses`, read from each manifest's `render.figureClasses`, 36 → 0).

A tenth arm, `studioNamesPlugin`, holds the Studio and the site to the contract: every plugin name
(read from the manifests: each plugin with a fence or a library, its fences, aliases and vendored
packages) in code under `docs/src/{components,lib,playground}` and `lib/core`, per file and per
name, held exactly to `tools/studio-plugin-names-baseline.json`. A new name fails, and so does a
count the code no longer reaches; `npm run studio-names:bless` lowers it and never raises it. It
reaches empty by the last PR of #3666
(`engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md` §8.1).

## Reference: the built-in plugin API

The contributions below run code with more reach than a sandbox allows: in the host's parser, on the viewer's page, or in
the command line's own process. Only a plugin that ships inside the host MAY declare one. A door MUST refuse each of
them from a plugin on the zip or npm channel.

This is the host's own API: `api` does not version it, and it changes with the host. [`spec/LPM-1.0.md`](../../spec/LPM-1.0.md) is the contract a
plugin from outside the tree is held to; a door refuses every contribution below from a zip or npm plugin.

### The host API: `ctx`

**A plugin is called; it does not call in.** Everything a role module needs arrives in a `ctx`. The in-process, renderer and bake
`ctx` are frozen; a plugin MUST NOT change a browser half's `ctx`. No `ctx` carries a live host object: no parser instance, no token array, no parser environment. Inline kinds, services and lint
rules are factories of the `ctx` (`(ctx) => …`), which the host calls once for each set of plugins that is turned off.

Every in-process point gets these members:

| Member | What it is |
|---|---|
| `name` | the plugin's name |
| `service(plugin, name)` | another plugin's service ("Data the host reads" below), built with that plugin's own `ctx`; `null` when that plugin is off, or is not one this plugin `requires` or lists as `optional` |
| `data()`, `dataPending()` | this plugin's data ("Data the host reads" below), or `null` while it has not arrived; whether it can still arrive on this surface |
| `vocabulary` | the engine's vocabularies, as frozen data: `checks` (statuses, markers, labels) and `slots` (the core record shapes) |
| `marks` | the host's status marks: `read('[x]')`, `html('[x]')`, `element(doc, '[x]')` |
| `provider(url)` | the host's matcher over the media providers this plugin declared ("Data the host reads" below): `{ key, label, id, url, oembedUrl }` or `null` |
| `webOrigin(url)`, `fenceStep`, `media`, `pictures`, `meta` | the host's shared readers: a web address's origin, the fence scan, the media figure, the placed picture and the slide-metadata class line |

A renderer's `ctx` adds the render's members. Each reads the render in progress:

| Member | What it is |
|---|---|
| `options` | this plugin's install options, frozen |
| `family` | the deck's box family: `wide`, `square`, `tall` or `strip` |
| `encodeConfig(text)` | a text packed for an attribute (base64 of UTF-8) |
| `hydrateAttrs(text)` | the placeholder attributes ("The settle protocol" below) |
| `report(id, detail)` | report a finding the manifest declares (LPM-1.0 §6.2); an undeclared ID throws |
| `deck.frontMatter(key)` | the deck's top-level front-matter value, or `null` |
| `deck.plainFences()` | the fence names sandboxed plugins own in this render, or `null` |
| `scratch()` | this plugin's object for this render, for a memo that is not to outlive it |
| `wall(lib)` | the host's walled copy of a library this plugin vendors, or `null` |

### Parser rules and renderers

**`syntax`** declares parser rules, keyed by the token type each emits:
`{ kind: "inline" | "block", anchor: { before | after: <host rule> }, triggers: [<char>…], opaque?, scansAhead? }`.
The plugin's `<name>.syntax.mjs` exports each rule under that token type, and `detect(source)`.

- The host MUST install every rule; a plugin MUST NOT install its own. An anchor names a host rule, never another
  plugin's.
- An inline rule MUST return `false` without consuming input unless the character at the position is one of its
  declared `triggers`, and every trigger MUST be a character the parser's text rule stops at. An inline rule MUST NOT
  be `opaque` and MUST NOT declare `scansAhead`.
- A block rule MUST declare `scansAhead`: `false`, or a regular expression (as a string) for the lines it reads ahead,
  so an incremental parse knows what an edit can reach. A block rule is also installed where the host finds slide
  breaks, so its body is never read as one.
- `detect(source)` MUST be true for every source the rules would tokenize. It MAY be true more often.
- The module is ESM, pure, and imports no library.

**`fences`** declares fenced blocks, keyed by name:
`{ body: "json" | "tex" | "text" | "mermaid", aliases?: [{ name, deprecated? }], as?: "code", placeholder? }`;
`body` is REQUIRED.
`placeholder` says, as data, how a block takes space where the plugin cannot run. A fence `as: "code"` renders as the
host's highlighted code block and is drawn later, by a bake or a browser half; it has no renderer and no aliases. Each
fence MAY also declare what the host's editors show: `label` (what it draws, in a word), `editor: { layout?, note?,
grammar? }` (the layout a source editor suggests, one line under its picker, and with `grammar: true` a highlighting
grammar in `<name>.editor.mjs`) and `insert: { order, hint, icon, starter,
layout? }` (an Insert entry: its place, one line, a drawn icon's name, the body a new fence starts with, and the
layout of a slide made for the figure alone). A layout names a component.

**`<name>.editor.mjs`** is ESM, browser-safe and imports nothing. It exports `editor`, whose `grammars` hold one entry per
fence that declares `editor.grammar`, keyed by the fence's name: `alias` (other names a fence opener MAY use), `keywords:
{ declare, flow }` (declaration openers, matched case-sensitively, and block and control words, which the editor
completes inside the fence), and `parser`, a stream parser `{ startState(), token(stream, state) }` that returns token
names such as `keyword`, `operator`, `string` and `comment`. A host MUST refuse a grammar for a fence that does not
declare one, and a fence that declares one with no grammar.

**`codeRenderer`** (`true`) says the plugin renders every fenced block no plugin claims. At most one plugin MAY declare
it.

**`<name>.render.js`** is CommonJS. It exports `renderers` (one function per `syntax` token type), `fences` (one per
fence that is not `as: "code"`) and, with `codeRenderer`, `codeRenderer: { highlighter, render(token, ctx, base, info) }`.
A renderer is `(token, ctx) → string`. `token` is a frozen view: `type`, `content`, `markup`, `info`, `map`, `block`,
`hidden`. `content` is the token's source or the fence's body. A renderer MUST NOT keep state between renders, and MUST
escape author text it writes into markup.

**`highlight`** (`true`) declares `<name>.highlight.js`, CommonJS, exporting `highlight(hljs)`: a highlight.js language
definition. The host MUST register it under each of the plugin's `as: "code"` fences, for every installed plugin, admitted
or not, because an unadmitted plugin's fence is exactly the one that stays code. A language highlight.js already knows
by that name is left alone.

### The browser half

**`hydrate`** (`{ budgetMs? }`, an integer 100 to 30000, default 4000) declares `<name>.hydrate.js`. `render.exec.hydrate`
says its shape:

- **`browser`**: CommonJS exporting `hydrate(el, ctx)`. It runs on every browser surface from one source, so it MUST
  be self-contained: no `require`, no `import`, and nothing in the module outside the function but its export.
  Returning normally, or resolving a returned promise, settles the element `rendered` ("The settle protocol" below). On a failure it SHOULD
  show the reason on the slide and settle `error`. It MUST emit markup the slide sanitizer allows. A `<canvas>` loses
  its pixels when a page is cloned; a plugin that needs one also needs a bake ("The bake" below).
- **`pass`**: exporting `createPass(ctx)`, for a browser half that cannot draw one figure alone. A pass MUST also
  `bake`. The host MUST drive what it returns: `boot()` once, before any `run`; `run({ force })` on every content pass,
  returning `false` to be asked again next frame; `onMutations(records)`, cheap work only; and `describe()`, fields for
  the host's start-up log, which a second pass SHOULD prefix. A throw in one pass is caught, and the others go on.

The `hydrate` `ctx`:

| Member | What it is |
|---|---|
| `name` | the plugin's name |
| `lib` | the global the `payload` defines; it MUST be a function |
| `decodeConfig(el)` | the body the renderer packed |
| `settle(el, state)` | report a state ("The settle protocol" below); a plugin reports `error` |
| `token(el, name)` | a design token's computed value on that element |
| `voice` | the type sizes of the placeholder's slide: `type.<role>.px` for `label`, `title`, `key` and `value`, and `slidePx`; `null` where the host has none |
| `draw(job)`, `drawInto(target, job)` | only where the page offers a sandboxed draw frame ("Around the frame" below): send a figure out to be drawn, and get back markup the host has sanitized; `drawInto` is the one place that markup is written |

A pass's `ctx` carries `name`, `fences`, `diagramLook(input)`, `voice(section)` (with `read`, `raw`, `face`, `type`,
`state` and `close()`, which the pass MUST call), `isPlayerBake()`, `scopeKey`, `win`, `ownScript`, `host()` (with
`ensureLibrary`), `schedule()`, `runAll({ force })` and `debug()` (whether a console line that reports no problem may
speak: off unless someone asked, `lib/runtime/runtime-debug.js`; a line about a real problem never asks it).

**`render.surfaces`** says what each of the host's surfaces emits, keyed `engine`, `preview`, `pdf`, `player` and
`marp`: `placeholder`, `figure`, `figure-baked`, `source` or `none`.

**`render.figureClasses`** names the plugin's own classes for the container it draws a figure into. The plugin MUST also
write `data-lattice-figure="<name>"` on that container; everything outside the plugin selects `[data-lattice-figure]`,
never the plugin's classes.

### The bake

**`bake`** (`true`) declares `<name>.bake.js`, CommonJS, exporting `bake(source, ctx) → string`: the deck's Markdown in,
the same Markdown with this plugin's figures drawn into static markup out. `render.exec.bake` is `"subprocess"` when the
bake waits on another process. The command line runs every admitted plugin's bake, in plugin order, before the engine
renders, and only for a deck that uses the plugin.

The bake's `ctx` is frozen and carries: `name`; a fresh `state` object; `fences()`, the deck's fences; `pkgRoot`, `quiet`, `print`,
`paletteUsesTexture`, `orientation`, `paneOrientations`; `browser: { path, args }`; `fileConfine` (`.roots` and
`.allows(fileUrl)`, which a bake with its own page applies to every `file:` request); `readToken(scope, name)`,
`scopeKey(scope)` and `paletteReader(palette, hand)`; `fonts.faces`; `slideAt(offset)` (the slide's `index`, `class`,
`band`, `family`, `venue`, `scale`, and the diagram `look` and `hand` its finish asks for); the design voice
`voice(scope)` and `voiceOver(palette, hand, at)`, each with `read(name)`, `type`, `face` and `color`; and
`runPage(job, { timeout })`, which runs the plugin's `<name>.page.js` in a locked page the host launches, confines and
serves, and returns `{ status, stderr, error, out }`. A plugin never launches or confines a browser itself.

A bake MAY publish, on `state`, a `motionTagger` (a function that writes the motion roles on one drawn `<svg>`) and a
`rebake` hook (how one figure is drawn again for another color scheme). A bake that throws or returns no string fails
the export, naming the plugin ("Failure, for the built-in halves", below).

### The settle protocol

A placeholder carries its state in markup, so any capture can read it:

```html
<div class="gantt" data-lattice-hydrate="gantt" data-lattice-config="…" data-lattice-settle="pending"></div>
```

| `data-lattice-settle` | Written by | Meaning |
|---|---|---|
| `pending` | the engine | not settled; every capture waits |
| `hydrating` | the host | being drawn; captures wait, and every other pass skips it |
| `rendered` | the host | the browser half returned |
| `error` | the plugin, or the host when the browser half throws | a failure, shown on the slide |
| `unavailable` | the host | the library never arrived; the author's source is shown |

`data-lattice-final` closes an element. A capture that stopped waiting sets it, and so does the host when a returned
promise is still pending at `budgetMs`; the element is then `unavailable`, the source is shown, and a late draw is
discarded. Every capture (PDF, image, slide file, player, a Studio export) waits, with a bound, until no element matches
`[data-lattice-hydrate]:is([data-lattice-settle="pending"], [data-lattice-settle="hydrating"]):not([data-lattice-final])`.
A placeholder naming a plugin the page has no browser half for is settled `unavailable` at once.

A figure drawn from its own code block (a fence `as: "code"`, drawn by a pass) carries the same attributes on its
`<pre>`, written by the pass when it reaches the fence, with no `data-lattice-config`. A release leaves the author's
highlighted source in place.

### Checks and baked figures

**`check`** (`true`) declares `<name>.check.mjs`, exporting `check(body, ctx) → Promise<Diagnostic[] | null>`: the
plugin's verdict on one of its fences, from the library that draws it. `ctx.draw(job)` sends the job to the sandboxed
draw frame, or is `null`. `[]` means checked and clean; `null` means no answer, and MUST NOT be read as clean. Each
diagnostic is `{ id, message }`, `id` in the plugin's namespace. The message is untrusted text. A host MAY give the
answers to a writing assistant as grounding; it MUST NOT treat them as lint findings.

**`figure`** (`true`) declares `<name>.figure.mjs`, for a plugin whose files hold a baked figure while a browser draws
it live. It exports `figure`: `openTag({ source, idx })`, the opening tag of the wrapper a bake writes for one figure,
and `finishRoot(svg)`, which finishes the drawn root as the bake does. A host that saves a live page as a file uses it
to write the bake's shape.

**`narrate`** (`true`) declares `<name>.narrate.js`, CommonJS, exporting `createNarrator(say)`, which returns
`{ narrate(body) }`: how the host's narrator reads one of the plugin's fences aloud on a `diagram` slide. `say` is the
host's speech helpers, handed once: `terminate`, `heading`, `joinWithAnd`, `numberToWords`, `sayValue`, `niceCeil` and
`stripMdLinks`. `narrate(body)` returns the spoken reading of one fence, or `null`; on `null` the host falls back to the
slide's heading and caption, so a fence the plugin cannot read never speaks its source. The plugin MUST declare at
least one fence.

### Document-level styles

**`globalStyles`** (`true`) declares `<name>.global.css`: the plugin's rules on `html`, `body` and `:root` only, which no
`styles.css` can hold. A document-level rule in a library the plugin vendors is restated here word for word.

### Libraries the plugin owns

**`payload`** declares the one library the browser half waits for:
`{ "<key>": { from: "npm:<package>/<path>.js", vendored?, global, when: "used" } }`. It requires `hydrate`. It loads
only for a deck that uses the plugin. With `vendored: { file: "vendor/<name>.js", version, sha256 }` the plugin owns a
committed copy, and every surface reads that copy. `exportName` is the file name an exported kit ships the library
by; only a library with one joins the host's list of scripts a sample slide can load.

**`vendor`** declares every other third-party copy: `{ "<key>": { from, file, version, sha256 } }`. A copy is one file,
a whole directory (`from` and `file` end in `/`), or one directory's files of one extension (`from` ends in
`/*.<ext>`, `file` in `/`). A directory's `sha256` hashes one `<path> <sha256>` line per file, sorted. Each source
package's licence is a copy too, so its notice travels with every copy. A host MUST refuse a copy that does not match
its `sha256`, and a file in `vendor/` that no copy names.

**`assets`** names the `vendor` files a document needs beside the plugin's markup:
`{ styles?: [<key>…], fonts?: <key>, when: "used", marks: [<class>…] }`. A document that holds one of `marks` links
the stylesheets; a self-contained export inlines the fonts.

### Data the host reads

| Contribution | What it declares |
|---|---|
| `inline` | inline kinds the host draws in-process: `{ sigil }` (a one-character alias: `^{…}` is `@icon{…}`) or `{ named: true }`. An embedded plugin MAY instead declare `untagged: true` (the bare `` `{…}` ``; at most one kind) or `shortcut: "<char>"` (one punctuation character that opens a short fixed spelling, such as `[` for `[x]`). A kind MAY add `address: true`, `label` and `insert: { order, hint, icon }`. `<name>.inline.js` exports `inline`, a factory `(ctx) => ({ <kind>: { resolve, html, element, diagnose } })` |
| `services` | functions other code asks the host for: `<name>.services.js` exports `services`, a factory `(ctx) => ({ <name>: fn })` with exactly the declared keys. Callers reach them as `ctx.service(plugin, name)`, never by importing the plugin |
| `lint` | the lint rule IDs the plugin reports: `<name>.lint.js` exports `lint`, a factory `(ctx) => (deck) => findings`, pure and synchronous. The host MUST refuse a finding with an undeclared rule |
| `providers` | media providers as data: hosts, how an id is read from a URL, link templates. The host owns the one matcher (`ctx.provider`) |
| `registers` | front-matter registers as data, keyed by register key and class prefix |
| `data` | `true`: data the plugin reads only through `ctx.data()`, loaded lazily |
| `meta` | the slide-metadata vocabulary as data: `{ fields, markers?, comments? }`. Only one plugin MAY declare it, and it MUST be embedded |
| `source` | `true`: a source hook, `<name>.source.mjs` exporting `compileSource(source, ctx) → { source, diagnostics }`, a pure transform of the deck that keeps every line where it was, run before admission. The plugin MUST be embedded |

### Around the frame

**`draw`** (`{ frame, host?: true, shim?: true }`) says the plugin's figures MAY be drawn in a sandboxed draw frame
where the page offers one. It requires `payload` and a browser half, and declares `<name>.draw-frame.js` (the drawing,
self-contained), `<name>.draw-host.mjs` and `<name>.draw-shim.mjs`.

**`live`** (`{ module: "@laticent/<library>/<entry>" }`) names the plugin's live host: code a page runs around a preview
frame, never inside it and never in an export, to bring the plugin's output to life. The module exports
`createLiveHost(options)`, which returns `{ sync, pause, dispose, watch }`. A page MUST give every live host the same options: the
frame, the deck's front-matter values, and the page's services, its sanitizer among them.

**`remoteRefs`** (`{ noun, decode?, forbidden: [{ what, pattern, flags, before?, refuses }…] }`), for a plugin whose
browser half draws a fence from its text, adds to the host's floor of what that text MUST NOT hold (an address a
library would load). The floor always runs. A manifest only narrows: it adds rows or widens one, and never removes or
relaxes a floor row. Every pattern MUST compile, read back the same, carry no flag but `i`, repeat no group and use no
back-reference.

**`hostApi`** lists the plugin's files host tools still import directly. It only shrinks, and SHOULD be empty.

### Extension points

**`extensionPoints`** declares a slot a plugin offers and components fill: `{ "<slot>": { block?, bucket, role, entry,
description } }`, at most one per plugin in `api: 1`. A component in `bucket` that declares the slot's block (`block`,
default the slot's name, an object block of the component schema) fills the slot: it ships `<component>.<role>.js`
exporting `entry`, and by filling it, requires the plugin (LPM-1.0 §5). The plugin's `<name>.dispatch.js` calls the fillers; the
entry's signature is the offering plugin's to document. With the plugin off, every filler's section is passed through as
written and marked `data-lattice-off="<plugin>"` (LPM-1.0 §5.1). In `api: 1` only built-in components fill a slot.

### Failure, for the built-in halves

| What fails | What happens |
|---|---|
| a browser half throws | the element settles `error` |
| a browser half runs past its budget | the element is closed `unavailable` (the settle protocol above) |
| a bake that throws or returns no string | the export fails, naming the plugin. An export that succeeds with source in place of its figures is the worst failure an export can have |
| a parser rule throws | not caught: a throw mid-scan leaves the parser's position undefined, so the plugin's fixtures (below) feed each rule its malformed cases |

### A built-in plugin's own cases

`<name>.fixtures.md` (required for a plugin in this folder) holds cases: a `##` heading, a ` ```markdown ` input (a
four-backtick outer fence when the input holds a fence) and bullets: `- renders \`text\``, `- omits \`text\``,
`- detect true|false`. The harness runs every case through the engine and checks, on every case, that `detect` finds
whatever the rules or fences took; across the file, that every declared token, fence and alias is exercised; and that a
plugin turned off installs nothing and leaves its fences as code.
