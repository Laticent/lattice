# The `.lattice` file — spec 1.0

<!-- spec-parts
schema: none: the manifest is stated in full in §3
reference: lib/core/reopenable.js docs/src/components/studio/lattice-file.ts
tests: spec/conformance/lattice-file/
-->

**Version:** 1.0 · **Status:** Draft, for the owner's ratification at Lattice 1.0 · **Date:** 2026-11-27 · **Owner:** @saden1 ·
**Follows:** [How the Lattice specs version and extend](./EXTENDING-1.0.md) ·
**License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its shared test cases)

A `.lattice` file is a deck as a project: its Markdown source, byte for byte, plus what the source
alone cannot carry. In 1.0 that is the review comments people left on its slides and the saved
packages the deck uses. Opening one restores exactly what was written, on a
machine that has never seen the author's library. This spec says what the file holds and what a
reader checks before it trusts any of it, so another tool can write a `.lattice` that Lattice
opens, or open one Lattice wrote.

The `.lattice` file is a public format: its shape changes only with a version of this spec.

The words in parentheses in §5 name each refusal, so the shared test cases can say which one a
file gets; how a reader words its message is its own business.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

## 1. The four parts

| Part | Where it lives |
|---|---|
| Document | this file |
| Schema | §3 below (the manifest is small enough to state in full) |
| Reference implementation | informative: Lattice's writer and reader, used by the Studio and the CLI |
| Shared test cases | [`spec/conformance/lattice-file/`](./conformance/lattice-file/README.md) |

## 2. The container

A `.lattice` file is a ZIP archive. Its media type is `application/vnd.lattice+zip`. It holds:

| Entry | Required | Holds |
|---|---|---|
| `deck.md` | yes | The deck's LFM source (see `spec/LFM-1.0.md`), UTF-8, exactly as written. |
| `manifest.json` | yes | The manifest (§3), UTF-8 JSON. |
| `packages/<type>/<name>/<file>` | no | The saved packages the deck uses (§4). |

A writer MUST store `deck.md` byte for byte: no normalized line endings, no added or removed
trailing newline. A reader MUST return those bytes as the deck. A writer SHOULD write the entries in the
order above and sort each package's files by name, so one deck written twice produces the same
bytes. A reader MUST ignore any other entry. An upgrade (EXTENDING §8) MUST rewrite only the embedded
`deck.md` and its `lfm:` line, and MUST NOT change anything else in the file.

## 3. The manifest

