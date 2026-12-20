# spec/ — the format specification

The canonical, hand-written specs: LFM (Lattice-Flavored Markdown), the Diagnostic Protocol and
the Lattice Timing Track (LTT):

- `LFM-1.0.md` — LFM 1.0 for the Lattice 1.0 release: a core and four profiles, the `@meta` record
  and the four asides. A **draft** for the owner's sign-off. Its shared test cases are in `conformance/lfm/`.
- `diagnostics.md`
- `LTT-1.0.md` — the Lattice Timing Track, ratified. Its conformance fixtures stay beside its reference implementation, in
  `docs/src/lib/battuta/conformance/`.
- `PALETTE-1.0.md` — the palette contract: what a palette file holds, the 118 tokens, the manifest and what a
  reader refuses. A **draft** for the owner's sign-off; its cases are in `conformance/palette/`.
- `LATTICE-FILE-1.0.md` — the `.lattice` project file. A **draft** for the owner's sign-off; its
  cases are in `conformance/lattice-file/`.
- `EXTENDING-1.0.md` — the eight rules every spec here follows: a closed core, profiles, registries, prefixed
  names, ignoring what a reader does not know, the version line, what each version may change, and how an older major is upgraded. A **draft**
  for the owner's sign-off (`engineering/decisions/2026-11-27-specs-1-0.md`); not projected into the docs site
  until it is ratified.
- `SEGNO-1.0.md` — Segno notation, the curly-brace syntax pills, sparks, icons and `@meta` records
  are written in: its grammar, its tree, its refusals and its versioning rule. A **draft** for the
  owner's sign-off; its cases are in `conformance/segno/`.
- `LPM-1.0.md` — the Lattice Plugin Model 1.0, ratified: the contract a plugin from outside the host is held to (its
  package and manifest, loading, the sandbox, consent, and the zip and npm doors). Its cases are in `conformance/plugin/`.
- `LPM.md` — the Lattice Plugin Model's working draft (0.x), which `LPM-1.0.md` replaces. The code still cites its sections
  until they are repointed (`followups.d/3666-p2-retire-lpm-draft.md`); the host's own plugin API is in
  `lib/plugins/README.md`.

These are the source of truth. `npm run docs:spec` projects them into the
docs site; `docs:spec:check` fails CI if the generated pages drift. Edit
here, regenerate — never edit the generated docs-site copies.

## The four parts

A spec is four things: the document, a schema, a reference implementation and shared test cases
(`engineering/decisions/2026-10-08-spec-audit.md` §2). Each file here names the other three in a
comment under its title, which the site does not show:

```markdown
<!-- spec-parts
schema: palettes/theme.schema.json
reference: lib/palette/gate.js lib/palette/derive.js
tests: spec/conformance/palette/
-->
```

Paths are repo-relative and space-separated. `schema` may instead say `none: <why>` when the
document states the shape itself. `checkSpecParts` in `tools/check-ownership.js` runs inside
`npm run build:check` and fails on a missing block, a missing part or a path that no longer exists.
