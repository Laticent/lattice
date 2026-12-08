---
name: review-break-it
description: Use after a component looks right with friendly content: feed it the worst real content (long words, empty values, huge numbers, many items, other scripts) and fix every way it breaks.
---

# Break it with worst-case content

A component that only works with the demo copy is not done. Try each case below, render it, and look.

## The cases

| Case | Try |
|---|---|
| Long | a 60-character word with no break, a 3-line title, a 2,000-word body |
| Short | one character, one item, an empty string, a missing field |
| Many | 0, 1, 2, 7, 50 and 500 items, past any limit the design states ("up to three" gets four: data breaks the promise); a table 30 columns wide |
| Numbers | 0, negative, 1e12, 15 decimal places, a percentage over 100 |
| Scripts | German compounds, Arabic (right to left), Chinese, emoji, combining accents |
| Media | a missing image, a 10:1 panorama, a 1:10 strip, a transparent PNG on dark |
| Modes | dark, a color-vision palette, 200% zoom, the narrowest width you ship |
| Time | slow network, a font that has not loaded yet, a value that updates live |

## What counts as broken

- Text overflows, clips, overlaps another element, or wraps one word alone.
- A fixed element moves (see `review-jank`).
- Type shrinks below the reading size to fit.
- An empty state shows nothing, `undefined`, `NaN` or a raw key.
- Layout depends on content length where it should not (a column jumps width).

## The fix

Fix by design: truncate with a visible affordance, wrap, scroll a region, paginate, or set a
minimum and maximum. Never fix by shrinking type. Keep each case as a fixture so it stays fixed.

Sources: `engineering/jank.md`, `engineering/decisions/2026-06-06-layout-audit/README.md`.
