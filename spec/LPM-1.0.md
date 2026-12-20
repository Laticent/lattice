# LPM — the Lattice Plugin Model — spec 1.0

<!-- spec-parts
schema: lib/plugins/plugin.schema.json
reference: lib/core/code-shape.mjs lib/cli/package-gate.js lib/packages/
tests: spec/conformance/plugin/ tools/plugin-conformance.js test/unit/spec/plugin-conformance.test.js
-->

**Version:** 1.0 · **Status:** Ratified by the owner, 2026-12-07 · **Date:** 2026-12-07 · **Owner:** @saden1 ·
**License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its shared test cases)

A **plugin** teaches a host something that works on any slide: a fenced block (` ```gantt `) or an inline kind
(`` `@stamp{…}` ``), the code that draws it and the CSS that paints it. This spec is the contract between a plugin from
outside the host and the **host** that runs it: what the plugin can declare, what the host hands it, what the host
refuses, and what each side can rely on.

This spec follows the rules in [How the Lattice specs version and extend](./EXTENDING-1.0.md) and does not repeat
them.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

## 1. The four parts

| Part | Where it lives |
|---|---|
| Document | this file |
| Schema | [`lib/plugins/plugin.schema.json`](../lib/plugins/plugin.schema.json), for the manifest (§4) |
| Reference implementation | `refusePluginCode` and `pluginConsentText` in `lib/core/code-shape.mjs`; `refusePackage` in `lib/cli/package-gate.js` (the zip door); `lib/packages/npm-plugin-loader.js` and `npm-plugin-admission.js` (the npm door) |
| Shared test cases | [`spec/conformance/plugin/`](./conformance/plugin/README.md) |

The reference implementation is informative. Conformance is judged by this document and the shared cases, not by
Lattice's code.

## 2. Parties and profiles

| Party | What it is |
|---|---|
| **plugin** | a folder or a zip (§3) or a bundle (§8.3) with a manifest |
| **host** | a program that reads plugins and renders decks with them |
| **door** | the part of a host that admits a plugin from outside the host, through a channel of §8 |

| Profile | What it covers | Who needs it |
|---|---|---|
| **Core** | the package (§3), the manifest (§4), loading (§5), styles, diagnostics and the icon (§6), failure (§10) | every host and every plugin |
| **Sandboxed** | a plugin's code run in a sandbox: its renderer, its fence, its inline kinds, the values it returns and the consent that pins them (§7), and the channels that bring it (§8) | a host that admits plugins from outside, and every such plugin |

A host MAY also ship plugins of its own, which reach further than a sandbox allows. How they are built is the host's
business and outside this spec (§14). The schema defines fields for them; every manifest field and contribution this
spec does not define is **reserved** for a host's own plugins, and a door MUST refuse a plugin from outside that
declares one (§8).

## 3. The package

A plugin is a folder, or a zip of one, named for the plugin. Every file in it starts with the plugin's name:

```
<name>/
  <name>.manifest.json   REQUIRED   the declaration (§4)
  <name>.render.js       optional   the renderer (§7.1)
  <name>.styles.css      optional   the stylesheet (§6.1)
  <name>.docs.md         optional   what an author reads
```

- `<name>` MUST match `^[a-z][a-z0-9-]*$` and equal the folder name and the manifest's `name`.
- A door MUST refuse a file whose role this spec does not name.
- Every role file a plugin carries MUST be declared in its manifest, and every declared contribution MUST have its
  role file.
- An npm plugin is one bundle file, not a folder; its manifest is its entry in the project's plugin list (§8.3).

## 4. The manifest

The manifest is JSON, validated by the schema (§1). The schema is closed at every level: a host MUST reject a manifest
with a field the schema does not define. (This is stricter than EXTENDING §5, which governs documents: a manifest
declares code, and an unknown field there is a misspelling or a capability the host cannot grant.)

### 4.1 Identity

| Field | Required | Value |
|---|---|---|
| `type` | yes | `"plugin"` |
| `format` | yes | `1`, the manifest format |
| `name` | yes | the plugin's identity (§3) |
| `api` | yes | the version of this contract the plugin is written for (§13): `1`, or `"1.N"`, the oldest minor whose constructs it uses |
| `title`, `description` | yes | one line each, for people |
| `contributes` | yes | what the plugin adds (§6, §7), at least one contribution |
| `icon` | no | the plugin's mark (§6.3) |
| `requires`, `optional` | no | dependencies (§4.2) |
| `render` | with a renderer | how the plugin fails (§4.3) |
| `tokens` | with a stylesheet | the design tokens its stylesheet reads (§6.1) |
| `$schema` | no | the address of the schema, for an editor; a host ignores it |

### 4.2 Dependencies

| Field | Value |
|---|---|
| `requires` | names of plugins this one cannot load without |
| `optional` | names of plugins this one uses when present, and MUST work without |

A host MUST refuse a plugin that requires one that is not installed, requires itself, lists one name in both fields,
or sits on a dependency cycle, naming the plugin. `api: 1` checks names, presence and cycles, not versions. Turning a
plugin off turns off every plugin that `requires` it.

A host MUST order plugins topologically, ties broken by name. The order decides the order in which stylesheets are
joined and renderers run, and nothing else.

### 4.3 Rendering

| Field | Value |
|---|---|
| `render.parity` | `equivalent` (every surface emits the same result) or `progressive` (a static surface emits a placeholder that a browser completes) |
| `render.degradesTo` | what the host shows when the renderer throws or returns nothing it can use: `source`, `code-block` or `hidden` (§10) |

## 5. Loading

A host MUST admit a plugin by one of these routes, and by nothing else:

| Route | Source |
|---|---|
| **always on** | a plugin of the host's own that it admits on every render |
| **default** | the host's default set of its own plugins, which the host MAY narrow |
| **listed** | the deck's front-matter list: `plugins: [math, gantt]` |
| **layout** | a layout the deck uses that declares it requires the plugin |

- An admitted plugin admits what it `requires`, transitively. `optional` admits nothing.
- The list only adds. Listing a default plugin changes nothing, and there is no removal syntax. A host MUST report a
  listed name no plugin has, and ignore it.
- A host's own switch turns a plugin off whatever admitted it, with every plugin that requires it. A deck cannot
  override it. A host MUST NOT turn off an always-on plugin; it ignores such a request.
- **Using a plugin's syntax admits nothing.** A deck that writes a plugin's fence or kind without admitting the plugin
  gets the author's text as code, and the host MUST report the plugin it uses but did not load.
- **Admission is deck-wide.** A host that renders one slide alone MUST decide admission on the whole deck, so a slide
  renders the same in a preview and in an export.

The names of a host's own plugins are reserved. A door MUST NOT admit a plugin from outside under a reserved name: it
MUST refuse the plugin, or admit it under a name that is not reserved (`<name>-custom`) and say so.

### 5.1 The off marker

A plugin's fence that is not admitted renders as the code block any unknown fence becomes. The host MUST mark it, and
only then: `<pre data-lattice-off="<plugin>">`. A span the host leaves as literal code only because its plugin is not
admitted is marked the same way: `<code data-lattice-off="<plugin>">`. A render in which every plugin is admitted
carries no marker.

Nothing MAY draw, tag, wait on or hide an element that carries `data-lattice-off`. It is the author's code for good.

### 5.2 An author cannot speak the host's channel

The host's markers are `data-lattice-hydrate`, `data-lattice-config`, `data-lattice-settle`, `data-lattice-final`,
`data-lattice-off` and `data-lattice-held`, and the media markers `data-lattice-media`, `data-lattice-media-url`,
`data-lattice-poster`, `data-lattice-title` and `data-lattice-description`. Before any plugin's markup is added, the
host MUST rename each of them, in every piece of raw HTML the author wrote, to `data-author-lattice-…`, so a deck cannot
forge a pending figure or mark a fence off. When a plugin that draws a fence is not admitted, the host MUST also rename
an author-written `language-<fence>` class to `language-off-<fence>`. Every other `data-lattice-*` attribute is author
vocabulary, and the host MUST keep it.

## 6. Core contributions

### 6.1 Styles

`"styles": true` declares `<name>.styles.css`. The manifest's `tokens` MUST list exactly the design tokens the sheet
reads with `var(--…)`. A sheet SHOULD take every color from a token, so the plugin follows the deck's palette
([PALETTE](./PALETTE-1.0.md)).

A host MUST scope the sheet to the plugin: it rewrites every selector behind the plugin's root,
`[data-lattice-plugin="<name>"]`, everywhere the deck is shown. A sheet MAY hold style rules and `@media` and
`@supports` blocks of style rules, not nested in one another. A door MUST refuse a sheet that:

- is longer than 200,000 characters;
- has an unbalanced brace, a rule nested in a declaration block, `&`, a selector that starts with a combinator, a nested
  `@media` or `@supports`, or any other at-rule;
- names an address: a `url()` or `image-set()` that is not a `data:` URL or a `#fragment`, including one spelled
  through an escape or a custom property. The sheet is not pinned by consent (§7.5), so it MUST NOT be a way to load
  anything.

### 6.2 Diagnostics

`{ "<name>/<id>": "message" }`: every finding ID reported on the plugin's behalf. Every ID MUST be in the plugin's own
`<name>/` namespace, and a host MUST refuse a finding whose ID the manifest does not declare. Findings follow the
[Diagnostic Protocol](./diagnostics.md).

### 6.3 The icon

The plugin's mark, as data: `{ "viewBox": "0 0 W H", "paths": [{ "ink", "d", "width"? }] }` and no other key.

- `W` and `H` are whole numbers, 1 to 9999. There are 1 to 24 paths.
- `ink` is `line` (stroked in the heading ink), `accent` (stroked in the accent color) or `fill` (filled with the
  accent color).
- `d` is SVG path data and nothing else: 2 to 2000 characters of path commands and plain numbers, with no exponent.
- `width` is a stroke width, 0.5 to 16; the default is 6.

The host MUST draw the mark itself and color each ink from the active palette, so a mark carries no color, element, script
or style of its own and keeps its contrast on every palette. A plugin with no icon is shown by its name.

## 7. The Sandboxed profile

A sandboxed plugin's code never runs in the host's process or on the viewer's page. The host MUST run it in a sandbox,
hand it data, take back text, and sanitize that text before any of it reaches a slide. The plugin never writes onto
the page.

### 7.1 The renderer

`<name>.render.js` is one ES module with one default export, written last as `export { render as default };`. It MUST
be self-contained: no `import`, no `export … from`, no `import()`, no `import.meta`, no `require`, no `importScripts`. A
door MUST refuse a renderer that:

- is not in this shape, or does not parse as a module;
- holds `<!--`, or `-->` first on a line, outside a string or comment (a script and a module read these differently);
- holds a lone UTF-16 surrogate (two different files could then share a consent digest);
- is longer than 1,000,000 characters.

The host MUST call `render(input)` and take back a string, or `{ html, data }` (§7.4). The input is plain data:

| Called for | `input` |
|---|---|
| a fence | `{ body, id }`: the fence's text, and an id unique in the render |
| an inline kind | `{ type: "inline", kind, text, record, fields, id }`: the kind's name, the span's text, its record as written, the fields the host read from it (§7.3), and an id |

The sandbox a host runs the renderer in MUST hold, at least:

- **no network**: no fetch, socket, worker, import, font load or cache, from the renderer or anything it creates;
- **no storage** the renderer can keep between calls or share with another plugin;
- **no new code**: no `eval`, no `Function`, no realm;
- **an opaque origin**, so the renderer reaches no page, cookie or credential of the host's.

A renderer MUST NOT keep state between calls; the host MAY reuse or discard its sandbox at any time.

**What the host keeps of the output.** The host MUST sanitize every output, and then keep:

- a class only if the slide already carried it, or it is in the plugin's own namespace (`lp-<name>` or
  `lp-<name>-…`) and does not contain `language-`;
