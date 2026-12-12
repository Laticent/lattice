---
origin: 3045
priority: P1
recorded: 2026-11-06
area: infra
severity: medium
swimlane: engineering/decisions/2026-11-06-flaky-tests.md §How the rule is held
deferred: large — the F3-F9 sweep: about 98 real hits left, all in docs/e2e; each rewrite needs its own evidence that the test still fails on the bug it guards
---

# Finish the F3-F9 sweep: the flaky shapes no gate counts

why now   — HARD RULE #32's ratchet is done: `tools/flaky-test-baseline.json` is empty (#3384), so every fixed sleep,
            stopwatch and unseeded random the gate can count is gone. What is left is the shapes no line shows: F3
            read-once, F4 deadlines, F6 network, F7 shared state, F8 the machine, F9 retries
            (`engineering/decisions/2026-11-06-flaky-tests.md`, the F1-F10 table). A flaky test ejects good PRs from the
            merge queue and teaches every session to re-run instead of fix.
where     — the census of 2026-12-12 (PR #4069's body): about 1,260 grep candidates across `test/**`, `docs/e2e/**` and the
            colocated `docs/src` tests, judged by reading. Nearly all real hits are in `docs/e2e`:
            | folder | real | what |
            |---|---|---|
            | docs/e2e | 107 | F4 82 waits with a deadline under the 15 s expect floor; F9 18 toPass loops that retry an ACTION; F7 5; F3 1; F8 1 |
            | test/** (unit, integration, benchmark, helpers) | 0 | mkdtemp prefixes, readdir used for a set or a unique find, env writes in a one-file process, strings |
            | docs/src (colocated vitest) | 0 | the `waitFor` timeouts RAISE testing-library's 1 s default; the rest are strings |
            F6: no test reaches the network (the Marp suites run a pinned marp-cli). `SANCTIONED_E2E_SLEEPS` is empty.
            `test/unit/trama/radial.test.js` (F8, mtimes) was fixed on 2026-11-07 (content compare).
how       — one slice per PR, each from `main`; owner of the line: the 🧪 flake desk.
            S1 (#4069, done in its PR): `docs/e2e` F9, the 9 retries a test can fix alone (collage-lightbox ×3 and
               video-overlay-provider past the product's own time windows with `barriers.ts` `pastWindow`; lessons on
               island hydration; present-chart-card, saved-finish-export, model-spine one Escape per level;
               compose-math-html on `data-state="open"`), plus F8 present-bookends (pinned clock), F7 two PDF specs
               (per-test output paths) and F3 live-panel-calls (polled box).
            S2: `docs/e2e` F9, the 9 retries that need a PRODUCT signal, with the 29 inner-attempt deadlines inside
               them: collage-lightbox-present:69 (chart-detail bound), editor-completion-keys:72 (catalog loaded),
               library-plugins:75 (phone sheet settled), studio-fixture.ts:1194 `openSlideSettings` (mobile sheet),
               editor-lint-stale-pass:37 (bar re-fit), markdown-stress:837 and :861 (lint tooltip), quick-scroll:202
               (hover state), compose-fenced-code:238 (Compose editor settled). Each wants a ready attribute or event
               the page exposes, the F10 rule: fix the product, not the test. One PR, one docs rebuild for its arms.
               Done on #4115 for 7 of the 9, plus F3 after reloads (26 reload sites in 20 specs wait for the Studio to
               paint), and a test for the ⋯-menu Slide settings door.
               CARRIED: compose-fenced-code:238. Its flake needs a COLD build (about 1 cold run in 5) and its cause
               (what drops the caret while Compose settles: the skeleton swap, the catalog landing, or a resync) is not
               found yet; it wants a cold-build reproduction first. Also CARRIED: editor-completion-keys:72. With one press
               after a ready signal it failed 2 in about 300 runs (no menu, no note), cause unknown, so #4115 kept the old
               loop; issue #4120 holds the evidence.
            S3: `docs/e2e` F4, the two heavy files: collage-lightbox (16 positive waits at 5 s) and playground-stress (8).
            S4: `docs/e2e` F4, the other ~58 positive waits under the floor in ~40 files (list: run the census in
               #4069's body). Drop the override and inherit the 15 s floor; where the short deadline IS the claim
               ("within 2 s"), it is an F1 stopwatch: count work or use `page.clock`.
            For every rewritten test: a failing arm on a broken product line, repeat green alone, green under load,
            retries 0 (HARD RULE #34). A time window is waited out with `pastWindow` and the product's own constant,
            never pressed until it lands.
done when — S2-S4 are merged; no `toPass` in `docs/e2e` retries an action (a `toPass` that only polls a read is fine);
            no positive `docs/e2e` wait sets a deadline under the config's expect timeout without a `// flaky-ok:` reason;
            then this file is deleted.
evidence  — per PR: the census rows it clears, and for each rewritten test the failing-arm run, the repeat run and the
            loaded run.
verify    — re-run the census heuristics (#4069's body) on `main`; the counts above for the slice's rows read 0.
