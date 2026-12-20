---
origin: 4405
priority: P3
recorded: 2026-12-20
source: https://github.com/Laticent/lattice/pull/4405
area: engine
severity: low
swimlane: engineering/decisions/2026-11-22-segno-completion-plan.md
deferred: off-path — the Segno pipeline's P7 has not flipped; until a render path reads Segno's inline pass, moving the runs onto it ships about 7.4 KB gzipped to the lint core and 10 KB to the Studio's eager chunk
---

# Build a title's runs from Segno's inline pass once P7 puts it on the render path

why now   — a title's runs and text come from the kernel's own inline scanner (lib/core/title-runs.mjs), a third inline
            grammar beside markdown-it and Segno. #4405 chose it because Segno's InlineParser would cost the lint core
            7.4 KB gzipped and the Studio's eager JavaScript about 10 KB before P7 (decision note §2). Once P7 renders
            from Segno, the scanner is duplicate code. With it, decode entities: `## Alpha &amp; omega` reads
            "Alpha &amp; omega" in a title's text and runs while the slide draws "Alpha & omega" (three repository
            headings); Segno's tape marks each entity (`text_special`, `SPECIAL_ENTITY`).
where     — lib/core/title-runs.mjs: replace the scan with a walk of Segno's inline tape, as
            test/unit/core/title-runs.oracle.mjs already does; keep `titleForms`' cache, `titleStats` and the run shape.
done when — title-runs.mjs reads Segno's tape, the oracle test is the unit test, entities decode, and the lint-core and
            Studio eager bytes are measured on the PR.
evidence  — the oracle test green on the repository corpus and the seeded titles with no lookahead exclusion; the
            route-budget numbers on the PR.
verify    — tier 1: `node --test test/unit/core/title-runs.test.js`.
