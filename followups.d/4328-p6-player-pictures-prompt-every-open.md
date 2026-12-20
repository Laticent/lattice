---
origin: 4328
priority: P6
recorded: 2026-12-18
area: engine
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The exported player asks to load pictures on every open

```text
why now   — the hint sweep on #4328 (item 7): "This deck shows N pictures from host…" with Load pictures / Not now
            is asked on every open with no memory. It sits fixed at bottom-left at z 70, over the notes panel, and
            is up to 30rem wide, so under about 1000px it can reach Prev/Next.
            EXPORTED BYTES: a fix changes the exported player, so it needs the owner's sign-off with dark and light
            renders of a demo deck first (CLAUDE.md §Quality bar).
where     — lib/export/player-core.mjs (near :3452 and :3492 on 2026-12-18).
done when — the answer is remembered per file, and the card never covers Prev/Next or the notes (docked in the top
            bar), with the owner's sign-off.
evidence  — the owner's sign-off; player shots at 1440 and 390 before and after.
verify    — an integration test on the remembered answer and a box check against Prev/Next; tier 1 checker.
```
