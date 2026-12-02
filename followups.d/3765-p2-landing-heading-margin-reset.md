---
origin: 3765
priority: P2
recorded: 2026-12-02
area: website
severity: medium
swimlane: engineering/decisions/2026-12-02-home-redesign.md §15
deferred: off-path — the rule is shared by the Studio, Playground, catalog and component pages
source: https://github.com/Laticent/lattice/pull/3765
---

# An unlayered heading reset in landing.css silently cancels every heading's margin utility

why now   — `docs/src/styles/landing.css` sets `h1, h2, h3 { margin: 0 }` unlayered, and an unlayered
            rule beats every Tailwind utility (they sit in `@layer utilities`). So `mb-3.5`, `mb-2` and the
            like on a heading do nothing: headings sit flush against the text under them. The owner saw it
            on a phone (#3765). That PR turned the home page's heading margins into padding, which the
            reset does not touch; every other page that loads landing.css still has dead margins.
where     — landing.css (the `h1, h2, h3` rule); pages that load it: studio, playground, components,
            catalog, comparison, features, gift.
done when — the margin reset lives in `@layer base` (font, color and tracking may stay unlayered), and
            each page above is screenshotted before and after at 1440, 820 and 390 px with every
            heading's spacing as its classes intend.
evidence  — the home page at 390 px before #3765's fix: "The same deck, without installing anything."
            touches its lead paragraph although the h2 carries `mb-3.5`.
verify    — `grep -n "margin: 0" docs/src/styles/landing.css` shows no unlayered heading reset; the
            screenshots above.
