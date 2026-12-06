---
origin: 3893
priority: P3
recorded: 2026-12-06
area: engine
deferred: off-path — component CSS shared by every deck that uses split-panel metric; this PR changes sample-deck text only
severity: low
swimlane: engineering/decisions/2026-06-06-layout-audit/README.md
source: https://github.com/Laticent/lattice/pull/3893
---

# Four component finishes the Welcome deck cannot fix from its text

```text
  P3 · [no ticket] four component finishes the Welcome deck's checker flagged
       what      — (1) `split-panel, class=metric` paints its hero panel light against a dark
                   support column in light mode. In dark mode both panels go dark, so only a
                   hairline divides them and the slide loses the contrast that makes it a split.
                   (2) The `closing` body paragraph renders italic while the `title` subtitle
                   renders roman, so the two bookends of one deck don't match.
                   (3) The default `split-panel` shows the same dark-mode loss as `metric`.
                   (4) `list-steps` cards take one fixed height, so normal-length bodies leave
                   about a quarter of each card empty, and a trailing blockquote is always
                   labeled KEY INSIGHT, even when it is a takeaway rather than an insight
                   (Welcome deck slide 2).
       where     — lib/components/statement/split-panel/split-panel.styles.css (the `metric`
                   panel's dark-mode surface token); lib/components/anchor/closing/ (the body
                   paragraph's font-style).
       repro     — the Studio Welcome deck (docs/src/components/studio/decks.ts, DECKS[0]),
                   slides 3 and 6, rendered with `-p cuoio-dark`; compare with `-p cuoio`.
       done when — the metric panel keeps a visible surface step from the support column in
                   dark mode, and the closing body matches the title subtitle's style, with
                   before/after renders in both modes and the split-panel and closing galleries
                   re-rendered.
       evidence  — #3893's checker grades (rounds 1 and 2) name both.
       verify    — tier 1 checker.
```
