# LFM Diagnostic Protocol 1.0

<!-- spec-parts
schema: spec/diagnostics.schema.json
reference: lib/authoring/lint-core.js
tests: test/unit/authoring/diagnostics-schema.test.js
-->

**Status:** Draft, for the owner's ratification at Lattice 1.0 · **Version:** 1.0 · **Date:** 2026-11-27 · **Owner:** @saden1
**Companion to:** [`LFM-1.0.md`](./LFM-1.0.md) (the **Diagnostics** profile, LFM §1) · **Follows:** [How the Lattice specs version and extend](./EXTENDING-1.0.md)

A conformant LFM document is always valid Markdown (§ LFM L0), so LFM
diagnostics are never *parse errors*. They are **authoring findings**:
constructs that are valid Markdown but, on *this Lattice layout*, will not
render the way the author intends. This document specifies the stable shape of a
finding, how rule IDs work, severities, and the contract for
machine-applicable fixes.

This is the surface a tooling vendor implements to give LFM authors inline
findings and quick-fixes — in an editor, a CI check, a PR bot, or a host like
GitHub. This protocol is the foundation of a future LFM Language Server (§6).

The reference implementation is Lattice's linter (`lattice lint`, and the same checks in the Studio and the
Playground). It is informative: this document, not the implementation, is the standard.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

---

## 1. The finding shape

A diagnostic is a JSON object:

