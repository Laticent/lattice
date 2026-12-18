---
origin: 2361
priority: P3
recorded: 2026-09-25
area: docs
severity: low
swimlane: engineering/decisions/README.md
---

# Decision notes carry a status but no type, and statuses rot

why now   — 67 notes from May–July still read `proposed`, and some say "decided" in the body.
            Proposals, records, specs and scoping notes share one lifecycle, so nothing expires a
            proposal or flags a record edited into agreement (audit §10).
where     — `engineering/decisions/README.md` §Status lifecycle, `tools/build-decisions-index.js`.
progress  — 2026-12-11: on `main` at 03580ff2a no note carries `type:`, 148 notes read `proposed`
            and 67 of them are from May–July (was 71).
done when — the owner decides whether to add a `type:` field, and the stale statuses are swept.
evidence  — the index diff.
verify    — owner decision for the field (a canonical doc's meaning); the sweep is tier 0.
