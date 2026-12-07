studio: +59
The Studio's tag-color picker gains the `accent` word (docs/src/components/studio/deck-axes.ts, +4) and
its glyph (option-glyphs.tsx): `accent` takes the single accent chip, and `color` now draws three
categorical hues, which is what it does on list-steps (+35). The Tag rows label it "Accent" and
their help names the real option labels (card-tag-rows.tsx, +20). Given back first: the glyph's
`var(--accent)` fallbacks went, since the site root always defines --cat-1..3 (6 bytes). Measured
locally with docs/scripts/measure-route-base.sh against origin/main 850cdf5c.
