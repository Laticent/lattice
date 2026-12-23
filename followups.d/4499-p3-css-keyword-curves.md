---
origin: 4499
priority: P3
recorded: 2026-12-23
area: website
severity: low
swimlane: engineering/motion.md
deferred: off-path — #4499 fixed Tailwind transitions that name no curve; these are plain CSS rules that name a keyword curve, a different and larger sweep, and the motion gate does not read keywords
source: https://github.com/Laticent/lattice/pull/4499
---

# Move plain CSS keyword curves onto the motion tokens

106 plain CSS `transition` values in `docs/src` name a keyword curve (`ease`, `ease-out`, `ease-in-out`), not a
token. Most are on the library demo pages (`pages/libraries/*/index.astro`, 64 of them), then `styles/components.css`
(9), `playground.css`, `landing.css`, `catalog.css` and `guided-tour.css` (4 or fewer each). The CSS keywords are
weaker curves than the house ones (motion.md §3, rule 1), so these fades and lifts feel softer than the rest of the
chrome. Find them with:

    grep -rnoE --include=*.css --include=*.astro --include=*.tsx --include=*.ts "[0-9.]+m?s ease\b(-in-out|-out|-in)?" docs/src

done when — each names `var(--ease-out)` (entering, leaving, hover, press) or `var(--ease-in-out)` (moving on screen),
and the motion gate fails a keyword curve in a transition, so they cannot come back.
