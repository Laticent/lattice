# How the Lattice specs version and extend

<!-- spec-parts
schema: none: this document states rules, not a file shape
reference: docs/src/lib/battuta/validate.ts lib/core/reopenable.js
tests: docs/src/lib/battuta/conformance/ spec/conformance/lattice-file/
-->

**Version:** 1.0 · **Status:** Draft, for the owner's sign-off · **Date:** 2026-11-27 · **Owner:** @saden1 ·
**License:** CC-BY-4.0

Every Lattice spec follows the eight rules on this page. Each spec cites this page and does not repeat it. A spec MAY
add a rule of its own; it MUST NOT weaken one of these. Design record:
`engineering/decisions/2026-11-27-specs-1-0.md`.

The specs this page governs: [LFM](./LFM-1.0.md) (what a deck means), [the Diagnostic Protocol](./diagnostics.md)
(what a finding looks like), [LTT](./LTT-1.0.md) (when each word of a narration is spoken) and
[the `.lattice` project file](./LATTICE-FILE-1.0.md) (how a project is packed).
<!-- PENDING the owner's token-system answer: PALETTE-1.0.md (what a palette supplies). -->

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

## 1. Each spec has a closed core

A spec's **core** is the part every reader of that spec implements. A spec MUST NOT change its core except in a new major
version, and then only by renaming or removing a construct (§7). Anything a reader can skip is not core: it is a profile (§2) or a registry entry (§3).

## 2. Profiles are parts a reader opts into

A **profile** is a named part of a spec that a reader MAY implement. A profile carries its spec's version: LFM 1.1
is LFM 1.1 Core and every LFM 1.1 profile. A reader SHOULD state the spec version and the profiles it implements: "LFM 1.0
Core and Presentation, Diagnostics 1.0". A profile MUST NOT change
what the core means; it only adds.

LFM 1.0 defines these profiles:

| Profile | What it adds | Who needs it |
|---|---|---|
| Core | the slide model, the `@meta` record, the four asides, the card grammar, state markers, fences as a rule | every reader |
| Presentation | the front-matter registers and the layout and modifier vocabulary | a renderer that draws slides |
| Notation | the inline notation: pills, sparks, icons | a renderer that draws them |
| Lens | reader lenses: which slides an audience sees | a tool that projects a deck for an audience |
| Timing | how `@say` is voiced and timed, and the delivery keys; specified by LTT | a narrator or a video export |

A search indexer that implements LFM Core alone reads every slide, every record and every note correctly. It has
nothing to do with charts, palettes or timing.

## 3. Vocabulary lives in registries

A **registry** is a JSON file, published with the spec, that lists names a spec's grammar accepts: layouts, modifiers, record fields, registers and their words, fences,
palette tokens. A spec MUST cite its registries and MUST NOT copy their lists into its prose.

Every registry MUST carry a `version`, and every entry MUST carry:

| Field | Meaning |
|---|---|
| `since` | the registry version that added the entry |
| `deprecated` | absent, or the registry version that retired it |
| `replacement` | for a retired entry, the entry that replaces it, if one does |

A registry that is itself a JSON Schema MUST spell these `x-lattice-version`, `x-lattice-since`, `x-lattice-deprecated` and
`x-lattice-replacement`, because JSON Schema's own `deprecated` is a true-or-false flag. A JSON Schema registry MAY
refuse an unknown name, for an authoring tool that validates a document against it; a reader MUST NOT refuse to render
over one (§5). The names each spec's 1.0 registries list are held in `spec/conformance/registry/1.0.json`, and every 1.x registry
MUST list each of them.

Adding an entry is a registry minor version. Retiring one (`deprecated`) is a registry minor too: the entry MUST stay
listed, and a reader MUST still know it. Removing an entry from the list is a registry major, which MUST ship with the spec's own major. A spec's own version
MUST move only when its core or a profile's rules change, never because a registry grew.