- an `id` only if the slide already carried it, or it is in the plugin's own namespace: `url(#id)` and `href="#id"`
  reach the first element with that id anywhere in the deck;
- a host marker (§5.2) or other `data-lattice-*` attribute only if the slide already carried it, with that value;
- no `srcdoc`;
- an address only under §8.1.

### 7.2 Fences

`contributes.fences` declares at most one fence: `{ "<fence>": { "body": "text" } }`. `body` is REQUIRED; `aliases`,
`placeholder` and `as` are OPTIONAL, as the schema defines them, and every other fence field is reserved (§2). The fence
name MUST match `^[a-z][a-z0-9-]*$`. A door MUST refuse a fence name that a host's own plugin owns, or one that is a code
language the host highlights (it would take over every code block in that language).

The host MUST find the fence as the code block the deck rendered for it, call the renderer with its text, sanitize the
output, and put it, inside the plugin's root element, where the block was. A fence the renderer does not draw keeps the
author's code block, with a visible note saying why.

### 7.3 Inline kinds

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

`fields` is outside the `api: 1` freeze until the record reader settles (§13).

The renderer's output for a kind MUST be phrasing content: no block element, no `<a>`, no `<code>`. The host MUST strip
bidi controls and any style that moves the output out of its line.

### 7.4 Returned values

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

