---
origin: 4345
priority: P3
recorded: 2026-12-19
area: theming
severity: low
swimlane: spec/PALETTE-1.0.md
deferred: blocked — owner's call on the canonical palette spec (a new optional token is a minor spec bump, §8)
source: https://github.com/Laticent/lattice/pull/4345
---

# List `--link` and `--link-visited` in the palette spec

```text
  P3 · [no ticket] add --link and --link-visited to spec/PALETTE-1.0.md §4.1 as optional (†) tokens
       why now   — #4345 ships both tokens in every palette, documents them in design/theming.md
                   and gates them in test/unit/palette/link-ink-aa.test.js. The spec (§4.1) does not
                   list them, so a reader that follows only the spec does not know they exist.
                   Adding an optional token is a minor spec bump (§8) and changes a canonical doc,
                   so it waits on the owner.
       where     — spec/PALETTE-1.0.md §4.1 and §8; palettes/theme.schema.json if it lists tokens
       done when — both tokens are listed as optional, with the owner's rule (±15° of the brand
                   hue, ΔE ≥ 0.045 from the status colors, underline) and the spec version bumped
```
