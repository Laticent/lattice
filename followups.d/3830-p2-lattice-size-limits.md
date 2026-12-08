---
origin: 3830
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: lib/packages/lattice-read.mjs
deferred: off-path — #3830 writes the rule; this is the reader and a measurement
source: https://github.com/Laticent/lattice/pull/3830
---

# The `.lattice` reader refuses large files; the spec sets no size limit

```text
  P2 · [no ticket] drop the .lattice reader's size caps; publish a measured baseline
       why now   — owner, 2026-12-05 on #3830: "size shouldn't be limited but we should have a
                   baseline recommended size limit based on performance metrics." LATTICE-FILE
                   1.0 §5 now sets no limit and refuses only an archive whose entry inflates
                   past its declared size (`size-mismatch`). The reader refuses at 25 MiB,
                   2,000 entries, 64 MiB inflated (lib/packages/limits.js) and 1,000,000 JSON
                   values (lib/packages/json-guard.js:22).
       done when — the reader opens any honest file and refuses a lying one (`size-mismatch`,
                   with a shared case in spec/conformance/lattice-file/: a small archive whose
                   header understates an entry); the stress desk measures open time by size
                   and entry count on reference hardware and publishes the baseline; a test
                   fails on today's code.
```
