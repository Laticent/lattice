---
origin: 4328
priority: P5
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The storage-full toast never leaves and comes back every session

```text
why now   — the hint sweep on #4328 (item 6): "Deck storage in this browser is N% full." is a sticky toast,
            raised again about 15 s after every load, with no action to fix it.
where     — docs/src/components/studio/storage-notices.ts (near :48 on 2026-12-18).
done when — it is raised once per level crossed (remembered), and it carries an "Open Storage" action.
evidence  — two reloads at the same fill level raise it once; the action opens Storage.
verify    — a unit test on the level memory and an e2e for the action; tier 1 checker.
```