The name of an entry a registry marks `deprecated` is **reserved**: a later entry, plugin or host key MUST NOT take it,
and `spec/conformance/registry/reserved.json` lists it. In 1.0 that file holds front-matter keys; a registry that
later marks other entries `deprecated` MUST add their names. A name a major removes, a core spelling or a registry entry, is a
**tombstone**, listed in `spec/conformance/registry/tombstones.json`, and only a tombstone drives an upgrade (§8). Both
files MUST only grow and MUST NOT be regenerated from the live registries.

## 4. Names outside the spec carry a prefix

A front-matter key or note with no prefix (`finish`, `@note`) is reserved for the spec and its registries. A rule ID
with no prefix belongs to the linter that publishes it (Diagnostic Protocol §3). Anyone else who adds a front-matter
key, a note or a rule ID MUST give it a prefix that names its owner:

| Kind | Example | In 1.0 |
|---|---|---|
| front-matter key | `acme.tally: 3` | works |
| rule ID | `acme/tally-missing` | works |
| note | `@acme.tally{3}` | reserved |

**A slide record MUST NOT carry an owner's field.** `@meta{…}` holds only the names the spec and its registries
define. A record's body is Segno notation, and Segno 1.0 refuses a name with a dot in it (`bad-name`,
[SEGNO §8](./SEGNO-1.0.md)) and refuses the whole span with it, so a prefixed field would cost the slide its `layout`
and every other setting in every 1.0 reader. An owner MAY put its per-slide data in its own note instead.

**Reserved** means the form is set aside for owners and a 1.0 reader does not open it yet: a 1.0 reader MUST treat
`@acme.tally{…}` as a comment, which keeps it private and harms nothing else on the slide (§5). A later 1.x MAY
admit prefixed notes, because that only makes readable what 1.0 ignored (§7).

The prefix is the name of the plugin that owns the name: `acme.tally` belongs to the plugin `acme`. A spec's own
registries MUST NOT use a prefix.

The separator is `.` because `:` already separates a name from its value in front matter and in a record's block
lines. A prefixed name is otherwise an ordinary name: a letter, then letters, digits and hyphens, on each side of
the dot.

### 4.1 A prefixed value is untrusted, and only a sanitizer lets it reach a rendered document

A prefixed value is text an author or a third party wrote, and a renderer MUST treat it as untrusted:

1. **Only its owner reads it.** A renderer MUST hand a prefixed key's value to the plugin that owns the prefix and to no
   other code. With no such plugin loaded, the renderer MUST ignore the value (§5).
2. **A renderer never reflects it raw.** A renderer MUST NOT write a prefixed value into the rendered document
   itself: not as markup, not inside a `<style>` element or a `style` attribute, not inside a script, not as a class
   or an element name. If a host puts one in an ordinary attribute value (a `data-` attribute, say), it MUST escape
   it for that attribute.
3. **The host sanitizes what a plugin returns, and the plugin cannot opt out.** A plugin MUST escape author text it
   writes into markup. The host MUST then pass whatever markup or stylesheet text the plugin returns through its markup
   sanitizer and its stylesheet sanitizer before it reaches the document. A document has two channels, markup and
   stylesheet, and each has its own sanitizer: a `</style>` inside stylesheet text ends the element and the rest
   parses as markup, so sanitizing the markup alone is not enough.
4. **Keeping it is not rendering it.** A writer MUST keep a prefixed value byte for byte in the source (§5). The
   sanitizer guards the rendered document, and a writer MUST NOT apply it to the source.

*Informative.* In the reference implementation the two sanitizers are `sanitizeSlideHtml` and `sanitizeStyleText`.
The threat model is in `engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md` §5 and §9.

## 5. A reader ignores what it does not know

When a renderer meets a key, record field, register word, note name or fence it does not know, it MUST render the
document as if that thing were absent. It MUST NOT show it: an unknown note stays private, exactly as a plain comment
does.

A tool that writes a document back (an editor, an export, a migration) MUST keep every unknown key, field, note and
fence as it found it. A spec MAY name a part of its file as regenerated metadata (the `.lattice` manifest,
[LATTICE-FILE §3](./LATTICE-FILE-1.0.md)); a writer rebuilds that part and MAY drop a field it does not know there.

