---
origin: 4316
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: off-path — the owner parked it as its own line of work (#4063, event 2a27495f); it changes exported bytes and needs renders for sign-off
swimlane: engineering/decisions/2026-11-23-cover-layout.md
source: https://github.com/Laticent/lattice/pull/4316
---

# Anchor light looks: `light` recolors an anchor, `divider subsection` takes the small centered layout

```text
  P3 · [no ticket] anchor light looks, its own line of work (owner: "Later, own line of work"; scope "Anchors only")
       seen      — `light` on a divider does two jobs today: it recolors the slide onto the bright canvas AND swaps the
                   layout to a centered h2 (divider.styles.css, the absorbed `subtopic`). Since #4316 every divider
                   opens a section whatever its look (lib/core/section-boundary.mjs), so `light` is a look word only;
                   the layout swap is the part that no longer fits it.
       why now   — not now: the owner parked it (#4063, event 2a27495f). The anchor redesign's rules apply
                   (2026-11-23-cover-layout.md:205–214: one color mode per deck, a slide may override; each anchor
                   has its own look per mode; the theme's brand panel is the anchors' identity).
       where     — the four anchors only: title, divider, topic, closing. `light` means recolor only on each;
                   `divider subsection` gives today's small centered layout (a proposal: no such variant exists yet).
       done when — each anchor recolors on `light` with no layout change, `divider subsection` exists and opens a
                   section like any divider, decks using `divider light` for the centered layout are migrated.
       evidence  — export bytes change: dark and light renders of real decks on every theme, to the owner first.
       verify    — the cover-layout redesign's review, plus one checker.
```
