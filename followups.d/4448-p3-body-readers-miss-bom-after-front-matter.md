---
origin: 4448
priority: P3
recorded: 2026-12-21
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-lente-code-complete-plan.md §2
deferred: off-path — #4448 moves deck-lint onto Lente without changing what its callers pass (a stripped body); same count as main
source: https://github.com/Laticent/lattice/pull/4448
---

# The Studio's body readers read a byte-order mark after the front matter as the file's own

why now   — `---\nx: 1\n---\n\uFEFF# A\n---\n# B\n`: the engine reads the mark as text, so `# A\n---` is one paragraph
            and its underline. Lente's deck mode (the coach, the chat, the outline) agrees: one slide. deck-lint's
            `splitSlides(stripFrontMatter(src))` is handed the body alone, `writtenSlideSpans(body, { body: true })` cannot
            tell that the mark followed front matter, and reads two slides. A lint finding's slide number is then one off
            the coach's and the chat's on this shape. The same on main (the old cutter read the body the same way).
where     — docs/src/lib/deck-lint.ts `splitSlides` and `slideRanges` and their callers (about 40, all
            `splitSlides(stripFrontMatter(src))`); lib/core/lente-host.mjs `writtenSlideSpans` body mode.
done when — deck-lint takes the whole deck (or a body-start offset) and its slides equal deck mode on that shape.
evidence  — a unit test on the shape above: deck-lint's slides equal `writtenSlideSpans(src)`.
verify    — the docs vitest suite; the corpus diff stays at 0 (no committed deck has the shape).
