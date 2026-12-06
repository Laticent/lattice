---
origin: 3877
priority: P1
recorded: 2026-12-06
area: engine
severity: high
swimlane: spec/LTT-1.0.md
deferred: off-path — ga:1.0 (owner, 2026-12-06); #3877 only restates spec levels; reconciling the LTT field set touches battuta, its fixtures and every reader
source: https://github.com/Laticent/lattice/pull/3877
---

# LTT 1.0 names `unit`, `start`, `hold`; the reference writes `startMs`, `holdMs` and no `unit`

why now   — LTT §1 says a file names its unit in `unit` and every time field is `start`, `end`, `duration`,
            `hold`, …; a validator MUST refuse an unknown `unit`. The reference (`docs/src/lib/battuta/`)
            uses `startMs`, `holdMs`, `durationMs`, has no `unit`, and `validate.ts` and `ltt.schema.json`
            never mention `unit`. The conformance fixtures follow the code
            (`conformance/deck-captions-only.json`: 15 `startMs`, 0 `"start"`). A second implementation
            built from the spec cannot read Lattice's files.
where     — `spec/LTT-1.0.md` §1, `docs/src/lib/battuta/{validate.ts,ltt.schema.json,encode.ts}`, the fixtures.
done when — spec, schema, validator and fixtures name one field set, and a validator refuses an unknown
            `unit` with a case for it.