A linter SHOULD report an unknown name with no prefix as a warning, because that is how a misspelled key
(`finsh: halo`) is caught. It SHOULD NOT report a name with a prefix that a loaded plugin owns.

## 6. A document MAY state its version

A deck MAY state the LFM version it was written for in its front matter: `lfm: 1.0`. A file in a JSON format states
its version in the field that format defines (`version` in LTT and in a `.lattice` manifest). A reader MUST read a deck
that states no version as LFM 1.0. A format whose version field is a whole number (the `.lattice` manifest's `version: 1`)
counts majors only: the number is the major, and what a minor would add (§7) needs no new number.

A reader MUST read a document of any minor version of a major version it implements, applying rule 5 to whatever it
does not know. A reader *implements* an older major when it first upgrades the document with a conforming upgrade
library (§8) and reads the result. A reader MUST refuse a document of a newer major version, with a message that says
a newer reader is needed, rather than render it wrong; it MUST refuse a document of an older major it cannot upgrade,
with a message that names the upgrade. A version line that is not a version (`lfm: two`) MUST be refused, with a
message naming the line; it MUST NOT be read as a default. Every later reader MUST read a document that states no
version as version 1.0.

## 7. What each version MAY change

| Version | MAY change |
|---|---|
| Patch (1.0.1) | wording that does not change what a conforming reader does |
| Minor (1.1) | add an optional construct, a profile or a rule to a profile |
| Major (2.0) | change the core by renaming or removing a construct, each old spelling tombstoned (§3); or make an optional construct required |

A minor version MUST NOT add a MUST rule except for the constructs that minor adds. For a construct an earlier
minor already had, a new rule MUST be a SHOULD or a MAY, so a reader that conformed to the earlier minor still conforms.

Every construct a minor version adds to LFM MUST still have its row in the degradation table: what a reader that knows
nothing of Lattice shows (LFM §7).

**No version changes what existing text means.** A major, minor, patch or registry change MUST NOT keep a spelling and
change what a conforming reader shows for it. A construct MUST be renamed or removed instead, and its old spelling MUST be
reserved or tombstoned (§3). A conformance render check on a frozen corpus of documents MUST run at every minor and fail
when a legal document's render changes without a tombstone.

**A major MUST NOT ship without the owner's consent,** given on a written case for why its gain beats the cost of an
upgrade for every user. Adding a concept MUST be a minor or a profile, never a major.

## 8. Upgrades

An upgrade library conforms when (1) each of its steps rewrites only tombstoned spellings (§3), so a step leaves alone
any text that has none and running it twice equals running it once; (2) a step keeps every unknown key, record field,
note and fence it does not own (§5); (3) a step reports each edit and each spelling it could not map, and maps old lines
to new; (4) a step reads the frozen registry of the major it upgrades from, never a live one; and (5) it passes the
published upgrade cases in `spec/conformance/`. A released step MUST be fixed by a new patch of that step with a case for the
defect, never by a silent edit. A tool MUST write a version line only on a document it created or upgraded; an ordinary
save MUST keep the document's version.

## 9. Conformance

Each row names a party this page binds and where its rules are. The rules themselves are in the sections named; this
section adds none.

| Who | Conforms when it |
|---|---|
| A Lattice spec | has a closed core (§1), puts what a reader can skip in a profile (§2) or a registry (§3), cites its registries instead of copying them (§3), and adds rules of its own without weakening one of these |
| A reader | reads, refuses or upgrades a document by its version (§6) |
| A renderer | renders what it does not know as if it were absent (§5), and treats a prefixed value as untrusted (§4.1) |
| A writer | keeps every unknown key, field, note and fence (§5), and writes a version line only as §8 allows |
| An upgrade library | meets the five conditions of §8 |

§5 also says how a linter SHOULD report an unknown name.

## 10. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-02 | First published version. Decision records: `engineering/decisions/2026-11-27-specs-1-0.md`, `engineering/decisions/2026-12-02-lfm-versions-migrate-dont-emulate.md`. |
| 1.0 | 2026-12-20 | Words only: theme → palette, component → layout (the vocabulary rename, `engineering/decisions/2026-12-16-vocabulary-rename.md`). |