### 7.5 Consent

A sandboxed plugin runs only after the user approves it. The approval is pinned to the **consent text**: what decides
what the plugin's code can do. Under consent version 1 the text is, joined with no separator:

1. `lattice-plugin-fence:<n>:<fence>`, where `<fence>` is the declared fence (empty when there is none);
2. when the plugin declares inline kinds, `\0lattice-plugin-inline:` followed by one item per kind, joined by `,`. Each
   item is `<n>:<kind>:<m>:<slot>`, where `<slot>` is the kind's slot as canonical JSON, or empty when it has none. The
   items are sorted as whole strings, by UTF-16 code unit (so `10:…` sorts before `2:…`);
3. when the plugin declares returns, `\0lattice-plugin-returns:<n>:<fields>`, where `<fields>` is canonical JSON of an
   array with one object per declared field, sorted by field name: `{ name, type }`, plus `values` for a `word` field,
   `min` and `max` when declared for a `number` field, and `max` for a `text` or `markdown` field, its default filled
   in (§7.4);
4. `\0` followed by the renderer's file.

`\0` is the character U+0000. Every `<n>` and `<m>` is the length of the text after it, in UTF-16 code units.
**Canonical JSON** is JSON with every object's keys sorted by UTF-16 code unit, no white space, and strings and numbers
written as ECMAScript's `JSON.stringify` writes them.

