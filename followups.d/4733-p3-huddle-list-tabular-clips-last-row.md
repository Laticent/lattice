---
origin: 4733
priority: P3
recorded: 2026-12-28
area: inventory
severity: low
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
deferred: off-path — the home page does not use this venue; the fix is a lint rule or the layout's own spacing, with its own decks and goldens
source: https://github.com/Laticent/feybon/pull/4733
---

# A six-row list-tabular metric slide is cut at `venue: huddle`, and `feybon lint` says nothing

why now   — `venue: huddle` sets larger type. Six rows then need more height than the slide has, and
            the last row is cut in half. The render marks the slide "Content clipped"; the linter,
            which an author runs before a render, passes the deck with no warning.
where     — `lib/layouts/inventory/list-tabular/`, and the capacity rules in
            `lib/authoring/lint-core.js`.
done when — either six short rows fit at `venue: huddle`, or `feybon lint` warns that they do not, with
            the number of rows that fit.
evidence  — a deck with `venue: huddle` and a `list-tabular, class=metric` slide of six one-line rows
            (`- Last year` with a value in code style, and so on), rendered to PNG: row 06 is cut and
            the badge shows; `feybon lint` prints "no errors or warnings".
verify    — tier 1 checker if a layout or a lint rule changes, because every deck reads them.
