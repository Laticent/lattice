---
origin: 4053
priority: P3
recorded: 2026-12-12
area: imagery
severity: low
swimlane: engineering/decisions/2026-12-09-image-callouts.md
deferred: off-path — placement and lint of a target the author put under the slide's words; PR #4053 is already large and does not change it
source: https://github.com/Laticent/lattice/pull/4053
---

# A callout whose target lies under the slide's words is hidden, but the key still lists it

Found driving the Studio for PR #4053. On a full-bleed picture with a title card, a callout whose region lies under
the card (`{Hills, x=20-45, y=62-80}` on `sample:photo-square.jpg`, `typography: editorial`) draws its mark and pin
number under the card, because the slide's words paint above callouts (content plane, words later in source). The key
still lists "2 Hills", so the reader looks for a number they cannot find. Probably on main too (not checked).

Start from the obstacles the placer passes (`lib/transformers/picture-callouts-place.js`, the text card rect) and the
lint rules in `lib/authoring/lint-core.js`: either warn the author that a target sits under the slide's words, or move
the number to the visible edge of the mark.

done when — such a target either draws a lint warning naming the callout or shows its number on the slide, with a test
that fails before the fix.
