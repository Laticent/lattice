---
origin: 4011
priority: P4
recorded: 2026-12-09
area: docs
severity: low
swimlane: engineering/house-style.md §Notation
deferred: off-path — a register spelling is outside image callouts, and the owner rules on it
source: https://github.com/Laticent/lattice/pull/4011
---

# A register writes a percentage with `%`, a record writes a bare number

why now   — `engineering/house-style.md` § Notation now says a percentage in a record is a bare number
            (`nimbus=40`, `duotone=60`). Front-matter registers write `%` (`image-card: 65%`), so an author
            meets two spellings for one idea.
where     — `lib/base/base.registers.docs.md` (`image-card:` and any other `%` register);
            `grep -rn ': [0-9]\+%' lib/base/*.md`.
done when — Either registers accept the bare number too and the docs teach it, or § Notation records
            the register exception with its reason.
evidence  — The census in `engineering/decisions/2026-12-09-image-callouts.md` § 8.
verify    — `lattice lint` on a deck using each spelling; both read the same.