```jsonc
{
  "slide": 3,                       // 1-based slide number; 0 = deck-wide (front matter)
  "rule": "title-inline-body",      // a stable rule ID (§3); this one is an example
  "severity": "error",              // "error" | "warning" | "info" | "suggestion" (§2)
  "classToken": "cards-grid",       // the component/modifier token the finding is about
  "line": "- **Title.** body",      // the offending source line (trimmed), or the record
  "message": "inline \"- **Title.** body\" on a card-style slide — the body inherits the parent li bold",
  "fix": "Use the nested-list shape:\n    - Title\n      - body text",
  "autofixable": true               // optional; present and true when an automatic fix exists (§4)
}
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `slide` | integer | yes | 1-based slide number, counted from the deck's first slide as a reader shows it. `0` for a deck-wide finding, including every finding sourced from front matter. |
| `rule` | string | yes | A stable rule ID (§3). Tools key suppression and docs links off this. |
| `severity` | string | yes | `error`, `warning`, `info` or `suggestion` (§2). |
| `message` | string | yes | Human-readable explanation of *what* and *why it matters*. |
| `classToken` | string | no | The token the finding is about: a component, a modifier, a record field, a front-matter key or a value. Absent when the finding is about the slide or the deck as a whole. |
| `line` | string | no | The offending source line (trimmed), for locating and display. Absent for a finding about a whole slide or deck. |
| `fix` | string | no | Author-facing guidance: the correct shape, in words. |
| `autofixable` | boolean | no | `true` when a deterministic automatic fix exists (§4). Absent means no automatic fix. |
| `replace` | object | no | `{ "from": string, "to": string }`: the fix as data, a substring of `line` and what replaces it. Present on a did-you-mean finding. |
| `didYouMean` | string | no | The nearest known name, for a misspelling. |
| `replacement` | object | no | `{ "from": string, "to": string }`: for a renamed or retired key, the old key and the new one, so a tool renames the key without parsing `message`. |
| `col` | integer | no | 0-based column in `line` where the offending text starts. |
| `span` | string | no | The offending text inside `line`. |
| `chunkLine` | integer | no | 0-based line, within the slide's source, where an autofix starts. |
| `shapeChange` | boolean | no | `true` when applying the fix changes how an existing deck renders. |
| `file` | string | no | The file the finding is in, when a tool lints several. |

A finding MAY carry other fields; a reader MUST ignore a field it does not know and MUST keep it when it passes the
finding on ([EXTENDING §5](./EXTENDING-1.0.md)). A field with a prefix (`acme.score`) belongs to the tool of that
name.

> **Location (1.0):** a finding is located by `slide` and `line` (the text of the offending line, scoped to the
> slide), with `col` and `span` where the producer knows them. A minor version MAY add a precise `range`
> (`{ start, end }`, line and column); a tool MUST treat an absent `range` as "highlight the matching `line` within
> `slide`." A slide number is a position, not an identity: it changes when slides move.

### 1.1 The report

A tool that reports on a whole deck (a CLI, a CI check, an agent tool) MUST return one JSON object:

```jsonc
{
  "version": "1.0",                                   // this protocol's version
  "scope": { "files": ["deck.md"], "slides": "all" }, // what was checked
  "coverage": { "profiles": ["core", "presentation", "notation", "lens", "timing"] },
  "findings": [ /* §1 findings */ ]
}
```

`coverage.profiles` names the LFM parts whose rules the tool ran. **An empty `findings` list means clean only for what
`scope` and `coverage` name**: a reader MUST treat a part the tool did not run as unknown, never as a pass. A tool that skipped a rule it
would otherwise run (a rule that needs a browser, say) MUST list it in `coverage.skipped`, an array of
`{ "rule": string, "why": string }`, or `{ "tier": string, "why": string }` for a whole group of rules it left out. A reader MUST refuse a report whose major version it does not know.

A report MAY carry review findings (advice on how a deck reads, rather than what renders wrong) apart from `findings`, in `reviewFindings`, a list of §1
findings. The report's schema is [`spec/diagnostics.schema.json`](./diagnostics.schema.json).

> **Informative.** The reference CLI, `lattice lint --json`, emits this report with four counts beside it (`files`,
> `errors`, `warnings`, `suggestions`). It lists the `review` tier in `coverage.skipped` when that tier is off, and
> always lists `fit`: its fit checks need a browser and run only in its text report.

## 2. Severities

A reader that meets a severity this list does not name MUST treat it as `info`, so a later minor can add one.

- **`error`** — the slide will render visibly wrong (a slot inherits the wrong
  weight, a grid row splits, a required slot renders empty). Authors SHOULD
  resolve every error before publishing.
- **`warning`** — the slide will render, but likely not as intended; for
  example, a typo silently selected a fallback (unknown class, unknown finish,
  unresolved map region). A tool SHOULD show warnings, and a warning MUST NOT block rendering.

- **`info`** — nothing the author has to fix, but something they might not
  expect: a code line whose end is cut off, or text that can clip under a bare
  `scale-*` class.
- **`suggestion`** — advice. The slide renders whole and as intended;
  the finding says it could read better (a crowded layout, a long heading). A
  tool SHOULD show suggestions apart from errors and warnings, and MUST NOT
  count them as failures.

A rule MAY emit more than one severity depending on context; the severity on a
finding is the one that applies to that finding.

## 3. Rule IDs

A finding's `rule` is a **rule ID**: lowercase words joined by hyphens (`heading-too-long`). Which rules a
linter runs, and what each one catches, belong to that linter, not to this protocol. A linter MUST publish the list of
rule IDs it emits, with the severities each can carry (§2) and whether each can autofix (§4). What follows holds for
every list.

- **An ID is stable.** Once a linter publishes an ID, the ID MUST NOT change meaning within a major version. A linter MAY add
  rules freely; it MUST NOT silently remove one.
- **A renamed rule MUST keep its old ID** as an alias of the new one, so a tool that suppresses the old ID keeps
  working.
- **An ID from outside the linter's own list** MUST carry a prefix naming its owner: `acme/slide-too-long`. A host MAY
  show any ID in a qualified form, `<linter>/<rule>`.
- **A family** is one ID per member, made at run time from a pattern (an example: `missing-<part>` gives `missing-title`
  and `missing-body`). A tool MUST treat every member as a distinct, stable ID.
- **A tool that meets an ID it does not know** MUST treat the finding like any other: it shows it with its severity and
  message.

## 4. Machine-applicable fixes

When `autofixable` is `true`, exactly one correct rewrite exists, so a tool MAY
apply it without prompting the author. A fix has these properties, and a tool
MUST NOT mark a finding `autofixable` unless its rewrite has all of them:

- **Deterministic and unique.** The rewrite follows from the finding and the
  source alone, and no other rewrite is equally correct. A shape with more than
  one plausible rewrite (a bare `- Title`, a non-bold line with no clear split)
  is not autofixable; its finding SHOULD carry `fix` guidance instead.
- **Scoped to the finding's slide.** The rewrite changes the located `line`
  inside `slide` (or, for `slide: 0`, the front matter) and nothing else. An
  identical line on another slide is untouched. The rewrite keeps the line's
  indentation.
- **Idempotent.** Linting the output MUST produce no further finding of that
  rule at that place, so a tool can apply fixes until none remain and stop.
- **Safe.** A tool MUST refuse, and report, a fix that would change the number
  of slides, edit text inside a code fence, or leave its own finding in place.

A tool that applies several fixes at once MAY batch fixes that do not overlap.
It MUST lint again before it applies a fix whose line an earlier fix changed.
A tool that refuses a fix SHOULD say which rule, which slide and why.

A conformant L2 tool MAY implement its own fixer, under the same rules.

## 5. Producing diagnostics

A producer of findings (a linter) MUST meet these requirements:

- **Pure.** It MUST read the deck's text and the registries below, and nothing else:
  no network and no model call. Every finding, did-you-mean included, MUST be computed deterministically, so
  the same deck gives the same findings in a browser, a CI check and an editor.
  A rule that needs more than the text (a rendered slide, the deck's folder, a
  narration normalizer) MUST say so where the linter lists it, and a producer that cannot meet that
  need MUST list the rule or its tier in `coverage.skipped` (§1.1).
- **Vocabulary from the registries.** Where a published registry holds the
  names a rule checks against, the producer MUST take them from it:
  `grammar.json` for layouts, modifiers and slots, and
  the settings registry (`front-matter.schema.json`) for front-matter keys and their
  values. So its findings and the published grammar cannot disagree.

## 6. Non-goals / future work

- **A Language Server.** This protocol is its foundation: a server wraps a
  producer (§5) and a fixer (§4) behind LSP `textDocument/publishDiagnostics` and
  `textDocument/codeAction`. Not built here.
- **Character-precise `range`s.** 1.0 locates by slide + line (with `col` and `span` where known); ranges are a
  forward-compatible addition (§1).
- **Cross-document / deck-level findings** beyond front matter (e.g. duplicate
  slide IDs). Out of scope for 1.x.
- **Outcome per check.** 1.0 reports failures as findings and what was not checked as `coverage`; a per-rule
  pass record is a 1.x addition.

## 7. Conformance

Each row names a party this protocol binds and where its rules are. The rules themselves are in the sections named;
this section adds none.

| Who | Conforms when it |
|---|---|
| A producer (a linter) | writes findings and reports in the shape §1 and §1.1 give, lists what it skipped in `coverage.skipped` (§1.1), publishes its rule IDs and keeps them stable (§3), marks a finding `autofixable` only as §4 allows, and meets §5 |
| A reader (an editor, a CI check, a host) | ignores a field it does not know and keeps it when it passes the finding on (§1), refuses a report of an unknown major (§1.1), reads an unknown severity as `info` (§2), never counts a suggestion as a failure (§2), and treats each member of a rule family as its own ID (§3) |
| A fixer | applies a fix only under the rules of §4 |

## 8. Change log

- **1.0 (2026-11-27).** First published version, beside LFM 1.0. Shared schema: `spec/diagnostics.schema.json`.
  Design record: `engineering/decisions/2026-11-27-specs-1-0.md` §7.2.
