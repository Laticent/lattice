---
origin: 2361
priority: P3
recorded: 2026-10-06
area: engine
severity: low
swimlane: engineering/development.md
---

# Pin the blockquoted unclosed-comment shape in lint's linear-work test

why now   — found while timing #2564's header walk: a deck of N lines of `> <!--` took 286 ms at
            N = 1,000, 1.1 s at 2,000 and 4.5 s at 4,000. Untrusted deck markdown reaches lint in
            the Studio on every keystroke, which is the HARD RULE #22 concern. The time is now
            linear, but no test holds this shape: "the whole lint stays linear on
            unclosed-comment input" covers `a <!--`, `<!-- ` and `<!--` runs, not a blockquoted one.
where     — test/unit/components/lint-core.test.js, beside "the whole lint stays linear on
            unclosed-comment input"; the input is
            `'---\nmarp: true\n---\n\n' + '> <!--\n'.repeat(N)`.
progress  — 2026-12-11: on `main` at 03580ff2a, `lintText` from lib/authoring/lint.js (the live
            vocab) takes 49 ms at N = 1,000, 55 ms at 2,000, 52 ms at 4,000 and 68 ms at 8,000.
            The quadratic is gone; only the pin is left.
done when — that test counts work (`scanWork`) on the blockquoted input, as its neighbors do, and
            fails on a quadratic implementation.
evidence  — the test's failing arm against a reintroduced per-line rescan, then green.
verify    — tier 1 checker: lint-core is the shared kernel (#7) and this is a #22 surface.
