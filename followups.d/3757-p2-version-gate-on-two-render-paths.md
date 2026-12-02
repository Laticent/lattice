---
origin: 3757
priority: P2
recorded: 2026-12-02
area: engine
severity: low
swimlane: engineering/decisions/2026-12-02-lfm-versions-migrate-dont-emulate.md §5, §8
deferred: off-path — the gate belongs with migrate()'s hook point (§5), which needs the upgrade library; no deck has another major today, and lib/engine and the command line already refuse one
source: https://github.com/Laticent/lattice/pull/3757
---
# Gate the LFM version on the markdown-it and runtime render paths

why now   — HARD RULE #1: only lib/engine and lattice.js call lfmRefusalOf. The markdown-it integration and
            lib/runtime render a deck of another major, or with a malformed lfm: line, as LFM 1.0.
how       — call lfmRefusalOf at the same point in both paths, show the engine's refusal slide, and carry the
            migrated text into state.env.markdown once the upgrade library exists (record §5).
done when — a deck with `lfm: 2.0` or `lfm: two` shows the engine's refusal slide under the markdown-it integration and lib/runtime, with a test on each path.