```json
{
  "format": "lattice",
  "version": 1,
  "title": "Q3 board review",
  "engine": "lattice",
  "generatedAt": 1791489550723,
  "comments": [
    { "id": "c1", "slide": 2, "author": "Ada", "body": "Check this figure", "createdAt": 1791489550000, "resolved": false }
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `format` | `"lattice"` | Required. A reader MUST refuse a file whose manifest lacks it. |
| `version` | integer ≥ 1 | Required. The manifest's version; this spec is `1`. |
| `title` | string | The deck's title, for a library listing and export file names. |
| `engine` | `"lattice"` | The renderer the deck was written for. |
| `generatedAt` | number | When the file was written, in milliseconds since the Unix epoch; `0` when not stamped. |
| `comments` | array | The review comments, each anchored to a slide. |

A **comment** is `{ id, slide, author, body, createdAt, resolved }`: a string id unique within the file, the
1-based number of the slide it is anchored to, a free-text author label (not an identity), the comment text, when it
was made (milliseconds since the epoch), and whether it is resolved. It MAY also carry:

- `owner` (string, OPTIONAL): the id the live session it came from gave its owner. A live session MAY let only that
  owner change or remove the comment.
- `sharedBy` (string, OPTIONAL): who shared the comment into a live session, when that was not its author.

A reader MUST treat a field it does not know as absent, and MUST keep reading. A tool that adds a manifest field of its own
MUST prefix it with its name (`acme.reviewRound`), so it cannot collide with a field a later version of this spec adds
([EXTENDING §4](./EXTENDING-1.0.md)).

**The manifest is regenerated metadata.** A writer MUST build the manifest from the deck and its comments each time it
writes the file. So a writer that saves a
file it opened MAY drop a manifest field it does not know, and this is the one place the shared rule "a writer keeps
what it does not know" ([EXTENDING §5](./EXTENDING-1.0.md)) does not apply. That permission never extends to `deck.md`, which a
writer MUST keep byte for byte (§2).

## 4. Packages

A deck can use saved packages: a palette, a layout, a finish. A writer MUST copy each one the deck
uses into `packages/<type>/<name>/`, with the package's own files beneath it, so the deck renders on a
machine that does not have them. A palette package goes in `packages/palette/<name>/`, and its CSS is a palette
file under `spec/PALETTE-1.0.md`.

A saved motion scene is not one of these. Inserting a scene copies its content into the slide, and
the deck never names the scene it came from, so the slide already carries everything it renders. A
writer MAY copy saved scenes too; a reader MUST NOT need them to open the deck.

The layout of a package's own files is the Lattice package format, which is an internal contract
(spec audit §8.1), not part of this spec. So a reader that does not understand packages MAY ignore
the `packages/` folder, and MUST still open the deck. A reader that does read them MUST run each one
through the same checks it runs on any package from outside, and MUST still open the deck when it
refuses one.

## 5. What a reader checks

A `.lattice` file is a file from anyone. Before it trusts any part of one, a reader MUST:

1. **Refuse an archive that lies about its size** (`size-mismatch`). This spec sets no limit on a
   file's size or its number of entries: a deck can be as large as its author needs. A reader
   MUST count the bytes of each entry as it inflates, and MUST stop and refuse the file when an entry
   inflates past the size the archive declares for it, so a file cannot inflate into more than it
   says it holds. *Informative:* how large a file opens quickly depends on the reader's hardware;
   Lattice publishes a recommended baseline, measured on reference hardware, beside its releases.
2. **Refuse a file missing `deck.md` or `manifest.json`** (`missing-entry`).
3. **Refuse a manifest that does not parse as JSON, or has no `"format": "lattice"`**
   (`not-lattice`).
4. **Refuse a `version` that is not a whole number of at least 1** (`bad-version`), **and one newer
   than it reads** (`newer-version`), with a message that says a newer reader is needed, rather
   than half-reading it.
5. **Clamp the title**: replace each run of white space (the characters ECMAScript's `\s` matches)
   with one space, trim both ends, and keep the first 120 UTF-16 code units. A title that is absent,
   not a string, or empty after the clamp MUST read as `Untitled deck`.
6. **Treat each comment as untrusted** data. A reader MUST drop a comment that does not have §3's shape
   (a string `id`, a whole-number `slide` of at least 1, a string `author` and `body`, a finite
   number `createdAt`, a true-or-false `resolved`, and `owner` and `sharedBy` either absent or strings), MUST keep reading the rest, and MUST NOT render a
   comment's text as markup.

## 6. Conformance

A **writer** is conformant when every file it writes has the two required entries, a manifest that
§3 describes, the deck's source byte for byte, and the saved packages the deck uses (§4). A **reader** is conformant when it opens every
conformant file, returns the source byte for byte with the manifest's fields, and refuses every file
§5 says to refuse. The shared test cases describe archives entry by entry and say what a reader
returns or refuses.

## 7. Versioning

The manifest's `version` is the file's major version, a whole number, as
[EXTENDING §6](./EXTENDING-1.0.md) allows; what a minor would add needs no new number. EXTENDING §7 sets what each
version MAY change, and for this file that means:

- **A new version (2):** removing or renaming an entry or a field, changing what one means, or making
  an optional one required. A version-1 reader MUST refuse the file (`newer-version`, §5.4).
- **The same version:** adding an optional field or entry. A version-1 reader MUST ignore it.

## 8. Non-goals

- **The re-openable export.** A PDF or PowerPoint can carry a whole `.lattice` inside it
  (`deck.lattice`, attached to the PDF; the `lattice/deck.lattice` part in a `.pptx`), so the person
  it was sent to can edit the deck. That placement is an internal contract (spec audit §8.1),
  recorded in `engineering/decisions/2026-10-05-reopenable-exports.md`; the payload it carries is a
  file under this spec.
- **Identity.** A comment's `author` is a label anyone can type.

## 9. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-27 | First published version. Manifest version `1`. Records: `engineering/decisions/2026-10-08-spec-audit.md` §8.1, `engineering/decisions/2026-11-27-specs-1-0.md`. |