The approval is the SHA-256, in lowercase hex, of parts 1 to 3 and the `\0` that opens part 4, encoded as UTF-8,
followed by the renderer file's bytes exactly as stored (never decoded and re-encoded, which would drop a byte-order mark
or change an invalid byte). The
shared cases include digests a host MUST reproduce (§12). A changed renderer, fence, kind, slot or return field
asks again. The stylesheet is not pinned: it is data, and the host scopes it (§6.1). A door that adds a later consent
version MUST keep accepting every approval made under an earlier version it lists, so a format change does not revoke
approvals users already hold. An approval made under version N covers a plugin only if the plugin declares nothing that
version N does not pin: a plugin that declares a construct a later version added asks again.

An approval names the sandbox the host could run the plugin in. A host MUST refuse an approval made under a stronger
sandbox than the one it can run now.

## 8. Channels

| Channel | What it carries |
|---|---|
| **Zip** | the manifest; `fences` (at most one), `inline`, `styles`, `diagnostics`, `returns` and the `icon`; one `render.js` and one `styles.css` |
| **npm** | one bundle: one fence and its renderer, and `returns` |

A door MUST refuse a plugin that declares anything its channel does not carry, or anything reserved (§2), naming it.

### 8.1 What every outside plugin is held to

- **It never runs in the host's process.** A door MUST NOT load an outside plugin's code into the host's process or the
  viewer's page. It runs only in the sandbox (§7.1).
