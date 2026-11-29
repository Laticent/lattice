---
origin: 3664
priority: P1
recorded: 2026-11-29
area: chart
severity: low
swimlane: engineering/typography.md § Type sets — the faces and voices (`typography:`)
deferred: off-path — scatter and funnel CSS; #3664 fixes function-plot only
source: https://github.com/Laticent/lattice/pull/3664
---

# Scatter size values and funnel conversion rates set chart numbers in the label face

why now   — the type system says chart text (ticks, category labels, keys) takes `--chart-text-face` with tabular lining figures; these two kinds set numbers in `--font-label`, the mono label voice, so they read as chrome next to every other chart's numbers. Found while moving function-plot onto the chart voice (#3664).
where     — `lib/plugins/chart-family/kinds/scatter/scatter.styles.css` `.scatter-size-value`; `lib/plugins/chart-family/kinds/funnel/funnel.styles.css` `.funnel-conv`.
done when — both rules use `font-family: var(--chart-text-face)` and `font-variant-numeric: tabular-nums lining-nums`, or a note in typography.md gives these numbers a different role on purpose.
evidence  — `grep -n "font-label" lib/plugins/chart-family/kinds/{scatter,funnel}/*.styles.css`.
verify    — render the scatter and funnel galleries in light and dark and look at the numbers beside the native `.cart-tick` labels; `npm run regress` for the two galleries.
