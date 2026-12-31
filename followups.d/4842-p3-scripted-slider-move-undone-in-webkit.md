---
origin: 4842
priority: P3
recorded: 2026-12-31
area: website
severity: low
deferred: off-path — the fix covers a scroll reported late; here the page really scrolls just after
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4842
---

# In WebKit, setting the Concepts page's Explode slider by script can be undone when it is partly off screen

why now   — whether a finger on an iPhone can cause it is unknown. If it can, the slider jumps back as in #4842.
where     — `docs/src/components/model/ConceptWalkthrough.astro`: the page scrolls to show the slider, and that scroll takes control back.
done when — a real iPhone or a Simulator run shows it cannot happen by touch, or it is fixed with a test.
evidence  — Playwright WebKit on Linux: 10 of 15 on `main`, 12 of 15 with #4842.
verify    — one iPhone Simulator run that drags the slider while half of it is under the screen's edge.
