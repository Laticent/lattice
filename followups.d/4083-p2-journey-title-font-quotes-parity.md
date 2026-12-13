---
origin: 4083
priority: P2
recorded: 2026-12-12
area: engine
severity: medium
deferred: off-path — found by running the a11y demo deck through the host-parity spec; it is a Studio/CLI parity defect in Mermaid journey, present on main, unrelated to the a11y palettes
swimlane: engineering/decisions/2026-10-16-player-as-library-audit.md
source: https://github.com/Laticent/lattice/pull/4083
---

# Mermaid journey's title font quotes differ between the Studio and the CLI player

why now   — `PARITY_DECKS` on a deck with a `journey` diagram fails byte parity even with PR 4055's fixes: the
            journey title's `font-family` presentation attribute is written with single quotes by the CLI
            (`'Outfit', 'Lattice Symbols', …`) and with `&quot;` by the Studio. Reproduced on main plus 4055's two
            commits with examples/a11y-dark-side.md re-themed to indaco. No corpus deck has a journey, so the
            nightly cannot see it.
where     — the font family string each host hands Mermaid (the CLI's offline token reader vs the Studio's
            computed-style probe); see engineering/mermaid.md, player-bake section.
done when — a journey deck is in the parity corpus and passes byte for byte.
evidence  — PARITY_DECKS=<journey deck> green on both hosts.
verify    — docs: PARITY_DECKS=a11y-dark-side npx playwright test e2e/player-host-parity.spec.ts --project=player-parity
