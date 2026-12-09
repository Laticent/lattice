---
origin: 4011
priority: P5
recorded: 2026-12-09
area: docs
severity: low
swimlane: engineering/house-style.md §Notation
deferred: off-path — a prose sweep across docs image callouts never touch
source: https://github.com/Laticent/lattice/pull/4011
---

# Prose spells a dimension `2x2` and `2×2`

why now   — § Notation says a dimension in prose uses `×`; identifiers keep `x` (`matrix-2x2`).
            The docs use `2x2` 32 times and `2×2` 15 times.
where     — `grep -rnE '\b[0-9]+x[0-9]+\b' --include=*.md lib design` (skip identifiers and pixel sizes in code).
done when — Prose dimensions read `×`; identifiers, class names and CLI values are unchanged.
evidence  — The census in `engineering/decisions/2026-12-09-image-callouts.md` § 8.
verify    — The grep above returns only identifiers.
