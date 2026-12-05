---
origin: 3830
priority: P3
recorded: 2026-12-05
area: docs
severity: low
swimlane: spec/LATTICE-FILE-1.0.md
deferred: off-path — adding entry types to the contract is the owner's call
source: https://github.com/Laticent/lattice/pull/3830
---

# The `.lattice` reader reads entries the spec does not name

```text
  P3 · [no ticket] decide whether photos and comment owners belong in LATTICE-FILE 1.0
       why now   — found by #3830's contract pass. The reference reader accepts media.json and
                   media/ entries (an extra 128 MiB, 1,000 photos, 20 aliases each;
                   lib/packages/lattice-read.mjs:64-72, :111-193) and comment fields sharedBy and
                   owner (docs/src/components/studio/slide-comments.ts:106-107). None is in the
                   spec, and the names are unprefixed, which EXTENDING §4 reserves.
       done when — the owner picks: specify them (with cases), prefix them, or stop reading them.
```
