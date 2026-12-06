# LPM — the Lattice Plugin Model — spec 1.0

<!-- spec-parts
schema: lib/plugins/plugin.schema.json
reference: lib/plugins/ lib/packages/ lib/core/code-shape.mjs
tests: spec/conformance/plugin/ tools/plugin-conformance.js test/unit/spec/plugin-conformance.test.js test/unit/plugins/conformance.test.js
-->

**Version:** 1.0 · **Status:** Draft, for the owner's ratification at Lattice 1.0 · **Date:** 2026-12-06 · **Owner:** @saden1 ·
**Host API:** `api: 1` · **License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its shared test cases)

A **plugin** teaches Lattice something that works on any slide: a fenced block (` ```gantt `), an inline kind
(`` `@stamp{…}` ``), the code that draws it and the CSS that paints it. It is one folder, or one bundle, with a
manifest. This spec is the contract between a plugin and the **host** that runs it: what a plugin can declare, what
the host hands it, what the host refuses, and what each side can rely on.

This spec follows the rules in [How the Lattice specs version and extend](./EXTENDING-1.0.md): a closed core,
profiles a reader opts into, and a version rule. It does not repeat them.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

---

## 1. Parties and profiles

| Party | What it is |
|---|---|
| **plugin** | a folder (built-in, or added from a zip) or a bundle (from npm) with a manifest |
| **host** | the program that reads plugins and renders decks with them: the engine, the command line, the Studio |
| **door** | the part of a host that admits a plugin from outside the host's own tree, through one of the channels in §10 |

| Profile | What it covers | Who needs it |
|---|---|---|
| **Core** | the package (§2), the manifest (§3), loading (§4), styles, diagnostics and the icon (§5), failure (§8) | every host and every plugin |
| **Sandboxed** | a plugin's code run in a sandbox: its fence, its inline kinds, the values it returns, and the consent that pins it (§6), on the zip and npm channels (§10) | a host that admits a plugin from outside its tree, and every such plugin |
| **Built-in** | the contributions only a plugin that ships inside the host can make: parser rules, a browser half, a command-line bake, services, lint rules and the rest (§7) | a host's own plugins |

A plugin that arrives on the zip or npm channel uses the Core and Sandboxed profiles. A host MUST refuse such a plugin
when it declares anything from the Built-in profile (§10). A host that admits no outside plugin MAY implement Core and
Built-in alone.

**`api: 1` freezes Core and Sandboxed.** Every field, refusal, input and returned shape §2 to §6, §8 and §10 state keeps its
name and meaning for the life of `api: 1`. A later minor of this spec MAY add a construct (EXTENDING §7); it MUST NOT
rename, remove or change one. A change that would is `api: 2`.

**The Built-in profile is the host's own.** Only plugins that ship inside a host use it, so it changes with the host and
`api` does not version it. §7 states it as it stands in this version, so a host's own plugins and their reviewers have
one place to read it; a host MAY add, rename or remove a Built-in member in any release, and MUST update §7 when it
does.

## 2. The package

A plugin is a folder named for the plugin. Every file in it starts with the plugin's name:

```
<name>/
  <name>.manifest.json   REQUIRED   the declaration (§3)
  <name>.docs.md         REQUIRED   what an author reads
  <name>.fixtures.md     REQUIRED   for a built-in plugin: its conformance cases (§9)
  <name>.render.js       optional   the renderers (§6.1 sandboxed, §7.2 built-in)
  <name>.styles.css      optional   token-only CSS (§5.1)
```

A built-in plugin MAY carry the further role files §7 names, each present exactly when its contribution is declared.

- `<name>` MUST match `^[a-z][a-z0-9-]*$` and equal the folder name and the manifest's `name`.
- A host MUST reject a file whose role this spec does not name, except a file a build tool writes for a built-in
  plugin, named `<name>.<role>.generated.<ext>`. So is a subfolder, except the three a built-in plugin MAY
  carry: `shared/` (modules its own role files import), `vendor/` (third-party copies it declares, §7.8) and `kinds/`
  (whole component packages it owns, §7.11). A host MUST NOT read a folder whose name starts with `_` or `.`.
- Every role file a plugin carries MUST be declared in its manifest, and every declared contribution MUST have its
  role file. A host MUST check both directions.
- **What a plugin imports.** A role file MUST import only from its own folder, the host's published workspace libraries
  (`@laticent/*`), and the plugins its manifest `requires`. Everything else reaches it through a `ctx` (§7.1). A
  sandboxed renderer MUST import nothing at all (§6.1).
- An npm plugin is one bundle file, not a folder; its manifest is its entry in the project's plugin list (§10.3).

## 3. The manifest

The manifest is JSON, validated by the schema [`plugin.schema.json`](../lib/plugins/plugin.schema.json). The schema
is closed at every level: a host MUST reject a manifest with a field the schema does not define. (This is a stricter rule than EXTENDING §5, which
governs documents; a manifest is a declaration of code, and an unknown field there is a misspelling or a contribution
the host cannot honor.)

### 3.1 Identity

| Field | Required | Value |
|---|---|---|
| `type` | yes | `"plugin"` |
| `format` | yes | `1`, the manifest format |
| `name` | yes | the plugin's identity (§2) |
| `api` | yes | `1`, the host API the plugin is written for (§1). A host MUST refuse a value it does not implement |
| `title`, `description` | yes | one line each, for people |
| `contributes` | yes | what the plugin adds (§5, §6, §7), at least one contribution |
| `icon` | no | the plugin's mark, as data (§5.3) |
| `requires`, `optional` | no | dependencies (§3.2) |
| `embedded` | no | Built-in only (§3.3) |
| `render` | for code | how the plugin renders (§3.4) |
| `tokens` | with styles | every design token its `styles.css` reads (§5.1) |
| `payload`, `vendor`, `assets`, `live`, `draw`, `remoteRefs`, `hostApi` | no | Built-in only (§7) |

### 3.2 Dependencies

| Field | Value |
|---|---|
| `requires` | names of plugins this one cannot load without |
| `optional` | names of plugins this one uses when present, and MUST work without |

A host MUST refuse a plugin that requires one that is not installed, requires itself, lists one name in both fields,
or sits on a dependency cycle, naming the plugin. `api: 1` checks names, presence and cycles, not versions. Turning a
plugin off turns off every plugin that `requires` it.

A host MUST order plugins topologically, ties broken by name. The order decides the order in which parser rules are
installed, stylesheets are joined and browser halves run, and nothing else.

### 3.3 Classes

A plugin belongs to one of three classes, named for what an author can do with it:

| Class | Shown to an author as | Rule |
|---|---|---|
| **embedded** | Always on | `"embedded": true`. Built-in only. Part of how the host reads every slide: admitted on every render, before any other, whatever the default set, the deck or a switch says (§4). It MAY require only embedded plugins |
| **essential** | Comes with Lattice | ships with the host and is in its default set (§4); a host or a deck MAY narrow it |
| **external** | From *author* | every other plugin; admitted only by an explicit act (§4) |

An embedded or essential plugin's name is reserved. A door MUST NOT admit a plugin from outside the tree under a reserved
name: it MUST refuse the plugin, or admit it under a name that is not reserved (`<name>-custom`) and say so.

### 3.4 Rendering

| Field | Value |
|---|---|
| `render.parity` | `equivalent` (every surface emits the same result) or `progressive` (a static surface emits a placeholder that a browser completes) |
| `render.degradesTo` | what the host shows when a renderer throws or returns no string: `source`, `code-block` or `hidden` (§8) |
| `render.exec` | Built-in only: where a browser half and a bake run (§7.3, §7.4) |
| `render.figureClasses` | Built-in only: the classes of the container the plugin draws a figure into (§7.3) |
| `render.surfaces` | Built-in only: what each of the host's surfaces emits (§7.3) |

## 4. Loading

A host MUST admit a plugin by one of four routes, and by nothing else:

| Route | Source |
|---|---|
| **embedded** | every embedded plugin (§3.3), first, on every render |
| **default** | the host's default set: every essential plugin, unless the host narrows the set |
| **listed** | the deck's front-matter list: `plugins: [math, gantt]` |
| **component** | a slide class the deck uses whose component declares `plugins.requires`, or fills the plugin's extension point (§7.11) |

- An admitted plugin admits what it `requires`, transitively. `optional` admits nothing.
- The list only adds. Listing a default plugin changes nothing, and there is no removal syntax. A listed name no
  plugin has is reported (`plugin/unknown-plugin`) and ignored.
- A host's own switch turns a plugin off whatever admitted it, with every plugin that requires it. A deck cannot
  override it. A host MUST NOT turn off an embedded plugin; it ignores such a request.
- **Using a plugin's syntax admits nothing.** A deck that writes a plugin's fence or kind without admitting the plugin
  gets the author's text as code, and the host reports `plugin/used-not-loaded`.
- **Admission is deck-wide.** A host that renders one slide alone decides admission on the whole deck, so a slide
  renders the same in a preview and in an export.

### 4.1 The off marker

A plugin's fence that is not admitted renders as the code block any unknown fence becomes. The engine marks it, and
only then: `<pre data-lattice-off="<plugin>">`. A span the engine leaves as literal code only because its plugin is not
admitted is marked the same way: `<code data-lattice-off="<plugin>">`. A render in which every plugin is admitted
carries no marker.

Nothing MAY draw, tag, wait on or hide an element that carries `data-lattice-off`. It is the author's code for good.
Every surface that shows the engine's render honors the marker with no setting of its own.

### 4.2 An author cannot speak the host's channel

The host's markers are `data-lattice-hydrate`, `data-lattice-config`, `data-lattice-settle`, `data-lattice-final`,
`data-lattice-off` and `data-lattice-held` (§7.5), and the media markers `data-lattice-media`, `data-lattice-media-url`,
`data-lattice-poster`, `data-lattice-title` and `data-lattice-description`. Before any rule adds markup, the engine renames each of them in every piece of
raw HTML the author wrote, to `data-author-lattice-…`, so a deck cannot forge a pending figure or mark a fence off. When
a plugin that draws a fence is not admitted, the engine also renames an author-written `language-<fence>` class to
`language-off-<fence>`. Every other `data-lattice-*` attribute is author vocabulary, and the engine MUST keep it.

## 5. Core contributions

### 5.1 Styles

`"styles": true` declares `<name>.styles.css`. The manifest's `tokens` MUST list exactly the design tokens the sheet
reads with `var(--…)`.

The sheet is token-only: every color is a `var(--token)`, with no color literal. It MUST NOT space with `margin` (a
bare `margin: 0` reset is allowed), MUST NOT open an `@layer`, and MUST NOT write a typed glyph (`content: "→"`). Type
sizes SHOULD use the host's `--fs-*` roles.

A host MUST scope a sandboxed plugin's sheet to the plugin: it rewrites every selector behind the plugin's root,
`[data-lattice-plugin="<name>"]`, in every preview and export. Such a sheet MAY hold style rules and `@media` and
`@supports` blocks of style rules, not nested in one another. A door MUST refuse a sandboxed plugin's sheet when it:

- is longer than 200,000 characters;
- has an unbalanced brace, a rule nested in a declaration block, `&`, a selector that starts with a combinator, a nested
  `@media` or `@supports`, or any other at-rule;
- names an address: a `url()` or `image-set()` that is not a `data:` URL or a `#fragment`, including one spelled
  through an escape or a custom property. The sheet is not pinned by consent (§6.5), so it MUST NOT be a way to load
  anything.

A built-in plugin's sheet is joined into the host's stylesheet in plugin order.

### 5.2 Diagnostics

`{ "<name>/<id>": "message" }`: every finding ID reported on the plugin's behalf. Every ID MUST be in the plugin's own
`<name>/` namespace. A plugin reports through its `ctx` (§7.1); the host MUST refuse an ID the manifest does not declare.
The host itself reports `<name>/deprecated-alias` when a deprecated fence alias is used (§7.2). Findings follow the
[Diagnostic Protocol](./diagnostics.md).

### 5.3 The icon

The plugin's mark, as data: `{ "viewBox": "0 0 W H", "paths": [{ "ink", "d", "width"? }] }` and no other key.

- `W` and `H` are whole numbers, 1 to 9999. There are 1 to 24 paths.
- `ink` is `line` (stroked in the heading ink), `accent` (stroked in the accent color) or `fill` (filled with the
  accent color).
- `d` is SVG path data and nothing else: 2 to 2000 characters of path commands and plain numbers, with no exponent.
- `width` is a stroke width, 0.5 to 16; the default is 6.

The host MUST draw the mark itself and color each ink from the active theme, so a mark carries no color, element, script or style
of its own and keeps its contrast on every palette. A plugin with no icon is shown by its name.

## 6. The Sandboxed profile

A sandboxed plugin's code never runs in the host's process or on the viewer's page. The host MUST run it in a sandbox,
hand it data, take back text, and sanitize that text before any of it reaches a slide. The plugin never writes onto
the page.

### 6.1 The renderer

`<name>.render.js` is one ES module with one default export, written last as `export { render as default };`. It MUST
be self-contained: no `import`, no `export … from`, no `import()`, no `import.meta`, no `require`, no `importScripts`. A
door MUST refuse a renderer that:

- is not in this shape, or does not parse as a module;
- holds `<!--`, or `-->` first on a line, outside a string or comment (a script and a module read these differently);
- holds a lone UTF-16 surrogate (two different files could then share a consent digest);
- is longer than 1,000,000 characters.

The host MUST call `render(input)` and take back a string, or `{ html, data }` (§6.4). The input is plain data:

| Called for | `input` |
|---|---|
| a fence | `{ body, id }`: the fence's text, and an id unique in the render |
| an inline kind | `{ type: "inline", kind, text, record, fields, id }`: the kind's name, the span's text, its record as written, the fields the host read from it (§6.3), and an id |

The sandbox a host runs the renderer in MUST hold, at least:

- **no network**: no fetch, socket, worker, import, font load or cache, from the renderer or anything it creates;
- **no storage** the renderer can keep between calls or share with another plugin;
- **no new code**: no `eval`, no `Function`, no realm;
- **an opaque origin**, so the renderer reaches no page, cookie or credential of the host's.

A renderer MUST NOT keep state between calls; the host MAY reuse or discard its sandbox at any time.

**What the host keeps of the output.** The host MUST sanitize every output with its slide sanitizer, and then keep:

- a class only if the slide already carried it, or it is in the plugin's own namespace (`lp-<name>` or
  `lp-<name>-…`), and does not contain a part the host's runtime matches by substring (`language-…`);
- an `id` only if the slide already carried it, or it is in the plugin's own namespace: `url(#id)` and `href="#id"`
  reach the first element with that id anywhere in the deck;
- a host marker (§4.2) or other `data-lattice-*` attribute only if the slide already carried it, with that value;
- no `srcdoc`;
- an address only under §10.1.

### 6.2 Fences

`contributes.fences` declares at most one fence for a sandboxed plugin, in the shape of §7.2 with `body` and nothing
the Built-in profile adds: `{ "<fence>": { "body": "text" } }`. The fence name MUST match `^[a-z][a-z0-9-]*$`. A door MUST refuse a fence name that a built-in plugin owns, or one that is a code language the
host highlights (it would take over every code block in that language).

The host MUST find the fence as the code block the engine rendered for it, call the renderer with its text, sanitize the
output with the host's slide sanitizer, and put it, inside the plugin's root element, where the block was. A fence the
renderer does not draw keeps the author's code block, with a visible note saying why.

### 6.3 Inline kinds

`contributes.inline` declares the kinds the renderer draws: `{ "<kind>": { slot?, placeholder?: { size }, title? } }`.
An author calls one as `` `@<kind>{…}` ``. A sandboxed kind MUST NOT declare a one-character alias. A door MUST refuse a
kind that the host draws itself.

**`slot`** is a [Segno](./SEGNO-1.0.md) slot spec: the shape the host reads each span's record with. A door MUST
compile it once, when the plugin is added, and refuse one that does not compile. It is bounded: at most 20,000
characters as JSON, 1,000 names and values, 6 levels deep, 32 parameters and 8 sigils, each sigil one character.

**`fields`** is what the host's record reader reads the span's record to, through a JSON round trip: plain data,
holding only the slot's declared field names. A kind with no `slot` is handed `fields: null`. A span whose record does
not read is not drawn. Each declared field holds:

| Field type | `fields` holds | Example |
|---|---|---|
| `text` | the text with its ends trimmed of spaces and no-break spaces; inner spacing kept | `{Big  deal , 3}` → `"Big  deal"` |
| `number` | `{ value, signed, unit }`: the number with its magnitude (`K` `M` `B` `T`) applied; whether the author wrote a sign or parentheses (`(5)` is −5, signed); and the unit, which is `"%"`, `"‰"`, one to six ASCII letters (`"kg"`, `"x"`, `"bp"`), a currency sign written after the number (`5€` → `"€"`), or `""`. A currency sign written before the number is dropped (`€5` → `""`) | `12K` → `{ "value": 12000, "signed": false, "unit": "" }` |
| `time` | `{ kind: "date", day }` (days since 1970-01-01), `{ kind: "q", year, idx }` (a quarter, `idx` 0 to 3) or `{ kind: "m", year, idx }` (a month, `idx` 0 to 11); `year` is `null` when the author wrote none (`Q3`, `Jan`) | `2026 Q1` → `{ "kind": "q", "year": 2026, "idx": 0 }` |
| `id` | the id without its `#` | `#ana` → `"ana"` |
| `oneOf` | the canonical value, whichever alias was typed | `warm` → `"hot"` |
| `flag` | `true` when present | `done` → `true` |
| `indexed` | the index, a whole number | `c3` → `3` |
| `list` | an array of the item type's values | `[a, b]` → `["a", "b"]` |
| `range` | `{ from, to }`, each end in its item type's shape | `2026 Q1..2026 Q3` → `{ "from": {…}, "to": {…} }` |
| `record` | an object of its own fields, by these same rules | `{4}` → `{ "x": { "value": 4, … } }` |

`named: true` on a type changes how a field can be written, not its value. An optional field the author left out is
absent, never `null`. A record that opens with `>` (`@kind{> a note}`) is a Segno description, which no slot takes, so
the span does not read.

**`fields` is outside the `api: 1` freeze.** The record reader behind it has two planned changes to what a span reads
to: a dot-grouped number (`1.234.567`) stops reading, and a thin space joins the spaces a text's ends are trimmed of.
Until both land, a host MAY change what a span reads to, and MUST list each change in its release notes. From the
version of this spec that brings `fields` into the freeze, a span that reads MUST keep the `fields` it reads to; a later
reader MAY only make a span that did not read, read.

The renderer's output for a kind MUST be phrasing content: no block element, no `<a>`, no `<code>`. The host MUST strip
bidi controls and any style that moves the output out of its line.

### 6.4 Returned values

`contributes.returns` declares values a renderer MAY hand back besides its drawing:
`{ "fields": { "<field>": { type, values?, min?, max? } } }`.

| `type` | A value is | Bounds |
|---|---|---|
| `word` | one of `values` | `values`: 1 to 64 words, each `^[a-z0-9][a-z0-9-]{0,31}$` |
| `number` | a number | inside `min` and `max` |
| `flag` | `true` or `false` | — |
| `text` | plain text, control and bidi characters removed, no markup | `max`, a whole number from 1 to 256; default 256 |
| `markdown` | paragraphs, emphasis, strikethrough, lists, tables, headings, quotes, rules and code; no HTML, link, image or fence | `max`, a whole number from 1 to 2,000; default 2,000 |

There are at most 16 fields, each named `^[a-z][a-z0-9-]{0,31}$`, with no `--` and no trailing hyphen. There is no URL
type and no CSS-valued type.

A renderer that declares `returns` MAY return `{ html, data }`, where `data` is an object of declared fields. The host,
never the plugin, MUST write each value on the slide's own `<section>` as `data-returned-<plugin>--<field>`, and fill
`${field}` in the drawing's visible text (it MUST NOT fill one inside a tag, a comment, `<style>` or `<script>`; a `markdown` value as
the host's own sanitized markup). A value its field does not admit, or a name the manifest does not declare, MUST turn the
plugin off for the whole render: its blocks keep their source with a note, and the host tells the user why.

### 6.5 Consent

A sandboxed plugin runs only after the user approves it. The approval is pinned to the **consent text**: what decides
what the plugin's code can do. Under consent version 1 the text is, joined with no separator:

1. `lattice-plugin-fence:<n>:<fence>`, where `<fence>` is the declared fence (empty when there is none);
2. when the plugin declares inline kinds, `\0lattice-plugin-inline:` followed by one item per kind, joined by `,`. Each
   item is `<n>:<kind>:<m>:<slot>`, where `<slot>` is the kind's slot as canonical JSON, or empty when it has none. The
   items are sorted as whole strings, by UTF-16 code unit (so `10:…` sorts before `2:…`);
3. when the plugin declares returns, `\0lattice-plugin-returns:<n>:<fields>`, where `<fields>` is canonical JSON of an
   array with one object per declared field, sorted by field name: `{ name, type }`, plus `values` for a `word` field,
   `min` and `max` when declared for a `number` field, and `max` for a `text` or `markdown` field, its default filled
   in (§6.4);
4. `\0` followed by the renderer's file.

`\0` is the character U+0000. Every `<n>` and `<m>` is the length of the text after it, in UTF-16 code units.
**Canonical JSON** is JSON with every object's keys sorted by UTF-16 code unit, no white space, and strings and numbers
written as ECMAScript's `JSON.stringify` writes them.

The approval is the SHA-256, in lowercase hex, of parts 1 to 3 and the `\0` that opens part 4, encoded as UTF-8,
followed by the renderer file's bytes exactly as stored (never decoded and re-encoded, which would drop a byte-order mark
or change an invalid byte). The
shared cases include digests a host MUST reproduce (§9). A changed renderer, fence, kind, slot or return field
asks again. The stylesheet is not pinned: it is data, and the host scopes it (§5.1). A door that adds a later consent
version MUST keep accepting every approval made under an earlier version it lists, so a format change does not revoke
approvals users already hold. An approval made under version N covers a plugin only if the plugin declares nothing that
version N does not pin: a plugin that declares a construct a later version added asks again.

An approval names the sandbox the host could run the plugin in. A host MUST refuse an approval made under a stronger
sandbox than the one it can run now.

## 7. The Built-in profile

The contributions below run code with more reach than a sandbox allows: in the host's parser, on the viewer's page, or in
the command line's own process. Only a plugin that ships inside the host MAY declare one. A door MUST refuse each of
them from a plugin on the zip or npm channel.

This profile is the host's own (§1): `api` does not version it, and it records the host as it stands in this version
of the spec.

### 7.1 The host API: `ctx`

**A plugin is called; it does not call in.** Everything a role module needs arrives in a `ctx`. The in-process, renderer and bake
`ctx` are frozen; a plugin MUST NOT change a browser half's `ctx`. No `ctx` carries a live host object: no parser instance, no token array, no parser environment. Inline kinds, services and lint
rules are factories of the `ctx` (`(ctx) => …`), which the host calls once for each set of plugins that is turned off.

Every in-process point gets these members:

| Member | What it is |
|---|---|
| `name` | the plugin's name |
| `service(plugin, name)` | another plugin's service (§7.9), built with that plugin's own `ctx`; `null` when that plugin is off, or is not one this plugin `requires` or lists as `optional` |
| `data()`, `dataPending()` | this plugin's data (§7.9), or `null` while it has not arrived; whether it can still arrive on this surface |
| `vocabulary` | the engine's vocabularies, as frozen data: `checks` (statuses, markers, labels) and `slots` (the core record shapes) |
| `marks` | the host's status marks: `read('[x]')`, `html('[x]')`, `element(doc, '[x]')` |
| `provider(url)` | the host's matcher over the media providers this plugin declared (§7.9): `{ key, label, id, url, oembedUrl }` or `null` |
| `webOrigin(url)`, `fenceStep`, `media`, `pictures`, `meta` | the host's shared readers: a web address's origin, the fence scan, the media figure, the placed picture and the slide-metadata class line |

A renderer's `ctx` adds the render's members. Each reads the render in progress:

| Member | What it is |
|---|---|
| `options` | this plugin's install options, frozen |
| `family` | the deck's box family: `wide`, `square`, `tall` or `strip` |
| `encodeConfig(text)` | a text packed for an attribute (base64 of UTF-8) |
| `hydrateAttrs(text)` | the placeholder attributes (§7.5) |
| `report(id, detail)` | report a finding the manifest declares (§5.2); an undeclared ID throws |
| `deck.frontMatter(key)` | the deck's top-level front-matter value, or `null` |
| `deck.plainFences()` | the fence names sandboxed plugins own in this render, or `null` |
| `scratch()` | this plugin's object for this render, for a memo that is not to outlive it |
| `wall(lib)` | the host's walled copy of a library this plugin vendors, or `null` |

### 7.2 Parser rules and renderers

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
fence MAY also declare what the host's editors show: `label` (what it draws, in a word), `editor: { layout?, note? }`
(the layout a source editor suggests, and one line under its picker) and `insert: { order, hint, icon, starter,
layout? }` (an Insert entry: its place, one line, a drawn icon's name, the body a new fence starts with, and the
layout of a slide made for the figure alone). A layout names a component.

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

### 7.3 The browser half

**`hydrate`** (`{ budgetMs? }`, an integer 100 to 30000, default 4000) declares `<name>.hydrate.js`. `render.exec.hydrate`
says its shape:

- **`browser`**: CommonJS exporting `hydrate(el, ctx)`. It runs on every browser surface from one source, so it MUST
  be self-contained: no `require`, no `import`, and nothing in the module outside the function but its export.
  Returning normally, or resolving a returned promise, settles the element `rendered` (§7.5). On a failure it SHOULD
  show the reason on the slide and settle `error`. It MUST emit markup the slide sanitizer allows. A `<canvas>` loses
  its pixels when a page is cloned; a plugin that needs one also needs a bake (§7.4).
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
| `settle(el, state)` | report a state (§7.5); a plugin reports `error` |
| `token(el, name)` | a design token's computed value on that element |
| `voice` | the type sizes of the placeholder's slide: `type.<role>.px` for `label`, `title`, `key` and `value`, and `slidePx`; `null` where the host has none |
| `draw(job)`, `drawInto(target, job)` | only where the page offers a sandboxed draw frame (§7.10): send a figure out to be drawn, and get back markup the host has sanitized; `drawInto` is the one place that markup is written |

A pass's `ctx` carries `name`, `fences`, `diagramLook(input)`, `voice(section)` (with `read`, `raw`, `face`, `type`,
`state` and `close()`, which the pass MUST call), `isPlayerBake()`, `scopeKey`, `win`, `ownScript`, `host()` (with
`ensureLibrary`), `schedule()` and `runAll({ force })`.

**`render.surfaces`** says what each of the host's surfaces emits, keyed `engine`, `preview`, `pdf`, `player` and
`marp`: `placeholder`, `figure`, `figure-baked`, `source` or `none`.

**`render.figureClasses`** names the plugin's own classes for the container it draws a figure into. The plugin MUST also
write `data-lattice-figure="<name>"` on that container; everything outside the plugin selects `[data-lattice-figure]`,
never the plugin's classes.

### 7.4 The bake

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
the export, naming the plugin (§8).

### 7.5 The settle protocol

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

### 7.6 Checks and baked figures

**`check`** (`true`) declares `<name>.check.mjs`, exporting `check(body, ctx) → Promise<Diagnostic[] | null>`: the
plugin's verdict on one of its fences, from the library that draws it. `ctx.draw(job)` sends the job to the sandboxed
draw frame, or is `null`. `[]` means checked and clean; `null` means no answer, and MUST NOT be read as clean. Each
diagnostic is `{ id, message }`, `id` in the plugin's namespace. The message is untrusted text. A host MAY give the
answers to a writing assistant as grounding; it MUST NOT treat them as lint findings.

**`figure`** (`true`) declares `<name>.figure.mjs`, for a plugin whose files hold a baked figure while a browser draws
it live. It exports `figure`: `openTag({ source, idx })`, the opening tag of the wrapper a bake writes for one figure,
and `finishRoot(svg)`, which finishes the drawn root as the bake does. A host that saves a live page as a file uses it
to write the bake's shape.

### 7.7 Document-level styles

**`globalStyles`** (`true`) declares `<name>.global.css`: the plugin's rules on `html`, `body` and `:root` only, which no
`styles.css` can hold. A document-level rule in a library the plugin vendors is restated here word for word.

### 7.8 Libraries the plugin owns

**`payload`** declares the one library the browser half waits for:
`{ "<key>": { from: "npm:<package>/<path>.js", vendored?, global, when: "used" } }`. It requires `hydrate`. It loads
only for a deck that uses the plugin. With `vendored: { file: "vendor/<name>.js", version, sha256 }` the plugin owns a
committed copy, and every surface reads that copy.

**`vendor`** declares every other third-party copy: `{ "<key>": { from, file, version, sha256 } }`. A copy is one file,
a whole directory (`from` and `file` end in `/`), or one directory's files of one extension (`from` ends in
`/*.<ext>`, `file` in `/`). A directory's `sha256` hashes one `<path> <sha256>` line per file, sorted. Each source
package's licence is a copy too, so its notice travels with every copy. A host MUST refuse a copy that does not match
its `sha256`, and a file in `vendor/` that no copy names.

**`assets`** names the `vendor` files a document needs beside the plugin's markup:
`{ styles?: [<key>…], fonts?: <key>, when: "used", marks: [<class>…] }`. A document that holds one of `marks` links
the stylesheets; a self-contained export inlines the fonts.

### 7.9 Data the host reads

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

### 7.10 Around the frame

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

### 7.11 Extension points

**`extensionPoints`** declares a slot a plugin offers and components fill: `{ "<slot>": { block?, bucket, role, entry,
description } }`, at most one per plugin in `api: 1`. A component in `bucket` that declares the slot's block (`block`,
default the slot's name, an object block of the component schema) fills the slot: it ships `<component>.<role>.js`
exporting `entry`, and by filling it, requires the plugin (§4). The plugin's `<name>.dispatch.js` calls the fillers; the
entry's signature is the offering plugin's to document. With the plugin off, every filler's section is passed through as
written and marked `data-lattice-off="<plugin>"` (§4.1). In `api: 1` only built-in components fill a slot.

## 8. Failure

| What fails | What happens |
|---|---|
| a renderer that throws or returns no string | the plugin's `degradesTo`, and the rest of the deck renders. For a fence, `source` means a code block of the body |
| a sandboxed renderer's output, or a returned value, breaks this spec | the plugin is off for the render, its blocks keep their source with a note, and the user is told why (§6.4) |
| a browser half throws | the element settles `error` |
| a browser half runs past its budget | the element is closed `unavailable` (§7.5) |
| a bake that throws or returns no string | the export fails, naming the plugin. An export that succeeds with source in place of its figures is the worst failure an export can have |
| a parser rule throws | not caught: a throw mid-scan leaves the parser's position undefined, so a built-in plugin's fixtures (§9) feed each rule its malformed cases |

A single figure a plugin cannot draw is the plugin's to degrade, inside its renderer or bake.

## 9. Conformance

| Who | Conforms when it |
|---|---|
| A plugin | has a manifest the schema accepts (§3), carries exactly the role files it declares (§2), and meets every MUST of the profiles it uses |
| A host | admits by §4, hands every `ctx` member §7.1 lists, keeps the settle protocol (§7.5), fails as §8 says, and refuses what §3.2, §6 and §10 say to refuse |
| A door | refuses a plugin that breaks §6 or declares a Built-in contribution, runs the renderer in a sandbox §6.1 describes, and pins consent as §6.5 says |

**Shared cases.** [`spec/conformance/plugin/`](./conformance/plugin/) holds manifests and what a host concludes about
each: whether the schema accepts it, whether a door admits it, and the consent digest a door pins it to (§6.5).

**The registry.** The names of the plugins that ship with Lattice 1.0 are listed under `plugins` in
[`spec/conformance/registry/1.0.json`](./conformance/registry/1.0.json). Removing one is a major (EXTENDING §3). They are written against this spec, not against any
host's code; their format is the folder's README.

**A built-in plugin's own cases.** `<name>.fixtures.md` holds cases: a `##` heading, a ` ```markdown ` input (a
four-backtick outer fence when the input holds a fence) and bullets: `- renders \`text\``, `- omits \`text\``,
`- detect true|false`. A host MUST run every case through its engine and check, on every case, that `detect` finds
whatever the rules or fences took; across the file, that every declared token, fence and alias is exercised; and that a
plugin turned off installs nothing and leaves its fences as code.

## 10. Channels

| Channel | Profile | What it can carry |
|---|---|---|
| **Built-in** | Core and Built-in | every contribution |
| **Zip** | Core and Sandboxed | `fences` (at most one), `inline`, `styles`, `diagnostics`, `returns`, and the `icon`; one `render.js` |
| **npm** | Core and Sandboxed | one fence and its renderer, and `returns` |

A door MUST refuse a plugin whose channel does not allow a contribution it declares, naming it.

### 10.1 What every outside plugin is held to

- **It never runs in the host's process.** A door MUST NOT load an outside plugin's code into the command line, the
  engine or the viewer's page. It runs only in the sandbox (§6.1).
- **Its output never becomes an address.** A plugin's output reaches the slide as text. Every address a viewer loads
  or scans (an image, a link, a QR code, a poster) comes only from the author's own content, never from inside
  `[data-lattice-plugin]`. A host's own readers of slide text MUST skip plugin output; the host MUST drop any address a
  plugin writes except one the slide already held, a `data:` URL or a `#fragment`; and the plugin's root MUST keep its
  output and its paint inside its own box (`contain: paint`).
- **It never travels inside a deck.** An approval lives with the user who gave it. A door MUST refuse, by name, a plugin found inside
  a project file or a backup, and say where to add it from.

### 10.2 The zip door

The command line adds a zip or a folder with `lattice packages add <file>`; the Studio adds one from its Library. Both
doors MUST refuse exactly the same things:

- a renderer §6.1 refuses, a sheet §5.1 refuses, or a fence or kind §6.2 or §6.3 refuses;
- a slot that does not compile;
- a name that starts a class or a component the host ships;
- a name that overlaps an admitted plugin's, where one is the other followed by `-` (`gantt` and `gantt-pro`), because
  the plugin's class namespace `lp-<name>-…` would hold the other's classes;
- any Built-in contribution.

A reserved name is handled as §3.3 says. The plugin then waits for consent (§6.5).

### 10.3 The npm door

A project lists the npm plugins it uses in `lattice-plugins.json`, found in the deck's folder or the nearest folder
above it, stopping at a folder that holds `.git` and at the user's home folder:

```json
{ "plugins": [ { "name": "gantt", "package": "@acme/lattice-gantt", "version": "1.4.2",
                 "fence": "gantt", "sha256": "<64 lowercase hex>", "bundle": "lattice-plugin.js" } ] }
```

| Field | Value |
|---|---|
| `name` | the plugin's name in Lattice, what a deck lists in `plugins:`: `^[a-z0-9][a-z0-9-]{0,63}$` |
| `package`, `version` | which npm package holds it; the version MUST be exact, never a range or a tag |
| `fence` | the fence its renderer draws |
| `sha256` | the bundle's SHA-256: the pin |
| `bundle` | the bundle's path inside the package; default `lattice-plugin.js` |
| `returns` | optional: the values it can hand back, declared as in §6.4 |
| `registry` (top level) | optional: replaces `https://registry.npmjs.org`; MUST be `https:`, or `http:` on `127.0.0.1`, `localhost` or `[::1]` |

A list holds at most 64 plugins and 1 MiB.

**Two steps, and only the first touches the network.** `lattice packages fetch` downloads each listed package (at most
8 MiB, 32 MiB unpacked), reads the one bundle (at most 4 MiB) out of it, and keeps it only when its bytes hash to the
pin. Nothing is installed: no package manager runs, no script runs, no dependency is fetched. A plugin is one
self-contained bundle. A render reads the cache alone, so an export never waits on or reaches a registry; a listed
plugin that is not cached is named with the command that fetches it.

The door MUST refuse a bundle whose bytes do not hash to the pin, one §6.1 refuses, and one whose name a built-in or
installed plugin already has. It MUST NOT run an npm plugin where the host cannot confirm that the operating system's
sandbox is on: a sandbox it cannot measure counts as off.

## 11. Creating one

```
lattice packages new plugin <name>
```

writes a folder with a manifest, a fence renderer, a stylesheet, docs and fixtures that passes the host's checks
unedited. The name MUST be free: not a plugin, a plugin's fence, a highlight.js language or alias, and at most 64
characters.
