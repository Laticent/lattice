# Plugin contract shared test cases

These cases say what a conforming host concludes about a plugin's manifest, and whether a door admits a plugin from
outside its tree. They are written against [`spec/LPM-1.0.md`](../../LPM-1.0.md), not against Lattice's code.

**License:** CC-BY-4.0, like the spec. **Owner:** @saden1.

## A case

`<name>.case.json`:

```json
{
  "spec": "LPM-1.0",
  "title": "One sentence: what the case shows",
  "section": "6.2",
  "manifest": { "type": "plugin", "format": 1, "name": "gantt", "api": 1, "…": "…" },
  "files": { "render.js": "function render(input) { … }\nexport { render as default };\n" },
  "expect": { "valid": true, "door": "admit" }
}
```

| Field | Meaning |
|---|---|
| `section` | the section of LPM 1.0 the case holds a host to |
| `manifest` | the plugin's manifest |
| `files` | the plugin's role files, keyed by role (`render.js`, `styles.css`); each is named `<name>.<role>` in the package. Absent means none |
| `expect.valid` | whether the manifest schema accepts the manifest (§3). Absent means not checked |
| `expect.door` | `admit` or `refuse`: whether a door admits the plugin on the zip channel (§6, §10). Absent means not checked |
| `expect.reason` | for a `refuse` case, a pattern (case-insensitive) the reference door's refusal matches, so the case is refused for the rule it is about. A door that words its refusals differently skips this field |
| `expect.consent` | the approval digest of §6.5, in lowercase hex, for the case's renderer, fence, kinds and return fields. A host MUST reproduce it |

A door's verdict covers the whole package: its manifest, its renderer and its sheet. A case that expects `refuse`
breaks exactly one rule, and its `reason` ties the verdict to that rule.

## Running them

`node tools/plugin-conformance.js` runs every case against the reference implementation and exits 1 when one fails.
The unit tier runs the same cases (`test/unit/spec/plugin-conformance.test.js`), and checks that each fails when its
expectation is flipped.
