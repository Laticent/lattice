---
origin: 3830
priority: P3
recorded: 2026-12-05
area: docs
severity: low
swimlane: spec/LATTICE-FILE-1.0.md
deferred: off-path — adding an entry type to the contract is the owner's call
source: https://github.com/Laticent/lattice/pull/3830
---

# The `.lattice` reader reads photo entries the spec does not name

```text
  P3 · [no ticket] decide whether photos belong in LATTICE-FILE 1.0
       why now   — found by #3830's contract pass. The reference reader accepts media.json and
                   media/ entries (lib/packages/lattice-read.mjs:64-72, :111-193). The spec does
                   not name them, and the names are unprefixed, which EXTENDING §4 reserves.
                   (Comment fields owner and sharedBy are now in §3, owner 2026-12-05.)
       done when — the owner picks: specify them (with cases), prefix them, or stop reading them.
```
