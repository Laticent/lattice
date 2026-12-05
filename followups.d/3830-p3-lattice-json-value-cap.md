---
origin: 3830
priority: P3
recorded: 2026-12-05
area: engine
severity: low
swimlane: lib/packages/lattice-read.mjs
deferred: off-path — #3830 writes the contract; the reader's cap is a code change
source: https://github.com/Laticent/lattice/pull/3830
---

# The `.lattice` reader refuses a manifest inside the spec's size floor

```text
  P3 · [no ticket] make the .lattice reader open every file inside LATTICE-FILE 1.0's floor
       why now   — #3830 wrote the size rule as a floor every reader MUST open (25 MiB on disk,
                   2,000 entries, 64 MiB inflated). The reference reader also refuses a manifest
                   holding more than 1,000,000 JSON values (lib/packages/lattice-read.mjs:87,
                   MAX_JSON_VALUES in lib/packages/json-guard.js:22), which a file inside the floor
                   can reach.
       done when — the reader opens such a file, or the spec names the value cap as part of the
                   floor (owner's pick), with a test that fails on today's code.
```