- **Its output never becomes an address.** A plugin's output reaches the slide as text. Every address a viewer loads
  or scans (an image, a link, a QR code, a poster) comes only from the author's own content, never from inside
  `[data-lattice-plugin]`. A host's own readers of slide text MUST skip plugin output; the host MUST drop any address a
  plugin writes except one the slide already held, a `data:` URL or a `#fragment`; and the plugin's root MUST keep its
  output and its paint inside its own box (`contain: paint`).
- **It never travels inside a deck.** An approval lives with the user who gave it. A door MUST refuse, by name, a plugin
  found inside a project file ([LATTICE-FILE](./LATTICE-FILE-1.0.md)) or a backup, and say where to add it from.

### 8.2 The zip door

A host MAY offer more than one zip door. Every door MUST refuse exactly the same things:

- a renderer §7.1 refuses, a sheet §6.1 refuses, or a fence or kind §7.2 or §7.3 refuses;
- a slot that does not compile;
- a name that starts a class or a layout the host ships;
- a name that overlaps an admitted plugin's, where one is the other followed by `-` (`gantt` and `gantt-pro`), because
  the plugin's class namespace `lp-<name>-…` would hold the other's classes;
- anything reserved (§2).

A reserved name is handled as §5 says. The plugin then waits for consent (§7.5).

### 8.3 The npm door

A project lists the npm plugins it uses in `lattice-plugins.json`, found in the deck's folder or the nearest folder
above it, stopping at a folder that holds `.git` and at the user's home folder:

```json
{ "plugins": [ { "name": "gantt", "package": "@acme/lattice-gantt", "version": "1.4.2",
                 "fence": "gantt", "sha256": "<64 lowercase hex>", "bundle": "lattice-plugin.js" } ] }
```

| Field | Value |
|---|---|
| `name` | the plugin's name, what a deck lists in `plugins:`: `^[a-z0-9][a-z0-9-]{0,63}$` |
| `package`, `version` | which npm package holds it; the version MUST be exact, never a range or a tag |
| `fence` | the fence its renderer draws |
| `sha256` | the bundle's SHA-256: the pin |
| `bundle` | the bundle's path inside the package; default `lattice-plugin.js` |
| `returns` | optional: the values it can hand back, declared as in §7.4 |
| `registry` (top level) | optional: replaces `https://registry.npmjs.org`; MUST be `https:`, or `http:` on `127.0.0.1`, `localhost` or `[::1]` |

**Two steps, and only the first touches the network.** A host MUST download a listed package only on the user's explicit
fetch, read the one bundle out of it, and keep the bundle only when its bytes hash to the pin. Nothing is installed: no
package manager and no script runs, and no dependency is fetched, so a plugin is one self-contained bundle. A render
MUST read the cache alone, so an export never waits on or reaches a registry; a host MUST name a listed plugin that is not
fetched, and say how to fetch it.

The door MUST refuse a bundle whose bytes do not hash to the pin, one §7.1 refuses, and one whose name a host's own or
an installed plugin already has. It MUST NOT run an npm plugin where the host cannot confirm that the operating system's
sandbox is on: a sandbox it cannot measure counts as off.

## 9. Limits

A door MUST refuse what passes a limit below. A host MAY accept less only by refusing, never by cutting a value short.

| What | Limit |
|---|---|
| a renderer | 1,000,000 characters (§7.1) |
| a stylesheet | 200,000 characters (§6.1) |
| an inline slot | 20,000 characters as JSON, 1,000 names and values, 6 levels, 32 parameters, 8 sigils (§7.3) |
| returned fields | 16 per plugin; `text` 256 characters, `markdown` 2,000 (§7.4) |
| an icon | 1 to 24 paths, each 2 to 2,000 characters (§6.3) |
| an npm plugin list | 64 plugins, 1 MiB |
| an npm package | 8 MiB, 32 MiB unpacked |
| an npm bundle | 4 MiB |

## 10. Failure

| What fails | What happens |
|---|---|
| a renderer that throws, or returns nothing the host can use | the plugin's `degradesTo`, and the rest of the deck renders. For a fence, `source` means a code block of the body |
| the renderer's output or a returned value breaks this spec | the plugin is off for the render, its blocks keep their source with a note, and the user is told why (§7.4) |

A single figure a plugin cannot draw is the plugin's to degrade, inside its renderer.

