studio: +409
The preview's deck-context checks keep each slide's answers by the slide's text (a segment cut and two small memos in
single-slide-render.ts and slice-equivalence-core.mjs), so a keystroke re-checks one slide instead of the whole deck:
the render bridge drops about 20 ms per key at 300 slides and 29 ms at 1,000 on the census harness.
Given back first: the one-entry memo of the whole answer, which only the diagnostic's second call could hit.
