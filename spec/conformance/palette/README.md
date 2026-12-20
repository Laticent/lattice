# Palette contract shared test cases

These cases say what a conformant reader concludes about a palette file or a palette manifest. They are
written against [`spec/PALETTE-1.0.md`](../../PALETTE-1.0.md), not against Lattice's code.

**License:** CC-BY-4.0, like the spec. **Owner:** @saden1.

## A palette file case

`<name>.css` is the palette, and `<name>.json` is what the checks must report:

```json
{
  "title": "One sentence: what the case shows",
  "spec": "PALETTE-1.0",
  "section": "4.1",
  "knownThemes": ["lattice"],
  "expect": { "ok": false, "blocked": false, "errors": ["token-missing"], "missing": ["accent"] }
}
```

| Field | Meaning |
|---|---|
| `knownThemes` | The palette names the reader holds, for §6's import rule. Absent means `["lattice"]` alone. |
| `parents` | For a composing case, each imported palette the reader can read, mapped to the case file that holds it (`{"specimen": "complete"}`). An imported palette it does not map is out of reach, so a pair it half-declares is unmeasured (§4.3). |
| `expect.ok` | No error-level finding. |
| `expect.blocked` | A finding on the safety rung (§6), so the reader shows no part of the palette. |
| `expect.errors` | The distinct rule IDs of the error findings, sorted. These are the reference implementation's IDs; a reader that names its findings differently skips this field (spec §7). |
| `expect.warnings` | The distinct rule IDs of the warning findings, sorted, as `errors`. Absent means not checked. |
| `expect.missing` | The tokens reported missing (without `--`), sorted. Absent means not checked. |
| `expect.composes` | The palette imports another palette rather than only the engine (§4.1). |

## A manifest case

`<name>.manifest-case.json` holds a `manifest` and `expect.valid`: whether it validates against
[`palettes/theme.schema.json`](../../../palettes/theme.schema.json).

## Running them

`node tools/palette-conformance.js` runs every case against the reference implementation
(`gateThemeCss` in `lib/palette/gate.js`, and the schema). The unit tier runs the same cases in
`test/unit/spec/palette-conformance.test.js`, with a failing arm, and holds the token table in
§4.1 to the code.
