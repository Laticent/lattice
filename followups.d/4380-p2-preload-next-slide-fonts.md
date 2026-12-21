---
origin: 4380
priority: P2
recorded: 2026-12-20
area: website
severity: low
swimlane: docs/src/components/DeckPreview.tsx
deferred: off-path — found while tracing #4380's first slide change; the fonts are not loaded on main or on #4380, so the fix is its own change
source: https://github.com/Laticent/lattice/pull/4380
---

# The first slide change in the Studio waits about 0.2 s for three fonts nobody fetched

```text
  P2 · the next slide waits for jetbrains-500, jetbrains-600 and outfit-700 on the first Next slide
       why now   — traced on #4380's base and head (phone profile, 4x CPU, 80 ms latency): every run
                   requests the three woff2 files only after the click, about 194 ms in, and the next
                   slide is clear only when the last one lands, about 233 ms later. That wait is the
                   largest single cost on the first slide change, on both builds.
       where     — the welcome deck's second slide uses faces the first slide does not; the preview's
                   font gate waits for them (docs/scripts/startup-probe.mjs `gate`, `fonts`).
       done when — the first Next slide does not wait on a font fetch: the faces the deck uses are
                   fetched during idle after the first slide is clear (never before it, which would
                   slow startup), or the next slide is drawn without waiting for them.
       evidence  — perf:startup first input, alternated A/B, 30 runs each (it read about 450 to 470 ms
                   on the sandbox), plus the first slide clear unchanged or better.
       verify    — tier 1 checker; route-budget and perf:startup numbers on the card.
```
