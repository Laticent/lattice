---
origin: 3877
priority: P2
recorded: 2026-12-06
area: engine
severity: medium
swimlane: spec/THEME-1.0.md
deferred: off-path — ga:1.0 (owner, 2026-12-06); #3877 only restates spec levels; this is a CLI behavior change with its own tests
source: https://github.com/Laticent/lattice/pull/3877
---

# The CLI refuses a deck whose `theme:` it does not know

why now   — THEME §2 and LFM §4.2 say a renderer MUST render an unknown theme with `cuoio` and MUST NOT
            refuse the deck. `lattice.js:1514-1520` prints `error: palette not found: <name>` and exits 1
            (documented at `lattice.js:454` and `lib/core/deck-settings.js:96`). The engine already falls
            back (`lib/engine/slides.js:348`).
where     — `lattice.js` palette resolution; the `onUnknown` note in `lib/core/deck-settings.js`.
done when — `lattice <deck>` with `theme: nosuch` renders in `cuoio` with a warning on stderr and exits 0, and a
            test fails if it refuses (unless the owner instead keeps the CLI refusal and the spec gains an
            exception: the ❓ card on #3877).