## 11. Security

A plugin from outside is untrusted code. This spec holds it with four walls, and a host MUST keep every one:

1. **The sandbox** (§7.1): no network, no storage, no new code, an opaque origin.
2. **The sanitizer** (§7.1, §7.4): every byte of output, and every returned value, passes the host's sanitizer before
   it reaches a slide, and the host MUST write returned values itself.
3. **Addresses** (§6.1, §8.1): neither a plugin's output nor its stylesheet can name an address the slide did not
   already hold.
4. **Consent** (§7.5): the code runs only after the user approves exactly what it can do, and asks again when that
   changes.

A host MUST NOT relax a wall for a plugin a user trusts more. This spec does not make any plugin output safe to render
without the host's sanitizer.

## 12. Conformance

Each row names a party this spec binds and where its rules are. The rules themselves are in the sections named; this
section adds none.

| Who | Conforms when it |
|---|---|
| A plugin | has a manifest the schema accepts and declares nothing reserved (§2, §4), carries exactly the role files it declares (§3), and meets every MUST of §6 and §7 |
| A host | admits by §5, scopes styles (§6.1), keeps the walls of §11, and fails as §10 says |
| A door | refuses what §3, §4.2, §6, §7, §8 and §9 say to refuse, runs the renderer in a sandbox §7.1 describes, and pins consent as §7.5 says |

**Shared cases.** [`spec/conformance/plugin/`](./conformance/plugin/) holds manifests and what a host concludes about
each: whether the schema accepts it, whether a door admits it and for which rule it refuses, and the consent digest a
door pins it to. They are written against this spec, not against any host's code; their format is the folder's README.

**The registry.** The names of the plugins Lattice 1.0 ships are listed under `plugins` in
[`spec/conformance/registry/1.0.json`](./conformance/registry/1.0.json). They are reserved (§5).

## 13. Versioning

`api` names the version of this contract a plugin is written for. This document is `1.0`.

- A plugin SHOULD write `"1.N"`, the oldest minor whose constructs it uses, so a host that implements an older minor can
  say what it lacks. `1` means any minor of `1`.
- A host MUST refuse a plugin of a major it does not implement, and of a minor newer than the one it implements, with a
  message that says a newer host is needed. It MUST NOT report such a plugin as an unknown field.

- **Patch:** wording that changes what no conforming party does.
- **Minor:** a new optional field, contribution, channel or return type, each a construct a door refuses today. A minor
  MUST NOT change what an existing construct means (EXTENDING §7).
- **Major (`api: 2`):** renaming or removing a construct, or changing one.

Consent text versions (§7.5) are separate from `api`: a door MAY add one in any minor, and MUST keep accepting the
versions it listed before.

**`fields` is outside the freeze.** What an inline kind is handed as `fields` (§7.3) follows the record reader, which
has two planned changes: a dot-grouped number (`1.234.567`) stops reading, and a thin space joins the spaces a text's ends
are trimmed of. Until both land, a host MAY change what a span reads to, and MUST list each change in its release notes.
From the version of this spec that brings `fields` into the freeze, a span that reads MUST keep the `fields` it reads
to; a later reader MAY only make a span that did not read, read.

## 14. Non-goals

- **A host's own plugins.** How a host builds the plugins it ships (parser rules, code on the viewer's page, a build step,
  its internal APIs) is its own business and changes with the host. Lattice's is described, informatively, in
  `lib/plugins/README.md`.
- **Tooling.** Commands that scaffold, add, fetch or list plugins are the host's.
- **Publishing.** How a plugin is published to npm is npm's; this spec reads only the bundle and the pin.
- **Identity.** A plugin's name says nothing about who wrote it. Trust is the user's approval (§7.5), not the name.

## 15. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-07 | First published version. Record: `engineering/decisions/2026-11-27-specs-1-0.md`. |
| 1.0 | 2026-12-20 | Words only, meaning unchanged: theme → palette, component → layout (the vocabulary rename, `engineering/decisions/2026-12-16-vocabulary-rename.md`). The owner re-confirms the ratification on the PR's card. |
