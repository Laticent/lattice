---
origin: 4011
priority: P7
recorded: 2026-12-09
area: engine
severity: low
swimlane: lib/core/picture-callouts.js
deferred: off-path — unconfirmed; needs a chart-plus-picture slide to probe
source: https://github.com/Laticent/lattice/pull/4011
---

# A chart's leftover `@callout` may be taken by the picture on the same slide

why now   — The picture pass takes any `@callout` paragraph left on a slide that places a picture. A chart lifts its own
            callouts first, but one it leaves as a paragraph (unreadable for the chart) would then point into the photo.
where     — `applyPictureCallouts` in `lib/core/picture-callouts.js`; the chart's lift is
            `lib/plugins/chart-family/shared/callout-core.js`.
done when — A probe deck with a chart and a picture shows which owns a leftover span; if the picture steals it, the
            pass skips slides that carry a chart.
evidence  — The checker's finding #6 (PLAUSIBLE; its probe chart may not have rendered).
verify    — The probe deck's chart callout stays with the chart or reports, never lands on the photo.
