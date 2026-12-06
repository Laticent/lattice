# LPM — the Lattice Plugin Model

<!-- spec-parts
schema: lib/plugins/plugin.schema.json
reference: lib/plugins/
tests: test/unit/plugins/conformance.test.js
-->

**Version:** 0.19-draft · **Status:** Draft · **Date:** 2026-12-06 · **Host API:** `api: 1`

A **plugin** teaches Lattice something that works on any slide — a syntax (`$…$`), a fenced block
(` ```functionplot `), the browser code that draws it and the CSS that paints it — as one folder
with a manifest. This document is the contract between a plugin and the host that runs it. The
design, and the reasons behind each rule, are
[`engineering/decisions/2026-09-27-plugin-system.md`](../engineering/decisions/2026-09-27-plugin-system.md);
the working guide is [`lib/plugins/README.md`](../lib/plugins/README.md).

**It stays a draft (0.x) until the npm door** (the note's phase G). Freezing it after two easy
plugins would have frozen a contract two easy cases shaped, so it waited for Mermaid and the chart
family to run on it (phases D and F, both done); 1.0 comes with the door that lets a plugin ship
outside the tree. Until then a field may change in a minor version, and every change is recorded in §12.

The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

---

## 1. Scope

LPM covers **in-tree** plugins: folders under `lib/plugins/`, resolved at build time. A plugin
from a zip (the Studio Library, `lattice packages add`) and a plugin from npm are later channels
(§10); their manifest is this one, and what they may carry is narrower.

A plugin is **not** a slide layout. A layout is a **component** (`lib/components/`), and a
component that is designed around a plugin declares it in its own manifest:

```jsonc
"plugins": { "requires": ["math"], "optional": ["function-plot"] }
```

A plugin MUST NOT name a component.

## 2. The package

```
lib/plugins/<name>/
  <name>.manifest.json    REQUIRED  the declaration (§3)
  <name>.docs.md          REQUIRED  what an author reads
  <name>.fixtures.md      REQUIRED  conformance cases (§9)
  <name>.syntax.mjs       optional  the grammar: markdown-it rules and detect(source) (§4.1)
  <name>.render.js        optional  the renderers: what a token or fence becomes (§4.2)
  <name>.hydrate.js       optional  the browser half: hydrate(el, ctx), or createPass(ctx) (§4.3)
  <name>.bake.js          optional  the CLI half: bake(source, ctx), Node-side (§4.5)
  <name>.highlight.js     optional  a highlight.js grammar for its code fences (§4.6)
  <name>.source.mjs       optional  IN-TREE, EMBEDDED ONLY: the source hook, compileSource(source, ctx), a
                                    pure transform of the deck the engine runs at entry, before admission (§3.3)
  <name>.dispatch.js      optional  IN-TREE ONLY: the module that calls an extension point's
                                    fillers, present exactly when the plugin offers one (§3.3).
                                    The build wires it into lib/plugins/dispatch.generated.js, the
                                    by-name table the host's frame reads (§4.7)
  <name>.inline.js        optional  inline-code kinds: a factory `(ctx) => ({ <kind>: {…} })` (§3.3)
  <name>.services.js      optional  IN-TREE ONLY: functions other code asks the host for, a factory
                                    `(ctx) => ({ <name>: fn })` (§3.3)
  <name>.lint.js          optional  IN-TREE ONLY: lint rules, a factory `(ctx) => (deck) => findings`
                                    the host's linter runs (§3.3; HARD RULE #7)
  <name>.page.js          optional  IN-TREE ONLY: what the bake does inside the page the HOST opens
                                    for it (ctx.runPage, §4.5)
  <name>.draw-frame.js    optional  IN-TREE ONLY, the three together with the manifest's `draw`:
  <name>.draw-host.mjs              the function that draws inside the sandboxed draw frame, the
  <name>.draw-shim.mjs              host-page half, and the stand-in for a pass's library global
  <name>.styles.css       optional  token-only CSS (§4.4)
  <name>.styles.generated.css  optional  IN-TREE ONLY: CSS a build tool writes, bundled right after
                                    styles.css (§4.4)
  <name>.data.generated.js  optional  IN-TREE ONLY: data read only through ctx.data() (§3.3)
  <name>.vocab.generated.js optional  IN-TREE ONLY: a small generated table its light modules read
  shared/                 optional  IN-TREE ONLY: the plugin's own shared modules (.js/.cjs/.mjs
                                    and a README.md), imported by its role modules
  vendor/                 optional  IN-TREE ONLY: the third-party libraries the plugin owns a
                                    copy of (its `payload.vendored` and `vendor`, §3.4)
  kinds/<kind>/           optional  IN-TREE ONLY: component packages the plugin owns, one whole
                                    component per folder, read and gated as a component (the
                                    chart-family plugin's 28 chart kinds)
```

- `<name>` MUST match `^[a-z][a-z0-9-]*$`, MUST equal the folder name and the manifest's `name`,
  and prefixes every file. A file with any other role is an error, and so is any subfolder but
  `shared/`, `vendor/` and `kinds/` (a folder whose name starts with `_` or `.` is not read). The
  role list is `lib/packages/kinds.js`.
- `shared/` holds code a plugin shares between its halves (Mermaid's init directive, render
  worker, reorientation, motion roles). It is in-tree only. A zip plugin carries none: the importer
  reads a package's top-level files, so a zip's `shared/` is dropped; when the code-package door
  admits a zip plugin's fence renderer, its export bundles what the renderer imports. An npm
  plugin's layout is settled with phase G.
- A plugin carries only the roles it contributes, and every role it carries MUST be declared
  (§3.3). The build checks both directions.
- **What a plugin may import.** Its own folder, the workspace libraries (`@laticent/*`) and the
  plugins its manifest `requires`; everything else comes through `ctx` (§5). `tools/structure.js`
  holds this in `build:check`. The exceptions are listed import by import in
  `tools/structure.sanctioned.json` and can only shrink: the chart-family kinds' remaining imports of
  `lib/core`, and the few host files (the CLI, the runtime, the Playground, the linter) that still import
  the chart-family folder directly. Host tools may also import the files a plugin lists in `hostApi`
  (§3.1). One computed `require` the gate cannot see reaches the chart registry
  (`followups.d/2630-p3-computed-require-into-chart-registry.md`).

## 3. The manifest

Validated by [`lib/plugins/plugin.schema.json`](../lib/plugins/plugin.schema.json), which is closed
at every level: an unknown field is an error.

### 3.1 Identity

| Field | Required | Value |
|---|---|---|
| `type` | yes | `"plugin"` |
| `format` | yes | `1` — the manifest format |
| `name` | yes | the plugin's identity (§2) |
| `api` | yes | `1` — the host API this plugin is written for (§5). An unknown value is a build error |
| `title`, `description` | yes | one line each, for people |
| `icon` | no | the plugin's mark, as data: `{ "viewBox": "0 0 W H", "paths": [{ "ink", "d", "width"? }] }`, no other keys. `W` and `H` are 1–9999; 1–24 paths. `ink` is `line` (stroked in the heading ink), `accent` (stroked in the accent) or `fill` (filled with the accent); `d` is SVG path data and nothing else, 2–2000 characters of commands and plain numbers (no exponent); `width` a stroke width, 0.5–16, default 6. The host draws it and colors each ink from the active theme, so a mark can carry no color, element, script or style of its own, and holds its contrast on every palette. A plugin with none is shown by its name |
| `draw` | no | IN-TREE ONLY. `{ frame, host?: true, shim?: true }`: the plugin's figures may be drawn in a sandboxed draw frame by a page whose host offers one (the Studio's and the Playground's previews). Needs `payload` and a browser half; the three files are `draw-frame.js`, `draw-host.mjs`, `draw-shim.mjs` (§2) |
| `hostApi` | no | IN-TREE ONLY, a bridge that only shrinks: the plugin's own files that host tools (the linter, the inline editors, the Marp export, the Studio) may still import. `tools/structure.js` fails on any other import into the folder, on an entry nothing imports, and when the lists together pass `HOST_API_CEILING`. Emptied by `followups.d/2630-p2-host-tools-read-plugins-as-data.md` |

### 3.1a Classes — embedded, essential, external

A plugin belongs to one of three classes, named for what an author can do with it:

| Class | Author-facing label | Rule |
|---|---|---|
| embedded | Always on | `"embedded": true`. Part of how the host reads and draws every slide: admitted first on every render, ignoring the default set, the deck's `plugins:` list and any disable switch (a host refuses a request to disable one). In-tree only — a zip, an npm package or a listed external plugin that sets it is refused. It may `requires` only embedded plugins. It may claim the untagged record kind (`contributes.inline.<kind>.untagged: true`, the bare `` `{…}` ``); only an embedded plugin may, and only one. |
| essential | Comes with Lattice | In the tree and in the default set; a host or a deck may narrow it. |
| external | From *author* | Everything else; always admitted by an explicit act. |

### 3.2 Dependencies

| Field | Value |
|---|---|
| `requires` | plugin names this one cannot load without. A missing one or a cycle fails the build by name |
| `optional` | plugin names this one uses when present and MUST work without |

v1 checks names, presence and cycles, not versions. Disabling a plugin disables every plugin that
`requires` it. The host orders plugins topologically (ties broken by name); the order decides rule
installation, CSS order and hydrate order, and nothing else.

### 3.2.1 Loading — what admits a plugin

Every plugin is loaded EXPLICITLY, by one of four routes, and nothing else admits one:

| Route | Source |
|---|---|
| embedded | an embedded plugin (§3.1a): admitted first, on every render, and cannot be narrowed away |
| default | the host's default set — every essential plugin (one that comes with Lattice), unless the host narrows it |
| listed | the deck's front-matter `plugins:` import list (`plugins: [math, mermaid]`) |
| component | a slide class the deck uses, whose component manifest declares `plugins.requires` — or FILLS one of the plugin's extension points (§3.3): filling a slot is requiring the plugin |

A loaded plugin loads what it `requires`, transitively; `optional` loads nothing. The list only
adds: listing a default plugin changes nothing, there is no removal syntax, and a name no plugin
has is reported (`plugin/unknown-plugin`) and ignored. The host's own switch (`disabled`) turns a
plugin off whatever admitted it, with every plugin that requires it, and a deck cannot override it.
Using a plugin's syntax admits nothing: the usage probe (`detect`, the fence names) decides only
when an admitted plugin's `payload` loads and its `bake` runs, and it reports a plugin the deck uses
that no route loaded (`plugin/used-not-loaded`).

**Admission reaches the browser through the engine's markup.** A fence `as: "code"` renders the same
code block whether or not its plugin is admitted, so the engine marks the `<pre>` of a fence whose
plugin is NOT admitted: `<pre data-lattice-off="<plugin>">`. Only then, so a render in which every
plugin is admitted carries no marker. A pass MUST NOT tag, draw, wait on or hide a fence whose
`<pre>` carries `data-lattice-off` (§6), and a host's drawn-fence probes count none. Inline code is
marked the same way: a span the engine leaves literal only because a plugin is not admitted (its
`inline` row would draw it, or a host row needs its `services` to, as an icon-only pill does) is
`<code data-lattice-off="<plugin>">`, and a pass MUST NOT draw it. The marker travels with the slide's markup, so every surface that shows the ENGINE's render (preview, export,
`--fluid`, `--player`) honors the deck's admission with no knob of its own. Admission is
DECK-WIDE: a host that renders one slide alone admits on the whole deck and passes the answer to
that render (the engine's `render(…, { pluginDefaults })`), or a plain fence beside a slide class
that loads its plugin would differ between the preview and the export. The Export-to-Marp bundle
does not run the engine, so the PRODUCER records the plugins its admission left off in the bundle's
export-settings block (`pluginsOff`), and the bundled runtime writes the marker from that list
before any pass runs — on the `<pre>` of a drawn fence and on an extension-point filler's
`<section>` — and, because Marp typesets math itself, the bundle's Marp config turns Marp's math
off when the math plugin is off — so Marp's render honors the deck's admission as the engine's does. The CLI admits once per run and hands the
result to the engine, the `bake` and its boundary parser (whose block rules follow `off`, so a
plugin's block body is opaque only where the engine admits it). The `highlight` grammars stay
registered for every installed plugin, on purpose: an unadmitted plugin's fence is exactly the one
that stays code, and it should read as code. A Studio's own source-side readers (its lint, its
slide mapping) point their boundary parser at the deck's `off` set before they parse (every bundle
holds its own copy, and each is switched), so they split where the engine splits.

**An author's raw HTML cannot speak the host's channel.** The engine reads every raw-HTML token an
author wrote, before any engine rule adds markup of its own, and (a) renames every host figure
marker NAME it spells — `data-lattice-hydrate`, `-config`, `-settle`, `-final`, `-off` become
`data-author-lattice-…`, wherever they appear — so a deck cannot forge a pending figure or mark a
fence off (other `data-lattice-*` attributes are author vocabulary and are kept; so is
`data-lattice-figure`, because a `bake` writes it into the Markdown the engine reads, and a forged
one only makes the author's own markup count as drawn); and (b) when a
plugin that draws a fence from its code block is not admitted, renames its `language-<fence>` to
`language-off-<fence>`, so no pass or probe reads an author's raw `<pre><code>` as that fence. By
name rather than by tag, because an attribute selector matches a name exactly: no tokenizer
disagreement can smuggle one through. On the default set (b) never fires, and (a) changes no
tracked deck. **An Export-to-Marp bundle** is rendered by Marp, not the engine, so its producer
(`withRuntimeScripts`, lib/export/marp-bundle.js) applies the same (a) and (b) to the deck's SOURCE
(`refuseAuthorMarkupInSource`): it parses the deck as Marp does (markdown-it, `html: true`) and
renames on the lines of every raw-HTML token, leaving code fences their bytes; and it refuses the
front matter and every HTML comment whole, after undoing YAML's double-quoted escapes, because
Marpit decodes those as YAML and renders `header:` and `footer:`. The bundled runtime marks a
left-off plugin's fences by the substring its pass reads them by (`code[class*="language-<fence>"]`,
lib/plugins/mark-off.mjs), so a `language-<fence>-source` block is marked too.

### 3.3 Contributions — `contributes`

| Key | Declares | Needs |
|---|---|---|
| `syntax` | markdown-it rules, keyed by the TOKEN TYPE each emits: `{ kind: "inline" \| "block", anchor: { before \| after: <host rule> }, triggers: [<char>…], opaque?, scansAhead?, atomic?, editor?, marker? }` (the last three are the inline contract, §3.5). A block rule MUST declare `scansAhead`: `false`, or a pattern (a regex string) for the lines it reads ahead for, so an incremental re-parse knows what an edit can reach; an inline rule MUST NOT | a rule export per key in `syntax.mjs`, `detect`, and a renderer per key in `render.js` `renderers` |
| `fences` | fenced blocks, keyed by NAME: `{ body: "json" \| "tex" \| "text" \| "mermaid", aliases?: [{ name, deprecated? }], as?: "code", placeholder? }`; `placeholder` says, as data, how a block takes space where the plugin may not run (`placement`: `stage`, `figure`, …). IN-TREE ONLY, what the Studio shows (§12, 0.14-draft): `label` (what it draws, in a word: `Diagram`), `editor: { layout?, note? }` (the layout a source editor's hint names, and one line under the picker row) and `insert: { order, hint, icon, starter, layout? }` (an Insert-menu entry: its place, one line, a drawn icon's name, the body a new fence starts with, and the layout of a slide made for the figure alone, `content` by default); a layout names a component; a fence's `editor` may set `grammar: true` (IN-TREE ONLY, §12, 0.19-draft): its plugin's `editor.mjs` brings how a source editor highlights the fence and completes its keywords (§4.11) | a renderer per name in `render.js` `fences` — except a fence `as: "code"`, which the engine renders as the highlighted code block every other fence becomes, and which has no renderer and no aliases (the plugin draws it later: by `bake`, or by its hydrate pass in a browser) |
| `inline` | inline-code KINDS, keyed by NAME (the zip half is PROVISIONAL, outside the 1.0 freeze; §12): an author calls one as `` `@name{…}` `` (2026-10-14-plugin-inline-door.md). In-tree: `{ sigil }`, a one-character alias (`^{…}` is `@icon{…}`), or `{ named: true }` for a kind with no alias, reached only as `@kind{…}` and handed the bare record; an EMBEDDED plugin may instead declare `untagged: true` (the bare `` `{…}` ``, at most one kind in the registry) or `shortcut: "<char>"` (a short fixed spelling such as `[x]`, not a record); either may add `address: true` (the record becomes an address a viewer's browser loads, so the kind resolves on the markdown-it path only, never on the runtime's DOM mirror, 2026-10-16-media-plugins.md §4.5) and its `inline.js` row `block: true` with a `blockHtml` (a figure: a lone span leaves its paragraph; in running text it stays code). In-tree, a kind may add `label` and `insert: { order, hint, icon }`, an Insert-menu entry (§12, 0.14-draft). Zip: `{ slot?, placeholder?: { size }, title? }`, never a `sigil` — `slot` is a Segno slot spec the host reads each span's record with, bounded, compiled at import, and pinned in the approval. A kind Lattice draws itself, or one two listed plugins claim, is not drawn; the rest of the plugin is | in-tree: `inline.js` exporting `inline`, a factory `(ctx) => ({ <kind>: { resolve, html, element, diagnose } })` the host builds once per set of plugins switched off. Zip: the one `render.js`, handed `{ type: "inline", kind, text, record, fields, id }` in the sandbox; its output MUST be phrasing content (no block, no `<a>`, no `<code>`), and the host strips bidi controls and any style that moves it out of its line |
| `bake` | `true` — the plugin draws its figures into the deck's Markdown on the CLI, before the engine renders | `bake.js` exporting `bake`, and `render.exec.bake` |
| `hydrate` | a browser half: `{ budgetMs? }` — an integer 100–30000, default 4000 (ignored by a pass) | `hydrate.js` exporting `hydrate` — or, with `render.exec.hydrate: "pass"`, exporting `createPass` |
| `highlight` | `true` — a highlight.js grammar for the plugin's code fences | `highlight.js` exporting `highlight`, and at least one fence `as: "code"` |
| `check` | IN-TREE ONLY (§12, 0.16-draft). `true` — the plugin's own verdict on one of its fences before it draws, from the library that draws it (a diagram's parse). The Studio runs it over each of the plugin's fences in a deck and hands the answer to the model under the plugin's `title` (§4.8). Not a lint rule: it is asynchronous and needs the library (HARD RULE #7) | `check.mjs` exporting `check`, and at least one fence |
| `figure` | IN-TREE ONLY (§12, 0.16-draft). `true` — how the Studio's Webpage export turns the plugin's LIVE figure into the shape its CLI bake writes (§4.9) | `figure.mjs` exporting `figure` (`openTag`, `finishRoot`), and `render.surfaces.pdf` or `.player` set to `figure-baked` |
| `narrate` | IN-TREE ONLY (§12, 0.19-draft). `true` — how the host's narrator reads one of the plugin's fences aloud on a `diagram` slide: read-aloud, the narrated player and the spoken track (§4.10) | `narrate.js` exporting `createNarrator`, and at least one fence |
| `styles` | `true` | `styles.css` |
| `extensionPoints` | slots the plugin OFFERS and components FILL, keyed by the plugin's own slot name: `{ block?, bucket, role, entry, description }`. At most one slot per plugin in api 1. A component fills a slot by declaring its BLOCK (`block`, default the slot name: the chart family's `kernel`), which MUST be an object block the component manifest schema defines, and which only one plugin reads. Every component in `bucket` that declares the block fills the slot: it ships `<name>.<role>.js` exporting `entry`, called with the signature the offering plugin's `api` fixes, and by filling it REQUIRES the plugin (§3.2.1), with no `plugins` block. Not running, the plugin passes every filler's section through as authored and marks it (and a pane of it) `data-lattice-off="<plugin>"`, which a browser pass MUST skip as it skips a marked fence. In api 1 a slot is filled only by in-tree components; a slot filled by PLUGINS (data, such as an icon pack) is reserved for a later version as an additive field | `<name>.dispatch.js`, the plugin's own module that calls the fillers (§2, §4.7; in-tree only); the registry records the slot in `extension-points.generated.json`, keyed by block. The chart-family plugin's fillers are its own `kinds/` (§2) |
| `meta` | a DATA PROVIDER for the slide-metadata vocabulary (design note 2026-10-17-meta-record.md §5.0): `{ fields: { <key>: { type, values?, scope?, bare?, local?, applied?, customProp?, complete?, describe? } }, markers?: [<name>…], comments?: { <key>: { kind: "structure" \| "channel" } } }`. It renders nothing; the build freezes it into `lib/plugins/meta.generated.mjs`, and every reader of a slide comment derives its key lists from there. A plugin that contributes it must be **embedded** (§3.1a: the host drops it from any `disabled` list and admits it whatever the default set says), at most one plugin may, and no `registers` key may repeat a field. **In-tree only** (§10). Additive: it changes no api 1 plugin | — (no role module) |
| `returns` | `{ fields: { <field>: { type, values?, min?, max? } } }` — values a renderer may hand back besides its drawing. `type` is `word` (one of `values`), `number` (inside `min`/`max`), `flag`, `text` (control and bidi characters removed, no markup, 256 characters at most) or `markdown` (emphasis, lists, tables, code and quotes; no HTML, link, image or fence; 2,000 at most). At most 16 fields, named `[a-z][a-z0-9-]{0,31}` with no `--` and no trailing hyphen. The HOST writes each value as `data-returned-<plugin>--<field>` on the slide's own `<section>`, and fills `${field}` in the drawing's visible text (never inside a tag, comment, `<style>` or `<script>`; a markdown value as the host's own bare-tag HTML); a value its field does not admit disables the plugin for the render, with an alert (§4.2). Pinned into consent. No URL and no CSS-valued type | — (the renderer returns it) |
| `diagnostics` | `{ "<name>/<id>": "message" }` — every ID reported on the plugin's behalf. A renderer reports through `ctx.report(id, detail)` (§5.1), which records a declared ID and throws on an undeclared one; the host itself reports `<name>/deprecated-alias` (a deprecated fence alias was used) | — |
| `source` | `true` — a SOURCE HOOK: a pure transform of the deck's Markdown the engine runs at each public door (render, geometry, the pane probe), before plugin admission, the background-image lift, the pane gate and the parse, returning `{ source, diagnostics }` with every line where it was (same line count). The hook takes what it needs through `ctx` (the shared slide-metadata reader, the fence scan) and imports nothing outside its folder; its diagnostics join the render's as `<plugin>/…`. A plugin that declares it must be **embedded** (it runs on every deck, before the host knows which plugins the deck loads). **In-tree only** (§10: a zip plugin may not carry it). The `meta` plugin's door is the one hook (design note 2026-10-17-meta-record.md §5.1). Additive: it changes no api 1 plugin | `source.mjs` exporting `compileSource(source, ctx)` |
| `codeRenderer` | `true` — the plugin renders every fenced block no plugin claims. At most one plugin | `render.js` exporting `codeRenderer`: `{ highlighter, render(token, ctx, base, info) }`, where `base(highlight)` runs markdown-it's own fence rule with that callback (null for plain text) and `info` is `{ name, drawn, record }` |
| `services` | IN-TREE ONLY. Names of functions other code calls through the host (`ctx.service(plugin, name)`, `lib/core/plugin-services.js`), never by importing the plugin; with the plugin off the caller gets null | `services.js` exporting `services`, a factory `(ctx) => ({ <name>: fn })` with exactly these keys |
| `lint` | IN-TREE ONLY. The lint rule ids the plugin reports (HARD RULE #7); a finding whose rule is not listed is refused | `lint.js` exporting `lint`, a factory `(ctx) => (deck) => findings`: pure and synchronous, run by `lib/authoring/lint-core.js` through `lib/plugins/lint.generated.js` |
| `providers` | IN-TREE ONLY. Media providers as DATA (hosts, how an id is read from the parsed URL, link templates). The host owns the one matcher (`lib/core/video-providers.mjs`), reached as `ctx.provider(url)` | — (data) |
| `registers` | IN-TREE ONLY. Front-matter registers as DATA, keyed by register key and class prefix (`icon:` → `icon-bare`). The host's register factory (`lib/core/register-factory.js`) builds each one | — (data) |
| `data` | IN-TREE ONLY. `true`: plain data the plugin reads through `ctx.data()` / `ctx.dataPending()`, never by `require`, loaded lazily so a deck that does not use the plugin never loads it | `data.generated.js` |

### 3.3.1 `fields` — what a zip inline kind is handed

A zip kind that declares a `slot` is handed, as `fields`, the value the host's record reader
(Segno, `@laticent/segno/read`) reads the span's record to, through a JSON round trip: plain
data, never a function or a class, and only the slot's declared field names (no spellings, no
tag). A kind with no `slot` is handed `fields: null`, and a span whose record does not read is
not drawn. Under `api: 1` each declared field holds:

| Field type | `fields` holds | Example |
|---|---|---|
| `text` | the text with its ends trimmed (spaces and no-break spaces; inner spacing kept) | `{Big  deal , 3}` → `"Big  deal"` |
| `number` | `{ value, signed, unit }`: the number with its magnitude (`K` `M` `B` `T`) applied; whether the author wrote a sign or parentheses (`(5)` is −5, signed); and the unit, `"%"`, `"‰"`, one to six ASCII letters (`"kg"`, `"x"`, `"bp"`), or `""`. A currency sign is dropped | `12K` → `{ "value": 12000, "signed": false, "unit": "" }` |
| `time` | `{ kind: "date", day }` (days since 1970-01-01), `{ kind: "q", year, idx }` (quarter, `idx` 0–3) or `{ kind: "m", year, idx }` (month, `idx` 0–11); `year` is `null` when the author wrote none (`Q3`, `Jan`) | `2026 Q1` → `{ "kind": "q", "year": 2026, "idx": 0 }` |
| `id` | the id without its `#` | `#ana` → `"ana"` |
| `oneOf` | the canonical value, whichever alias was typed | `warm` → `"hot"` |
| `flag` | `true` when present | `done` → `true` |
| `indexed` | the index, an integer | `c3` → `3` |
| `list` | an array of the item type's values | `[a, b]` → `["a", "b"]` |
| `range` | `{ from, to }`, each end in its item type's shape | `2026 Q1..2026 Q3` → `{ "from": {…}, "to": {…} }` |
| `record` | an object of its own fields, by these same rules | `{4}` → `{ "x": { "value": 4, … } }` |

`named: true` on a type changes how it may be written, not the value. An optional field the
author left out is ABSENT, never `null`. Every row is pinned by
`test/unit/cli/inline-fields-contract.test.js`, which reads each span through both readers the
two doors use (the CLI's CommonJS build and the Studio's ESM one).

A record that opens with `>` (`@kind{> a note}`) is a Segno DESCRIPTION, which stands alone and
which no record slot takes, so such a span does not read and is not drawn (since #3038; before it,
`{>a}` read as the text `">a"`).

**This shape is PROVISIONAL with the rest of the zip half of `inline`** (§12), because #2686's
record reader (2026-10-14-chart-authoring-uniform-model.md §5, §10) still plans two changes to what
some spans read to: spellings the old-form branch reads are retired in its phase 4 (a dot-grouped
`1.234.567` among them), and a thin space joins the whitespace a text's ends are trimmed of (today
`{Q3\u2009, 3}` reads the label `"Q3\u2009"`). Each lands as a `**Breaking:**` entry in §12 and a
change to the test's rows, not silently. From the freeze on, a reader change keeps one rule: **a span
that reads keeps the `fields` it reads to; a change may only make a span that did not read, read.**
The test holds that rule for the spans it lists, which is the reason to add a row whenever a new
spelling matters to a plugin.

### 3.4 `payload`, `tokens`, `render`

| Field | Value |
|---|---|
| `payload` | `{ <key>: { from: "npm:<package>/<path>.js", vendored?, global, when: "used" } }` — at most one file in api 1: the library the plugin's browser half waits for, loaded only for a deck that uses the plugin. REQUIRES `hydrate` (a pass asks the host for it — `ensureLibrary`, §6). `vendored: { file: "vendor/<name>.js", version, sha256 }` means the plugin OWNS a committed copy in its `vendor/` folder (in-tree only): every surface — browser pages, the CLI bake, exported bundles — reads that copy, so no user fetches the library and no install changes what ships; `from` is then only the source it is refreshed from, and the host fails a copy that does not match its `sha256`, and any file in `vendor/` that no copy names (the source gates skip that folder, so it holds only declared copies) |
| `vendor` | `{ <key>: { from, file, version, sha256 } }` — IN-TREE ONLY: every OTHER third-party library the plugin owns a copy of, the ones no browser surface loads as the payload: a renderer's library (the math plugin's KaTeX, with its stylesheet and fonts) or the bake's (Mermaid's ZenUML and mermaid-cli's render page). Held to the same rules as `payload.vendored`: every surface reads the copy (`vendorPath`, lib/core/payload-path.js), `package.json` pins `from`'s package at exactly `version`, and the build fails a copy that does not match `sha256`. A copy is one file, a whole directory (`from` and `file` end in `/`), or one directory's files of one extension (`from` ends in `/*.<ext>`, `file` in `/`); a directory's `sha256` hashes one `<path> <sha256>` line per file, sorted. Each source package's `LICENSE` is a `vendor` copy too (`from` ends in `/LICENSE`), so the notice an MIT library requires travels with every copy we ship |
| `assets` | `{ styles?: [<vendor key>…], fonts?: <vendor key>, when: "used", marks: [<class>…], library? }` — IN-TREE ONLY (§12, 0.15-draft): the `vendor` files a DOCUMENT needs beside the plugin's markup, NAMED by their `vendor` keys (a `.css` each; a font directory the sheets name by relative url). A document that holds one of `marks` (an output class) links the stylesheets; a self-contained export inlines the fonts. Staged beside the runtime at the vendor path less `vendor/`, and read by every browser surface through `lib/plugins/plugin-assets.mjs`. The fonts' shared file-name prefix (four characters or more, or the build fails) is how a surface tells the plugin's faces in a theme sheet from the theme's own. `library` (0.18-draft) names the plugin's BROWSER LIBRARY: a script staged beside the runtime as `lattice-<library>.js`, which a surface loads before it renders a deck that uses the plugin and which sets `window.__latticeLibraryReady[<library>]`; one loader serves every plugin, so no page names a library |
| `live` | `{ module: "@laticent/<library>/<entry>" }` — IN-TREE ONLY (§12, 0.18-draft): the plugin's LIVE HOST for a preview frame, run by the page around the frame (never inside it, never in an export). `module` is a subpath a private workspace library lists in its `exports`; it exports `createLiveHost(options)`, which returns `{ sync, pause, dispose, watch }`. The page lends every live host the same options: the frame, the deck's front-matter values, and the host's services (its sanitizer among them). The build lists live hosts in `docs/src/lib/plugin-live.generated.ts`, so no page names the plugin |
| `remoteRefs` | `{ noun, decode?: { named? }, forbidden: [{ what, pattern, flags, before?, refuses }…] }` — IN-TREE ONLY (§12, 0.17-draft), and only for a plugin whose runtime pass draws its fences from their TEXT. What its library adds to the HOST'S FLOOR for that text in a sample slide (a gallery, a Library sample, a pasted deck, a code package's output). Three guarantees hold whatever a manifest says: (1) **the host owns enforcement**: its floor (`lib/core/web-ref-readers.js` `BASE_FENCE_FORBIDDEN`: HTML media tags, fetch attributes, Markdown images, `url()`, `image-set()`, `@import`, `//` paths, entity codes) runs for every block a runtime pass draws from its text, whether its plugin declares anything, nothing, or is switched off, and reads it as such a library would (numeric and named codes in HTML's spelling and the ampersand-less `#58;`, `#colon;`); (2) **a manifest only narrows**: a row with a floor row's `what` widens that row, a new row is added (named `before` a floor row, or after them all), a decode name the floor reads keeps the floor's reading, and nothing removes or relaxes a floor row; (3) **the host validates every pattern**: the resolver refuses one that does not compile, reads back differently, carries a flag other than `i`, repeats a group, or uses a back-reference (where catastrophic backtracking lives: `(a+)+$`, `(a|a)*`); the regex census, which must decide every literal the build writes, is the wall for every other slow pattern (HARD RULE #32). The build writes the rows as regex literals into `lib/core/fence-refs.generated.js`, which the code door's sanitizer page, the Studio and the CLI load. Each row's `refuses` examples are read through every reader by a unit test. Front matter, which Insert turns into a slide, is read against the floor and every plugin's rows at once. The zip door refuses it. A plugin whose library draws in the browser instead (`render.exec.hydrate: "browser"`, and every plugin that arrives as a zip or npm package) gets no such scan: the host never reads its fence text, and only the page's content security policy (`lib/core/subresource-csp.mjs`) stands between that text and the network, so such a plugin must not hand its library text that can name an address. |
| `tokens` | every design token `styles.css` reads — exactly the set of its `var(--…)` reads |
| `render.parity` | `equivalent` (every surface emits the same result) or `progressive` (a static surface emits a placeholder a browser completes) |
| `render.degradesTo` | what the host shows when a renderer throws or returns a non-string: `source`, `code-block` or `hidden` |
| `render.output` | what the renderers emit, so the HOST picks the profile their output is held to (§3.6): `html` (the default) or `mathml` |
| `limits` | IN-TREE ONLY: tighter bounds than the host's for the library the renderers run (§3.6) |
| `render.exec` | where code runs: `hydrate: "browser"` (a `hydrate.js` exporting `hydrate`, run by the plugin host on every browser surface, serialized onto the CLI export page) or `"pass"` (a `hydrate.js` exporting `createPass`, a document pass the runtime bundles and drives — §4.3; the plugin MUST `bake`, because the CLI export page carries no runtime). **`"pass"` is IN-TREE ONLY**: a pass is bundled into the runtime, which a zip or npm plugin cannot reach (§10); `bake: "subprocess"` (the bake blocks on another process, such as a headless browser) |
| `render.figureClasses` | the CSS classes of the container the plugin draws a figure into (its pass, its bake). They are the plugin's OWN: the plugin MUST also write the host's figure marker, `data-lattice-figure="<name>"`, on that container, and every consumer outside the plugin selects `[data-lattice-figure]` — never these classes (`checkPluginMigration` `drawnFigureClasses`, budget 0) |
| `render.surfaces` | what each surface emits — `engine`, `preview`, `pdf`, `player`, `marp` → `placeholder \| figure \| figure-baked \| source \| none` |

### 3.5 The inline contract — a syntax an author types in prose

Math's `$…$` and `$$…$$` are the model: a syntax with no fence, typed into prose anyone can paste. A rule declares what
an editing surface owes it, and the host gives every surface the same answer, so no surface names the plugin.

| Field (on a `syntax` rule) | Means |
|---|---|
| `atomic: true` | The span is ONE unit to every surface that edits text. The host gives its source ranges from the plugin's own rule on its own parser (`lib/plugins/inline-contract.mjs`: `opaqueInlineRanges(line)`, `opaqueBlockLines(source)`), so find and replace finds a match inside it and never writes into it, and Compose draws it as one node. Not `opaque`, which tells lint-core a BLOCK renders no inline Markdown |
| `editor: { node: "atom", preview?: "render" \| "source" }` | An inline rule only, and it MUST be `atomic`. How a source editor draws the span: one node showing the plugin's own render (`render`, the default) or its source. The render comes from the host (`renderTyped(token, content)`, with `ctx.surface` `editor`, §5.1); the editor sanitizes it |
| `marker: true` | The host marks the rule's output with `data-lattice-inline="<plugin>"`: an inline rule's output is wrapped in a `<span>` carrying it, a block's root element carries it (so `p:has(> …)` and every selector on the block's box still hold). A fence MAY declare it too, for a display form written as a fence. The plugin MUST then offer the `plainText` service: `plainText(html)` answers the words the marked element's inner HTML says, or null for a failed render. Fit, trim, read-aloud, relationships and the slide facts select the marker and call the service, and never a library's class names. An author's raw HTML cannot forge the marker: it is a host marker, renamed `data-author-…` |

**The host installs.** Every surface that parses a typed rule installs it through `installGrammar`
(`lib/plugins/host-grammar.mjs`), at the rule's declared anchor and in the host's order. A surface with its own purpose
(Compose) passes `only` and `wrap` to install a subset under its own rule names; it never looks a plugin up by name.

**The host asks, by query.** A surface asks a plugin whether a source uses it through the plugin's `detect`, or through
a named query every plugin may answer (`QUERIES.<name>.<plugin>` in `lib/plugins/detect.generated.mjs`):
`usedOutsideCode` (the download decision) and `blockOpener` (Compose's lossy-construct check). A query name is a plain
identifier; a surface never imports a plugin's detector by the plugin's name.

**Hostile cases are conformance.** Every plugin with an inline rule or an inline kind MUST ship cases headed `hostile:`
in its fixtures (§9), at least a script breakout and an attribute breakout in its own syntax. The resolver refuses an
inline plugin with none.

### 3.6 Output kinds and limits — security is the host's

**A plugin does not define its security model** (the owner, 2026-12-05). A plugin DECLARES what its renderers emit,
`render.output`, and the HOST owns one profile per kind (`lib/core/output-profiles.js` `OUTPUT_PROFILES`): the elements,
the attributes each may carry, the style properties and functions, and the ceilings of every bound, each entry with the
reason it is there. A manifest never names a tag, an attribute or a style: a new or looser kind is a change to the host's
table, reviewed with its justification (HARD RULE #22). `html` is the slide floor itself (the slide sanitizer at every
preview sink); `mathml` is typeset math, which the host's KaTeX wall checks on the CLI, the Export-to-Marp bake re-writes
from the profile's grammar, and the slide sanitizer keeps the accessible tags of.

`limits` (in-tree only) asks for TIGHTER bounds, keyed by the bounds the kind has: `maxSize`, `maxExpand`, `trust` (the
library's options, `to: "library"`) and `timeMs`, `memoryBytes`, `stackBytes` (the wall's, `to: "wall"`). A value may
only LOWER a `max` ceiling and MUST repeat a fixed (`only`) one, such as `trust: false`.

Three guarantees hold whatever a manifest says, each pinned with a failing arm by `test/unit/core/output-profiles.test.js`:

1. **The host enforces.** The wall checks every typeset against the profile of the kind the plugin declared, per
   element, and fails closed; a plugin that declares `html` still gets the full sanitizer, never its raw output; and the
   host passes the bounds to the library LAST on every call (`ctx.wall(lib)`, §5.1), in Node and in a browser bundle,
   so no option a renderer passes can widen one. The browser's library bundle applies them again
   (handed in by the host's build of that bundle, never imported by the plugin).
2. **A plugin only narrows.** A bound asked above its ceiling stays at the ceiling at run time
   (`effectiveLimits`), a fixed bound ignores the request, and no manifest field can add vocabulary: the schema has none.
3. **The host validates.** The resolver refuses an output kind with no profile, a bound above its ceiling, of the wrong
   type or that the kind does not have; and the build censuses the table itself (`outputProfileErrors`): no entry
   without a reason, no attribute that fetches, scripts or handles an event, no raw-text or integration-point element,
   no covering position and no fetching style function.

The CLI's plain `.html`, and the PDF, PPTX and PNG captured from it, keep the deck's own HTML live by design
(2026-08-17-theme-css-is-a-preview-sink.md §10, §14): there the contract leans on the trust channel (§10) and the
wall, not on a sanitizer.

## 4. The role modules

### 4.1 `syntax.mjs` — the grammar

ESM, pure, and free of any library (the boundary parser and the docs site's pre-scan import it).
It exports each rule **under the token type it emits** (`export { mathBlockRule as math_block }`)
and `detect(source) → boolean`.

- The host installs every rule; a plugin MUST NOT install its own. An anchor names a markdown-it
  rule, never another plugin's.
- An inline rule MUST return `false` without consuming input unless the character at the position
  is one of its declared `triggers`, and every inline trigger MUST be a character markdown-it's
  `text` rule stops at.
- `detect` MUST be a superset of the rules: true for every source they would tokenize, and it MAY
  be true more often.
- A block rule is also installed in the boundary parser, so its body is never read as a slide
  break.

### 4.2 `render.js` — the renderers

CommonJS. Exports `renderers` (one function per `syntax` token) and/or `fences` (one per fence
name), and `codeRenderer` when the plugin declares it (§3.3). Each renderer is `(token, ctx) → string`.
`token` is a frozen VIEW of the markdown-it token — `type`, `content`, `markup`, `info`, `map`,
`block`, `hidden` — never the token itself, the token array or markdown-it's `env`, so a plugin
cannot reach a later token or the parser's rules. `token.content` is the token's source or the
fence's body.

- A renderer MUST NOT keep state in closures; the engine reuses its parser across renders.
- A renderer MUST escape author text it writes into markup (`escapeHtml`, `escapeAttr` from `@laticent/ordito`).
- A fence whose figure is drawn in the browser returns a placeholder built with
  `ctx.hydrateAttrs(token.content)` (§6).
- A sandboxed renderer (the code-package door) that declares `contributes.returns` (§3.3) MAY
  return `{ html, data }` instead of a string. `data` is an object of the declared fields. The
  host checks every value (`lib/packages/plugin-returns.mjs`), and one value outside its field,
  or a name not declared, disables the plugin for the whole render: its blocks keep their source
  with a note, and the user is told why. A renderer never writes an attribute itself.

### 4.3 `hydrate.js` — the browser half

CommonJS, exporting `hydrate(el, ctx)`. It runs on every browser surface from ONE source: the
runtime bundles it, and the CLI's export page runs it **serialized** from its own source text.
Therefore it MUST be self-contained: no `require`, no `import`, and nothing in the module outside
the `hydrate` function but its export — the build refuses all three. Everything it needs arrives
through `ctx` (§5.2).

- Returning normally, or resolving a returned promise, settles the element `rendered`.
- On a failure it SHOULD show the reason on the slide and call `ctx.settle(el, 'error')`.
- It MUST emit SVG or HTML the slide sanitizer allows. A `<canvas>` loses its pixels when the
  player clones the page; a plugin that needs one needs a `bake` (§4.5).

**A pass** (`render.exec.hydrate: "pass"`, in-tree only) is the other shape, for a browser half
that cannot draw one figure on its own — Mermaid's: `mermaid.initialize` is global, so per-slide
palettes need every fence grouped by the palette its slide resolves and each band rendered on one
serial queue. `hydrate.js` exports `createPass(ctx)` instead of `hydrate`, and the runtime finds
it through the registry (`lib/plugins/passes.generated.js`) and drives what it returns:

- `boot()` — once, at the runtime's bootstrap, before the pass is ever `run`: tag its figures with
  the host's markup (§6), ask the host for its library, start its own wait;
- `run({ force })` — on every content pass; returns false to be asked again next frame;
- `onMutations(records)` — in the runtime's mutation observer, before its debounce: cheap work
  only (settle what it already holds), never a render;
- `describe()` — fields for the runtime's bootstrap log.

`ctx` carries `name`, `fences` (the plugin's code fences), `diagramLook(input)` (the look a slide's
finish asks for, read from the engine's finish classes), `voice(section)` (the slide's design voice
with its reader open: `read(name)` a color, `raw(name)` a font stack, `face`, `type`, `state`, and
`close()`, which the pass owes; §12, 0.16-draft), `isPlayerBake()` (whether this document is
the Studio's Webpage bake frame), `win`, `ownScript` (the runtime's
`<script>`, or null), `host()` (the plugin host — `ensureLibrary`), `schedule()` (the debounced
content pass) and `runAll({ force })` (the content pass, now, which calls `run` back — and returns
whether THIS pass walked; `force` reaches only this pass). Passes are isolated: a throw in one
pass's `boot` or `onMutations` is caught and logged, and the others and the runtime go on. The
runtime's bootstrap log merges every pass's `describe()`, so a second pass SHOULD prefix its keys. A pass is
never serialized, so it MAY import what §2 allows (its folder, the workspace libraries, the plugins it
`requires`), and nothing else; it is still inside the HARD RULE #22 census of markup written
into the preview frame (`SANCTIONED_RUNTIME_MARKUP_SINKS`).

### 4.4 `styles.css`

Token-only CSS: every color through `var(--token)`, and it passes every gate component CSS
passes — no hex, no spacing `margin` (a bare `margin: 0` reset is fine), no `@layer`, no typed
glyphs, and monospace only where `tools/check-ownership.js` sanctions it. Type sizes SHOULD use the
`--fs-*` roles; no gate enforces that yet. It is
bundled into one slot of `dist/lattice.css`, in dependency order, followed by the plugin's
`styles.generated.css` when a build tool writes one (in-tree only: the chart finishes' rules). A layout that sizes a plugin
figure selects the host's marker `[data-lattice-hydrate]`, never the plugin's own classes.

A zip or npm plugin's `styles.css` is not bundled; the host parses it and writes every selector back behind the plugin's
own root, `[data-lattice-plugin="<name>"]`, in every preview and export (`lib/packages/plugin-css.mjs`). The sheet may hold style
rules and `@media` / `@supports` blocks of style rules. An unbalanced brace, a rule nested in a declaration block, `&`, a selector
that starts with a combinator, and every other at-rule (`@import`, `@charset`, `@font-face`, `@keyframes`, `@layer`, `@property`,
`@container`, `@scope`, `@namespace`, `@page`) are refused when the plugin is added. A class in the plugin's drawing starts with
`lp-<name>`; the door drops any other.

### 4.5 `bake.js` — the CLI half

CommonJS, Node-side, exporting `bake(source, ctx) → string`: the deck's Markdown in, the same
Markdown with this plugin's figures drawn into static markup out. The CLI's plugin host
(`lib/plugins/host-bake.js`) runs every active plugin's bake, in dependency order, before the
engine renders, and only for a deck that uses the plugin (its `detect`, or one of its fence names).
No browser bundle ever loads it, but it still imports only what §2 allows; a browser page or a
font comes from the host through `ctx`. `ctx` is frozen and carries:

- `name`, a fresh `state` object the bake may fill, and the export's GENERIC services
  (`BAKE_SERVICES` in `lib/plugins/host-bake.js`; `bakeDeck` refuses any other): `pkgRoot`,
  `quiet`, `print`, `paletteUsesTexture`, `orientation`, `paneOrientations`, `browser: { path, args }`,
  `fileConfine` (the CLI's local-file confiner: `.roots` and `.allows(fileUrl)`, which a bake with its own browser page applies to every `file:` request), `readToken(scope, name)` (a palette token as a `{ band, hand }` scope resolves it; a gap is warned and reads `#000000`, unchanged in api 1),
  `scopeKey(scope)` and `paletteReader(palette, hand)` (a token reader over any palette, with the sketch face's
  re-points). None names a plugin: what a plugin builds from a palette is the plugin's. A plugin reads them through
  the design voice below, not directly.
- what the HOST adds to every bake: `fonts.faces` (the deck's text faces), `slideAt(offset)` (where a
  source offset falls, as the engine reads the deck: the slide's `index`, its `class`, its color `band`,
  its deck shape `family`, its `venue` and `scale` as the cascade resolves them, and the diagram `look` and `hand` its
  finish asks for), the design voice — `voice(scope)` for a
  `{ band, hand, family, venue, scale }` scope and `voiceOver(palette, hand, at)` for a palette in hand, each with `read(name)`
  (the miss policy applied: `voice/missing-token`, once) and `type`, `face`, `color` — and `runPage(job, { timeout })`, which runs the plugin's `page.js`
  `draw` inside a locked page the host launches, confines and serves the plugin's committed files to,
  and returns `{ status, stderr, error, out }`. A plugin never launches or confines a browser itself.

A bake whose figures can animate MAY publish **the motion tagger**, `state.motionTagger`: a
closure-free function that writes the runtime's motion roles on one drawn `<svg>`, which the player
export runs on the baked copies without naming the plugin.

A bake whose figures bake a palette in MAY publish **the re-bake hook**, `state.rebake`, which the
image-set export's cross-scheme look reads instead of anything plugin-named: `noun` (how a warning
names one figure), `keptWhy` / `keptFix` / `failedWhy` (the warnings' plugin-specific words), `figure` and `indexAttr` (its figures' selector in the rendered page, and the
attribute carrying each one's index), `bakedBand(idx)`, and `render(idx, { band, palette })` →
`{ markup, kept }` (the figure re-rendered, its element carrying `data-look-idx`; `kept` when
author-fixed colors survive), `{ kept: true }`, `{ failed: true }` or null. Mermaid's bake publishes
one; the chart family (phase F) shipped without needing it.

On the CLI a bake that throws or returns a non-string FAILS THE EXPORT, naming the plugin (§8).

### 4.6 `highlight.js` — the source grammar

CommonJS, exporting `highlight(hljs)`: a highlight.js language definition. The host
(`installPlugins`) registers it on the engine's highlight.js under each of the plugin's fences
declared `as: "code"`, so that fence's source is syntax-colored wherever it shows — before a
browser draws it, and when it cannot be drawn. It is registered for EVERY installed plugin, a
switched-off one included: a switched-off plugin's fence is exactly the fence that stays source.
A language highlight.js already knows by that name is left alone.

### 4.7 `dispatch.js` — an extension point's fillers (in-tree)

CommonJS, present exactly when the plugin offers an extension point (§3.3). The build wires it into
`lib/plugins/dispatch.generated.js`, the table by plugin name through which the host reaches it (the
host imports a plugin's folder only through the listed exceptions in §2). The host keeps everything common to the fillers and the dispatch
keeps only what is the plugin's own. For the chart-family plugin, the one offerer today:

- **The host** (`lib/transformers/chart-frame.js`) walks the deck's sections, bridges each slide's
  records, wraps the drawing in the chart frame (eyebrow, title, subtitle, body, caption), guards
  against drawing a section twice, and records the kinds a render could not draw yet.
- **The dispatch** exports the kind table (`KERNELS`, `CHART_LAYOUTS`, `FIGURE_CLASSES`,
  `CHART_PLUGIN`, frozen from the kinds' manifests) and `run(kind, html, ctx) → { built, drops }`:
  it calls the kind and returns its result with the encoded record of every label the drawing
  declined to paint (`drops`, `''` when none), which the host writes as `data-label-drops`.
- **A kind** exports `transformSection(html, ctx) → html | { html, cls } | null`: the section's
  inner HTML and the kind ctx the host frame builds, returning the rewritten section, or `null` to
  decline and leave the author's list. The fields of that ctx are described once, in the dispatch's
  header (`lib/plugins/chart-family/chart-family.dispatch.js`). This contract is being replaced by a parsed tree and
  one manifest-built ctx (`engineering/decisions/2026-11-02-slide-facts-for-kinds.md`); until then a
  kind may import `lib/core` only where `tools/structure.sanctioned.json` lists the import (§2).

### 4.8 `check.mjs` — a fence's own verdict (in-tree)

ESM, present exactly when the manifest declares `contributes.check` (§12, 0.16-draft). It exports
`check(body, ctx) → Promise<Diagnostic[] | null>`: the plugin's verdict on ONE of its fences, from the library that
draws it, before the deck draws it. The Studio (`docs/src/components/studio/plugin-checks-run.ts`) imports it lazily
through `lib/plugins/checks.generated.mjs` and calls it for each of the plugin's fences in a deck, 3 s after the deck
settles and over each draft the chat agent writes.

- `body` is the fence's content. `ctx.draw(job)` sends a job to the preview's sandboxed draw frame under the plugin's
  own kind (§3, `draw`), and is null where no frame can answer; a plugin with no `draw` always gets null. The frame
  holds the library, so the page loads none.
- `[]` means checked and clean, a claim the model is told as measured fact. `null` means NO ANSWER (no frame, a frame
  that stopped, timed out or could not load): it never collapses into `[]`. A plugin with any fence unanswered, or
  past the host's bounds (40 fences, 20,000 characters each), gets no entry at all.
- Each diagnostic is `{ id, message }`, `id` in the plugin's `<name>/<id>` namespace. The message is UNTRUSTED (a
  library quotes the author's text back): the check neutralizes the line terminators JSON quoting leaves raw, and the
  host JSON-quotes each one into the prompt as data.
- The answers go to the model's grounding, under the plugin's `title`, and to the agent's `check_deck`; never into
  `lint-core` or the lint panel. Anything checkable synchronously from the source stays a `lint` rule (HARD RULE #7).

Mermaid's (`mermaid.check.mjs`) draws the diagram in the frame and reads the library's refusal as the diagnosis; it
refuses an over-long label without drawing, as the preview does.

### 4.9 `figure.mjs` — the live figure, baked (in-tree)

ESM and browser-safe, present exactly when the manifest declares `contributes.figure` (§12, 0.16-draft), for a plugin
whose figures leave a file BAKED (`render.surfaces.pdf` or `.player` is `figure-baked`) while the browser draws them
LIVE: the source `<pre>`, tagged `data-lattice-hydrate="<name>"`, and a sibling `[data-lattice-figure="<name>"]` the
pass draws into. It exports `figure`:

- `openTag({ source, idx })` → the opening tag of the wrapper the CLI's bake splices, for one drawn figure. `source` is
  the fence's text; `idx` is its place among every fence of the plugin in the document, drawn or not, in document order.
- `finishRoot(svg)` finishes the drawn root the way the CLI's bake does (what its worker writes onto the root).

The Studio's Webpage export (`docs/src/components/studio/export/deck-export.js`) reads it through
`lib/plugins/figures.generated.mjs`: it moves each drawn root into the wrapper and replaces the live pair, so its file
holds the CLI's shape and names no plugin. A figure that did not draw keeps its source `<pre>`. Mermaid's builds the
CLI's `div.mermaid-svg[data-lattice-figure][data-mmd-idx]` (`shared/baked-figure-tag.mjs`), pinned when the author's
own directive pins Mermaid's theme.

### 4.10 `narrate.js` — a fence, read aloud (in-tree)

CommonJS, present exactly when the manifest declares `contributes.narrate` (§12, 0.19-draft). It exports
`createNarrator(say)`, which returns `{ narrate(body) }`:

- `say` is the host's speech helpers, handed once: `terminate`, `heading`, `joinWithAnd`, `numberToWords`, `sayValue`,
  `niceCeil` and `stripMdLinks`. The host owns how a sentence is shaped; the plugin owns what its notation means.
- `narrate(body)` returns the spoken reading of ONE fence body, or null. Null means no reading: the host falls back to
  the slide's heading and caption, so a type the plugin cannot read never speaks its source.

The host's narrator (`lib/core/chart-narration.js` `narrateDiagram`) reads a `diagram` slide's first fence of the first
plugin that narrates, in dependency order, through `lib/plugins/narrate.generated.js`, as the engine parses the deck
(the fences the bake draws). It speaks the slide's eyebrow and heading, then the reading, then any prose outside the
fence. Mermaid's reads flowchart topology, sequence messages, pie shares, class, state, ER and C4 relationships, radar
and xychart series.

### 4.11 `editor.mjs` — a fence in a source editor (in-tree)

ESM, browser-safe and dependency-free, present exactly when a fence declares `editor.grammar` (§3.3, §12, 0.19-draft).
It exports `editor`, whose `grammars` hold one entry per such fence, keyed by the fence's name:

- `alias`: the other names a fence opener may use for it (Mermaid's `mmd`).
- `keywords`: `{ declare, flow }`. `declare` holds the declaration openers, matched case-sensitively; `flow` holds the
  block and control words. The editor completes both inside the fence.
- `parser`: a plain stream parser, `{ startState(), token(stream, state) }`, returning legacy-mode token names
  (`keyword`, `operator`, `string`, `comment` and the rest). The host hands it to its editor's stream language, so the
  plugin imports no editor library.

The playground editor (`docs/src/playground/editor.js`, `context-sources.js`) reads every grammar through
`lib/plugins/editor-grammars.generated.mjs`: each becomes a language its fences highlight with, ahead of the stock
languages, and its keywords complete inside the fence. A module that brings a grammar for a fence that does not declare
one, or none for one that does, is refused by the resolver.

## 5. The host API (`api: 1`)

### 5.1 For renderers, inline kinds and services

**The Hollywood rule.** A plugin is called; it does not call in. Everything it needs from the host
arrives in its `ctx`, so its code imports only its own folder, the workspace libraries and the plugins
it `requires` (§2). A `ctx` is frozen and carries no live host object: no markdown-it instance, no
token array, no `env`. Inline kinds, services and lint rules are FACTORIES of the ctx (`(ctx) => …`),
which the host calls once per set of plugins switched off (`lib/core/plugin-ctx.js`).

Every in-process point gets the base members:

| `ctx` member | What it is |
|---|---|
| `ctx.name` | the plugin's name |
| `ctx.service(plugin, name)` | another plugin's service, built with ITS owner's ctx; null when that plugin is off for this call or is not one this plugin `requires` or lists as `optional` |
| `ctx.data()`, `ctx.dataPending()` | this plugin's data (`contributes.data`), or null while it is not here; whether it may still arrive on this surface |
| `ctx.vocabulary` | the engine's vocabularies as frozen data: `checks` (statuses, markers, labels), `slots` (the core record shapes) |
| `ctx.marks` | the host's status marks: `read('[x]')`, `html('[x]')`, `element(doc, '[x]')` |
| `ctx.provider(url)` | the host's matcher over the providers this plugin declared: `{ key, label, id, url, oembedUrl }` or null |

A renderer's ctx adds the render point's members (`lib/plugins/host.js` `ctxFor`). The ctx is built
once per memoized parser, so each per-render member reads the render in progress:

| `ctx` member | What it is |
|---|---|
| `ctx.options` | this plugin's install options (`createEngine({ plugins: { options: { <name>: … } } })`), frozen |
| `ctx.family` | the deck's box family: `wide`, `square`, `tall` or `strip` |
| `ctx.encodeConfig(text)` | a text payload packed for an attribute (base64 of UTF-8) |
| `ctx.hydrateAttrs(text)` | the placeholder attributes (§6) |
| `ctx.report(id, detail)` | report a diagnostic the manifest declares (§3.3); an undeclared ID throws |
| `ctx.deck.frontMatter(key)` | the deck's top-level front-matter value, or null |
| `ctx.deck.plainFences()` | the fence names a zip plugin owns for this render (the code-package door), or null |
| `ctx.scratch()` | this plugin's per-render object, for a memo that must not outlive the render |
| `ctx.wall(lib)` | the host's walled copy of a library this plugin vendors (`katex` for math), or null. Its `renderToString` passes the host's bounds for the plugin's output kind LAST (§3.6), and the wall checks the result against that kind's profile |
| `ctx.surface` | where the output is shown: `slide` (every render), or `editor` (one typed span drawn for a source editor's preview by the host's `renderTyped`, §3.5), where the plugin MAY draw a lighter form (math draws MathML alone) |

### 5.2 For `hydrate`

| `ctx` member | What it is |
|---|---|
| `ctx.name` | the plugin's name |
| `ctx.lib` | the global the `payload` defines (`window.functionPlot`); it MUST be a function |
| `ctx.decodeConfig(el)` | the body the renderer packed |
| `ctx.settle(el, state)` | report a state (§6); a plugin reports `error` |
| `ctx.token(el, name)` | a token's computed value on that element, so a slide's own `dark` wins |
| `ctx.voice` | the design voice's type half for the placeholder's slide (§12, 0.16-draft): `type.<role>.px` for `label`, `title`, `key` and `value` at the slide's shape, venue and `scale-*`, and `slidePx`, the section's px per reference px; null where the host has none |
| `ctx.draw(job)`, `ctx.drawInto(target, job)` | present only where the page's host offers a sandboxed draw frame (manifest `draw`): send the figure out to be drawn and get back markup the host has sanitized; `drawInto` is the one sanctioned place that markup is written into the placeholder (HARD RULE #22) |

## 6. The settle protocol

A placeholder carries its state in markup, so every capture can read it without a handle on the
host's code:

```html
<div class="functionplot" data-lattice-hydrate="function-plot"
     data-lattice-config="…" data-lattice-settle="pending"></div>
```

| `data-lattice-settle` | Written by | Meaning |
|---|---|---|
| `pending` | the ENGINE | not settled; every capture waits |
| `hydrating` | the host | being drawn; every other pass and host skips it, and captures wait |
| `rendered` | the host | `hydrate` returned |
| `error` | the plugin, or the host when `hydrate` throws or its promise rejects | a failure, shown on the slide |
| `unavailable` | the host | the library never arrived; the author's source is shown. Recoverable |

A fence of a plugin the deck did not load carries `data-lattice-off="<plugin>"` instead (§3.2.1),
written by the ENGINE on its `<pre>`. It is never `pending`, nothing waits on it, and no pass or host
writes settle state on it: it is the author's code block for good.

`data-lattice-final` closes an element: a capture that stopped waiting, or a `hydrate` whose
returned promise is still pending at `budgetMs` (a synchronous `hydrate` has no budget), sets it (with `unavailable` and the source shown), and nothing touches the element
again — a late draw is discarded. Every capture — the CLI's PDF, PNG and PPTX, the `--player`
bake, the Studio's export — waits until no element matches
`[data-lattice-hydrate]:is([data-lattice-settle="pending"], [data-lattice-settle="hydrating"]):not([data-lattice-final])`,
bounded. A placeholder naming a plugin the page has no browser half for is settled `unavailable`
at once.

**A figure drawn from its own code block** (a fence `as: "code"`, drawn by a pass — Mermaid)
carries the same markup on its `<pre>`, written by the plugin's PASS when it reaches the fence
(at boot, before `load`) rather than by the engine: `data-lattice-hydrate="<plugin>"` and the settle
state, `hydrating` while a draw is in flight. So every capture above waits on it with no selector
of its own. It has no `data-lattice-config`: its content already is the author's highlighted
source, so a release (`unavailable`, from the host or a capture) leaves that content in place,
and the plugin's CSS shows it. On a page whose runtime draws that plugin, the host's `run` never
draws or releases its `<pre>` — the pass owns it, and draws into a sibling it owns — while any OTHER element carrying the
plugin's name is an author's and is settled `unavailable` at once; a page with no such pass (the CLI
export page) releases them all. The host loads the plugin's `payload` for that pass through the same
loader a `hydrate`'s uses (`ensureLibrary(name, isReady, onSettled)`: from beside the runtime, once
per page, never retried), and a frame builder may preload it.

## 7. Resolution rules

The build (`tools/build-plugin-registry.js`, through `lib/plugins/resolve.js`) fails, naming the
plugin, when:

- a plugin is declared twice, its folder does not match its name, or its `api` is unknown;
- it depends on itself, lists one name as both `requires` and `optional`, requires a plugin that is
  not installed, or sits on a dependency cycle;
- a syntax anchor is not a host rule, an inline trigger is a character markdown-it's `text` rule
  does not stop at, or an inline rule is marked `opaque`;
- a block syntax rule does not declare `scansAhead` (or declares one that is not `false` or a valid
  pattern), or an inline rule declares it;
- `payload` is declared without `hydrate`, or names more than one file;
- `draw` is declared without a `payload` and a browser half; a draw file is declared and missing, or
  shipped and not declared; `draw-frame.js` imports a module or holds code outside `draw()` (its text
  is hashed into the frame's one script);
- an embedded plugin `requires` a plugin that is not embedded; a plugin outside the tree claims an
  in-tree-only contribution;
- a `vendor/` copy does not match its `sha256`, or `vendor/` holds a file no copy names;
- a declared contribution has no module export, or a module exports one the manifest does not
  declare: also for `inline`, `services`, `lint` and `data`, each one-to-one with its role file;
  two plugins declare `codeRenderer`;
- an inline `sigil`, `untagged` or `shortcut` is claimed twice, or `untagged` or `shortcut` by a
  plugin that is not embedded;
- a `registers` key or class prefix collides with one the host or another plugin owns;
- `meta` comes from a plugin that is not embedded, or from more than one plugin;
- `source` is declared by a plugin that is not embedded, or `source.mjs` and the declaration disagree;
- `dispatch.js` exists without an extension point, or an extension point has no `dispatch.js`;
- a declared contribution has no module export, or a module exports one the manifest does not
  declare (syntax renderers, fence renderers, `hydrate` or `createPass`, `highlight`, `styles.css`,
  `tokens`); `highlight` is declared with no fence `as: "code"` to register it under;
- two plugins emit one token type, claim one trigger character in one ruler, or claim one fence
  name or alias;
- a fence name is a code language — any highlight.js language or alias — unless the committed
  registry already ships that claim for the same plugin: a highlight.js upgrade that later takes a
  shipped fence name leaves the plugin its fence and the build warns, so the upgrade cannot break
  decks already written;
- a fence `as: "code"` has a renderer or an alias; `bake` is declared without `bake.js` or without
  `render.exec.bake`, or the reverse; a plugin whose hydrate is a pass (`render.exec.hydrate:
  "pass"`) declares no `bake` or no `hydrate`, or its `hydrate.js` exports `hydrate` instead of
  `createPass` (or a non-pass exports `createPass`);
- a deprecated alias has no `<name>/deprecated-alias` diagnostic to report it with;
- a `hydrate.js` that is not a pass requires or imports a module, or holds code outside `hydrate()`;
- two plugins' payload files share a file name, or one is a file the runtime host serves;
- a diagnostic ID is outside the plugin's `<name>/` namespace;
- a component `requires` a plugin that does not exist, or its gallery uses a plugin's syntax or
  fence without declaring it;
- two plugins read one extension-point block, two slots claim one bucket, a slot's block is not
  an object block the component manifest schema defines, or a component declares a slot's block
  outside the slot's bucket.

## 8. Fail-soft

A renderer that throws or returns a non-string renders the plugin's `degradesTo`, and the rest of
the deck renders. For a FENCE renderer, `source` means a code block of the body — a paragraph would
flatten a multi-line config into one line. A tokenizer rule is not wrapped — a throw mid-scan leaves markdown-it's position
undefined — so the conformance harness feeds each rule its malformed fixtures instead. A `hydrate`
that throws settles `error`; one that overruns its budget is closed (§6). A `bake` that throws or
returns a non-string fails a CLI export, naming the plugin: an export that exits green with source
where the figures should be is the worst failure an export engine has. (The host's default, for
other callers, is to keep the source and warn.) A single figure the plugin cannot draw is the
plugin's to degrade, inside its bake — Mermaid shows that diagram's escaped source.

## 9. Conformance

`<name>.fixtures.md` holds cases: a `##` heading, a ` ```markdown ` input (use a four-backtick
outer fence when the input holds a fence), and bullets —
`- renders \`text\``, `- omits \`text\``, `- detect true|false`. The harness
(`test/unit/plugins/conformance.test.js`) runs every case through the engine and also checks, on
every case, that `detect` finds whatever the plugin's rules or fences took; across the file, that
every declared token, fence and alias is exercised; and that a disabled plugin installs nothing and
leaves its fences as code blocks.

A case headed `hostile:` is the plugin's HOSTILE group (§3.5), required of every plugin with an inline rule or an inline
kind. On top of its own bullets, the harness holds its render to the host's inert-output checks: no `<script>` element,
no event-handler attribute on any element, no `javascript:` or `vbscript:` address as an attribute value, and the render
inside the host's time budget for one paragraph.

## 10. Trust channels

| Channel | May carry |
|---|---|
| In-tree (`lib/plugins/`) | every contribution |
| Zip — the Studio Library, `lattice packages add` (later phase) | `styles`, `diagnostics` and `returns` (data `contributes`), and the top-level `icon` (data, drawn by the host); fence code and `inline` kinds only through the code-package door (consent pinned to the code's hash, its fence, its kinds with their slots and its declared return fields, in a versioned text both doors accept every listed version of, then a sandbox). Never `syntax`, `hydrate` (a pass least of all), `highlight`, `bake`, `payload`, `meta`, `extensionPoints`, or the in-tree-only `services`, `lint`, `providers`, `registers`, `data`, `codeRenderer`, `draw` and `hostApi` — and a zip COMPONENT cannot fill a slot either, because a filler is code — a `bake` runs with full Node privileges in the CLI's process, which no sandbox the door has can hold |
| npm, by an explicit list (later phase) | every contribution, after the license grant |

An embedded or essential plugin's name is reserved.

**The address rule, on every channel.** A plugin's output reaches the slide as text, and the host never turns that
text into an address. An address the viewer loads or scans (an image, a poster, a mask, a link, a QR code) comes
only from the author's own content: a markdown-it token, an `@kind{…}` record, an element the engine stamped, or
the author's own bullets (a `contact` field, a `qr` link). It never comes from inside `[data-lattice-plugin]`. Three
mechanisms hold it:

- **The readers.** A built-in pass that reads rendered slide text (`textContent`, a walk over `<li>`s, a regex over
  a section's HTML) and writes an address reads through `maskPluginSubtrees` (`@laticent/ordito`: it blanks plugin
  subtrees and keeps offsets) or skips `closest('[data-lattice-plugin]')`. The QR, video and runtime readers do so
  on the engine's HTML pass and the runtime's DOM pass alike. Three HTML halves (`logo-marks`, `team-profile`,
  `collage`) rely instead on the door being the registry's LAST pass, which a test pins: no shipped HTML pass sees a
  plugin's output. `checkSlideTextAddressReaders` (`tools/check-ownership.js`, via `build:check`) lists every
  reader in `SANCTIONED_SLIDE_TEXT_ADDRESS_READERS` with its reason, its address writes and its guard calls,
  COUNTED. It fails on a new reader, a deleted guard, a new write and a stale entry. It is a census of files, not a
  data-flow proof: its stated envelope is in the gate's header.
- **The box.** A mask or a `closest()` holds only while the output stays inside its root once the browser parses
  the page. The door refuses an `<li>` outside `ul`/`ol`/`menu` and a `<dd>`/`<dt>` outside `dl`
  (`doorFinishFence`, `lib/core/door-attr.mjs`): their start tags close the nearest open item, walking past the
  root `<div>`, so a plugin fence the author wrote in a bullet would otherwise land its item in the author's list.
  Its PAINT stays in the box too, wherever the box lands: `contain:paint` on the root, in a slide
  (`section div[data-lattice-plugin]`) and in every reading host, which copies a plugin's drawing whole: the player's and
  webpage's article (`#lp-article`), the CLI's `--read` (`#lat-read`) and the Studio's Read view (`.st-read-article`). A
  `position:fixed` box or the plugin's own stylesheet cannot cover the page, and a wide drawing scales to the column.
- **The door's addresses.** It drops any address a plugin invents (`doorFilterAttr`), keeping only addresses the
  slide already held, `data:` URLs and `#fragments`.

So the door draws a plugin's fences on every slide, including the ones a shipped pass rebuilds. A span draws
wherever the layout keeps it as markup; a layout that turns a label into text (a chart's SVG label) shows the span
as written, and the door says so in a warning. `contact` and `wifi` keep only their card, which drops any code
block, a plugin's included. A plugin that needs an address of its own (an in-tree `image` or `video`) reads it from
its own record at render time and is never added to the sanctioned list: if the gate flags it, the code is wrong. On a Marp
render, which has no token path, the record still comes from the author's Markdown, by one of two channels: marp-cli's config
engine reads it from the tokens and writes it into a data block, and the VS Code preview reads the saved deck file. The runtime
draws a lone span only when its exact text is one of those records, outside `[data-lattice-plugin]`, at most as many times as the
Markdown holds it, and builds the figure from the record, not from the page (`lib/plugins/video/shared/video-marp-dom.js`).
Rationale and the attack: `engineering/decisions/2026-10-16-media-plugins.md` §4.5.

## 11. Creating one

```
lattice packages new plugin <name>
```

writes a folder with a manifest, a fence renderer, a stylesheet, docs and fixtures. Run
`npm run build` to regenerate the registry; the scaffold then passes `npm run build:check`,
`npm run test:plugins` and the full `npm test` unedited — its Marp-export row is derived from its
manifest (`lib/export/marp-fidelity.js`). The name must be free: not a plugin, a plugin fence, a
highlight.js language or alias, and at most 64 characters.

## 12. Changes

- **0.19-draft, a fence read aloud (2026-12-06).** §3.3 gains `narrate` and §4 gains `narrate.js` (§4.10): how the
  host's narrator reads one of a plugin's fences aloud. The host hands the plugin its speech helpers once, and the
  plugin returns a reading or null. Mermaid's narrators, which lived in `lib/core/chart-narration.js`, move into
  `mermaid.narrate.js` with their readings unchanged (#3666 S8).
  The same version: a fence's `editor` gains `grammar` and §4 gains `editor.mjs` (§4.11), how a source editor highlights
  a plugin's fence and completes its keywords. Mermaid's highlighter and keyword list, which lived in the playground,
  move into `mermaid.editor.mjs` with their tokens unchanged.
  And a payload library gains `exportName` (§3.4): the file name an exported kit ships it by. The build writes it, its
  old `.min.js` spelling, its `npm:` path and its vendored copy into the host's vendored-script allowlist
  (`lib/core/content-policy.js`) as exact strings. Only a library with an `exportName` joins, so vendoring a library
  never widens what a sample slide may load.
- **0.18-draft, the inline contract and security as the host's (2026-12-06).** §3.5: a typed rule may declare `atomic`,
  `editor` and `marker`, and a fence `marker`; the host marks a marked rule's output `data-lattice-inline="<plugin>"`, and
  the plugin offers `plainText`, which fit, trim, read-aloud, relationships and the slide facts call instead of naming a
  library's classes; the host installs every typed rule (`installGrammar`'s `only` and `wrap` serve a surface's subset),
  gives the atomic ranges (`lib/plugins/inline-contract.mjs`) and asks plugins by NAMED query (`QUERIES`); every inline
  plugin ships a `hostile:` fixture group. §3.6: `render.output` and `limits`, the host's profile per output kind with a
  reason on every entry, replacing three hand copies of KaTeX's vocabulary (the slide sanitizer's tags, the wall's list
  and the Export-to-Marp grammar) and the plugin's own `katex-limits.mjs`. It replaces the plan's `sanitize` field, a
  plugin-declared allowlist, which would have let a manifest RELAX the sanitizer; the owner's 2026-12-05 answer, and the
  Hollywood note, put security with the host. §3.4: `assets.library` (a plugin's browser library, loaded by one generic
  loader) and the font prefix. §5.1: `ctx.surface`, and the bounds `ctx.wall` applies. The Studio names KaTeX nowhere
  (the ratchet's 132 `katex` names reach 0). In-tree only; additive: no api 1 plugin changes
  (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §4, §8.9).

- **0.18-draft, a plugin's live host (2026-12-06).** §3.4 gains `live: { module }`: code a page runs around a preview
  frame to bring a plugin's output to life (Anima's scenes and chart motion). The module comes from a private workspace
  library, so the table that imports it lives in the site, never under `lib/`, which ships to npm. Every live host gets
  the same options, and the page, not the plugin, supplies the sanitizer. The build refuses a module that is not a
  private library's listed export.
- **0.17-draft, what a fence's text may not hold (2026-12-05).** §3.4 gains `remoteRefs`: what a runtime-drawn plugin's
  library ADDS to the host's floor for its fence text in a sample slide, as DATA (Mermaid's `img:` shape, `click`
  directive and `themeCSS`). **Plugins do not define their security model** (the owner,
  2026-12-05): walls and sanitizers belong to the host, and they only narrow
  (engineering/decisions/2026-11-01-plugin-contract-hollywood.md). So: (1) the host owns enforcement, and its floor
  (`BASE_FENCE_FORBIDDEN`, the constructs any text a browser library turns into markup can load something with) runs for
  every block a runtime pass draws from its text, whatever any plugin declares, declares nothing, or is switched off; (2) a manifest only narrows:
  it can widen a floor row or add a row, never remove or relax one; (3) the host validates every pattern (compiles,
  reads back as written, `i` or no flag, no repeated group and no back-reference), and the
  regex census must decide each literal. A plugin drawn in the browser (`hydrate: "browser"`, every zip or npm plugin) is not scanned:
  the page's content security policy alone guards its fence text. Each is pinned by `test/unit/core/fence-refs.test.js` with a failing arm. The build writes the rows into
  `lib/core/fence-refs.generated.js`, beside its one reader, because the code door's sanitizer page can load only
  remote-ref.js's require-free siblings; the door, both gallery gates, the image blocker and the linter read it there.
  It replaces the plan's `services.remoteRefs(body)`: a service cannot reach the door page or the Studio's eager
  `remote-ref.js`, and returns nothing for a plugin switched off. In-tree only: the zip door refuses it. Additive: no
  api 1 plugin changes (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.3, §8.8).

- **0.16-draft, a fence's own check (2026-12-05).** §3.3 gains `check` and §4.8 its role, `<name>.check.mjs` exporting
  `check(body, ctx) → Promise<Diagnostic[] | null>`: the plugin's verdict on one of its fences from the library that
  draws it, before the deck draws it. `ctx.draw` reaches the preview's sandboxed draw frame under the plugin's kind. The
  build projects every checking plugin (its `title`, fence names and lazy module) into `lib/plugins/checks.generated.mjs`;
  the Studio's `pluginChecks` runs them and grounds the model under each plugin's `title`, so no Studio code names the
  Mermaid parse (`mermaid-check.ts` and `mermaid-parse.ts` are gone). §3.3 also gains `figure` and §4.9 its role,
  `<name>.figure.mjs` exporting `figure` (`openTag`, `finishRoot`): how the Studio's Webpage export turns a live figure
  into the shape the CLI's bake writes, read through `lib/plugins/figures.generated.mjs`. Mermaid's `hostApi` list is
  empty and gone: the Studio was its last host-tool importer. Both roles are in-tree only: the zip door's contribution
  allowlist includes neither. Additive: no api 1 plugin changes
  (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.3, §3.4, §8.6).
- **0.16-draft, the design voice (2026-12-05).** The host hands every library adapter its type and color as
  `ctx.voice` (lib/plugins/host-voice.js over lib/theme/voice.js): to a pass, `voice(section)` with the section's
  reader open (§4.3); to a bake, `voice(scope)` and `voiceOver(palette, hand, at)`, and `slideAt` gains `family`,
  `venue` and `scale`, where the slide's type sits as the cascade resolves it (§4.5); to a hydrate, the type half (§5.2). A voice holds color roles as `{ink, ground}` pairs the theme contract
  promises, faces read by token, and text roles named by their `--fs-*` role whose px is what the slide's own token
  computes: the role's coefficient at the shape's reference width × `--fs-scale` × the role's venue lift
  (lib/typography/venue-type.js, the table the CSS rules are generated from). It reports one of three states: `resolved`, `pending` (the
  preview's empty string), `missing` (`voice/missing-token`, which replaced the PDF path's `#000000` for what a plugin
  reads through the voice). A bake's `readToken` and `paletteReader` keep their api 1 answer (a string; a gap warned and
  `#000000`). In-tree adapters only read the voice: the ownership gate's
  `adapterReadsVoice` arm counts a library adapter that reads a token, a face or a px size itself. Additive: no api 1
  plugin changes (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §5, §8.7).

- **0.15-draft, a plugin's document assets (2026-12-04).** §3.4 gains `assets: { styles?, fonts?, when, marks }`: the
  `vendor` files a DOCUMENT needs beside the plugin's markup. It adds no file list: `styles` and `fonts` NAME `vendor`
  keys (one `.css` each; a font directory), whose sha256 pins stay the integrity check; `when` takes `payload`'s `used`;
  `marks` are the output classes that say a document holds the plugin (until the host's inline marker, #3666 S6). The
  build stages each beside the runtime at its vendor path less `vendor/` and projects it into
  `lib/plugins/assets.generated.mjs`; every browser surface reads it through `lib/plugins/plugin-assets.mjs`, so no page
  threads a plugin's stylesheet URL (the math plugin's `katexUrl` is gone). In-tree only: the zip door refuses it with
  `payload` and `vendor`. Additive: no api 1 plugin changes
  (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.2, §8.5).

- **0.14-draft, what the Studio shows (2026-12-04).** §3.3: a fence may declare `label`, `editor` (`layout`, `note`) and
  `insert` (`order`, `hint`, `icon`, `starter`, `layout`), and an inline kind `label` and `insert` (`order`, `hint`,
  `icon`). They are what the Studio's Insert menu, its Compose language picker and the chat's figures show, read from
  `lib/plugins/studio.generated.mjs` rather than from lists that name each plugin
  (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.1). `icon` names a drawn shape, never
  a typed glyph; a layout must name a component; an `insert` needs a `label`. In-tree only: the zip door refuses a fence
  that carries one (`lib/core/code-shape.mjs`). Additive: no api 1 plugin changes. LPM stays a 0.x draft, outside 1.0
  (the owner, 2026-12-04).

- **0.13-draft, the source hook (2026-11-10).** §3.3 gains `source`: an embedded, in-tree plugin's pure transform of the
  deck at engine entry, before admission, keeping every line where it was, with its tools handed in through `ctx`. It is
  what lets the `meta` plugin compile slide-metadata records (`<!-- {layout=cards} -->`) to the engine's internal
  comment before anything else reads the deck (design note 2026-10-17-meta-record.md §5.0, §5.1). Additive under
  `api: 1`; a zip plugin's contribution allowlist does not include it, so plugin consent is unchanged.

- **0.12-draft, a versioned consent text (2026-11-09).** §10's consent digest is over a text with a
  version (`lib/core/code-shape.mjs` `CONSENT_VERSION`, `CONSENT_ACCEPTED`). Version 1 is the text
  as it shipped, byte for byte; both doors accept an approval held under any accepted version, kept
  pins included, so a later format change does not void approvals users hold. An approval covers
  what its own version pinned: a later version that pins more protects an older approval only once
  the older version leaves `CONSENT_ACCEPTED`.
- **0.12-draft, what `fields` holds (2026-11-09).** §3.3.1 documents the value a zip inline kind
  is handed per field type under `api: 1`, pins it with a test across both doors' readers (both
  take `compileSlot` from Segno since #3038), records that a `{> …}` record is a description no
  slot takes, names the two changes #2686's reader still plans, and states the rule a reader
  change keeps from the freeze on. The zip half of `inline` stays provisional until that reader
  lands.
- **0.11-draft, the address rule (2026-11-09).** §10 states the rule every channel shares: an address the viewer
  loads or scans comes only from the author's own content, never from inside `[data-lattice-plugin]`. Three things
  hold it: the readers (`checkSlideTextAddressReaders`), the box (the door refuses a list item outside its own list),
  and the door's addresses. The door no longer keeps a plugin off the slides a shipped pass rebuilds
  (`lib/transformers/rebuilt-classes.js` is deleted): its fences draw on every slide, and its spans wherever the layout
  keeps them as markup. No field changes; still `api: 1`.
- **0.10-draft, the contract as it stands (2026-11-02).** No field changes meaning; the text catches up
  with the Hollywood contract (`engineering/decisions/2026-11-01-plugin-contract-hollywood.md` §9),
  still `api: 1`. §2 lists every role file (`inline`, `services`, `lint`, `page`, the three `draw`
  files, `styles.generated.css`, `data` and `vocab` tables) and `kinds/`, and says what a plugin may
  import: its folder, the workspace libraries and the plugins it `requires` (`lib/plugin-kit/` is
  deleted). §3 documents `draw`, `hostApi`, `scansAhead`, a fence's `placeholder`, the embedded
  inline forms, and `codeRenderer`, `services`, `lint`, `providers`, `registers` and `data`; a plugin
  reports through `ctx.report`. §4.2 and §5.1: a renderer is `(token, ctx)`, handed a frozen token
  view and no `env`, and §5.1 lists the whole ctx. §4.3 and §4.5 add the pass's and the bake's host
  members (`runPage`, `slideAt`, `fonts`, the motion tagger). §4.7 describes the dispatch. §7 and
  §10 list the checks and in-tree-only fields the code already enforced.
- **0.9-draft, the `draw` section (2026-10-21).** §3 gains an optional, in-tree-only `draw` object
  (`frame`, `host`, `shim`) with the role files `<name>.draw-frame.js`, `<name>.draw-host.mjs` and
  `<name>.draw-shim.mjs`. A plugin that declares it is drawn by the previews in a sandboxed frame;
  nothing outside the plugin names it. Additive (no api bump). See
  `engineering/decisions/2026-10-19-first-party-plugins-in-the-sandbox.md` §3.x.
- **0.8-draft, `returns` (2026-10-19).** §3.3 gains `returns`, and §4.2 lets a sandboxed
  renderer return `{ html, data }`: values the host checks against their declared fields and
  writes on the slide's `<section>`. Open to zip and npm plugins (§10). Additive: a plugin that
  declares none returns a string as before, and its consent digest is unchanged.
- **0.7-draft, the `meta` data provider (2026-10-18).** §3.3 gains `meta`: the slide-metadata
  vocabulary as manifest data, always on, in-tree only, additive (no api bump). The first user is
  `lib/plugins/meta/`, which replaces five hand-kept lists of comment-directive keys.
- **0.6-draft, the plugin's icon (2026-10-15).** §3.1 gains an optional `icon`: path data
  tagged by ink, drawn by the host (`lib/plugins/plugin-icon.mjs`) in the theme's colors. Data
  rather than an SVG file, so it travels on every channel (§10), a zip included, with nothing
  to sanitize. The website's Plugins hub is its only reader so far; no Studio or zip-channel
  surface draws it yet.
- **0.6-draft, inline kinds and the `@name{…}` form (2026-10-14).** §3.3 gains `inline`: every
  inline kind is called `@name{…}`, an in-tree kind keeps its one-character `sigil` as an alias,
  and a zip plugin may declare kinds that its one renderer draws through the code-package door
  (§10), handed `{ type, kind, text, record, fields, id }`; a fence's input gains `type: "fence"`.
  The zip half of `inline` is PROVISIONAL: it is outside LPM 1.0's freeze until the record reader it
  hands `fields` from settles (2026-10-14-plugin-inline-door.md §10).
- **0.5-draft, the Marp bundle refuses author markup (2026-10-07).** §3.2.1's refusal reaches the
  one render the engine does not do: the Export-to-Marp producer refuses forged markers and an
  off plugin's raw drawn fence in the deck's source, directives included, and the bundled runtime
  marks an off fence by substring, as its pass reads it.
- **0.5-draft, every library owned (2026-10-07).** `vendor` (§3.4): the libraries a plugin needs
  that are not its browser payload get the same owned, pinned, hashed copy, and a copy may be a
  directory. function-plot vendors its payload; the math plugin owns KaTeX (library, stylesheet,
  fonts); Mermaid owns its bake's ZenUML and mermaid-cli render page. No surface reads a plugin
  library from `node_modules`.
- **0.5-draft, vendored payloads (2026-10-06).** `payload.vendored` (§3.4) and the in-tree
  `vendor/` folder (§2): a plugin owns a committed copy of its library, checked by SHA-256, and
  every surface reads it. Mermaid's is the first; its repo-root copy is retired.
- **0.5-draft, author raw HTML (2026-10-06).** The host's figure marker names in an author's raw
  HTML are renamed, and an unadmitted drawn fence's `language-<fence>` class in raw HTML is defanged
  (§3.2.1). The Playground page's own lint follows the deck's admission, as the Studio's does.
- **0.5-draft, the dispatch role (2026-10-06).** `<name>.dispatch.js` (§2, §3.3): a plugin that
  offers an extension point ships the module that calls its fillers, and only such a plugin ships
  one. In-tree only, and a build check rather than a host contract: the host loads no role module
  by this name, and api 1 fixes none of its exports. The chart family's section dispatch and chart frame moved into it, and the chart frame's
  stylesheet became the family's `styles` contribution. *(0.10: the chart frame moved back to the host, `lib/transformers/chart-frame.js`; the dispatch keeps the kind table and `run`, §4.7.)*
- **0.5-draft, admission on Export-to-Marp and the Studio's readers (2026-10-05).** An exported
  Marp bundle carries `pluginsOff` and its runtime marks from it (§3.2.1); the Studio's lint and
  slide mapping parse under the deck's admission.
- **0.5-draft, extension points (2026-10-05).** `contributes.extensionPoints` (§3.3): a slot a
  plugin offers and components fill. The chart family offers `kernel`, filled by every chart in the
  `chart` bucket; filling a slot is requiring the plugin (§3.2.1), and a switched-off slot plugin
  marks each filler's section `data-lattice-off`.
- **0.5-draft, `shared/` (2026-10-05).** An essential or embedded plugin may carry an in-tree-only `shared/`
  folder of modules (§2); Mermaid's five shared kernels moved there from `lib/integrations/mermaid/`.
- **0.5-draft, admission on the browser half (2026-10-05).** `data-lattice-off="<plugin>"` (§3.2.1,
  §6): the engine's marker on an unadmitted plugin's code fence, which every pass and probe skips.
  The same marker on inline code left literal because a plugin is not admitted (`^{…}`, and an
  icon-only pill, with icons not loaded).
  The CLI's boundary parser follows the run's admission. A host may now narrow the default set.
- **0.5-draft, phase D's last consumers (2026-10-05).** `render.figureClasses` and the host's
  figure marker `data-lattice-figure="<name>"` (§3.4): what an export, a capture or a layout
  selects to find a drawn figure on any surface, so none names a plugin's output class.
- **0.5-draft (2026-10-05).** Explicit loading (§3.2.1): a plugin is admitted by the host's
  default set, the deck's `plugins:` import list, or a component that requires it — never by the
  usage probe, which now decides only when a payload loads and a bake runs.
- **0.4-draft (2026-10-04).** Phase D's browser half, finished: `render.exec.hydrate: "runtime"` is
  gone, and `"pass"` replaces it — Mermaid's diagram pass is the plugin's own `hydrate.js`
  (`createPass`, §4.3), which the runtime drives through the registry. A `highlight` contribution
  (§4.6) and Mermaid's `styles`: the plugin owns its grammar and its stylesheet. The bake context's
  services are a closed, generic list (`diagramTheme` is gone; `paletteReader` is
  new), and `state.rebake` is the generic re-bake hook (§4.5).
- **0.3-draft (2026-09-29).** Phase D's browser half: a runtime-drawn plugin may declare a
  `payload` (Mermaid's library, `npm:mermaid/dist/mermaid.min.js`), which the host loads for the
  runtime's pass (`ensureLibrary`); a figure drawn from its own code block carries the settle
  protocol's markup on its `<pre>` (§6), and a release keeps its content.
- **0.2-draft (2026-09-28).** Phase D: `bake` and `render.exec.bake: "subprocess"`, a fence
  `as: "code"`, and `render.exec.hydrate: "runtime"`. `mermaid` stops being a host-reserved fence
  name and becomes the mermaid plugin's. Essential plugins: `math`, `function-plot`, `anima`,
  `mermaid`.
- **0.1-draft (2026-09-27).** First draft: `syntax`, `fences`, `hydrate`, `styles` and
  `diagnostics`; `payload`, `tokens`, `render.surfaces`; the settle protocol. Essential plugins:
  `math`, `function-plot`, `anima`.
