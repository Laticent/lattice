---
---

`/meter` now shows where the usage goes: cost and tokens by line of work, by session, and by activity (an estimate from tags and titles), read from each session's own metadata without waking it. It also measures the burn from two readings at least 30 minutes apart, falling back to the newest older reading when the last 6 hours hold only one (it printed "0.0 points/h" on 2026-12-01), and shows the owner's deadline next to the reset, with the usage projected at it (`deadline` in `engineering/fleet/project.json`).
