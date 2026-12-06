---
origin: 3666
priority: P4
recorded: 2026-12-05
area: diagram
severity: low
swimlane: lib/core/fence-refs.generated.js
deferred: off-path — #3666 S4 PR 3b moved the four tests into one generated table without changing what each one matches, because the owner's bar was a scan that refuses exactly what main refused; making them agree changes which blocks count as a diagram, which wants its own differential
source: https://github.com/Laticent/lattice/issues/3666
---

# The four ways a reader finds a runtime-drawn fence still disagree at the edges

why now   — PR 3b generated them side by side in `DRAWN` (lib/core/fence-refs.generated.js, from
            tools/build-plugin-registry.js `renderFenceRefs`), which makes the disagreement visible: `marks` (a class:
            `language-<fence>` anywhere, so `language-mermaidx` counts, plus the bare word), `info` (the linter's
            `^<fence>\b`, so `mermaidx` does not count), `opener` (the gallery gates' fence-shaped line, no boundary at
            all, so `mermaidx` counts), and the runtime's own source probe (`RUNTIME_DRAWN_SOURCE_FENCE`,
            `(?![\w-])`). The inversion review of PR 3b ranked it low: each test errs toward reading more, except the
            linter's, which only reports.
where     — tools/build-plugin-registry.js `renderFenceRefs` and `renderDrawn`; lib/authoring/lint-core.js (`LINT_DRAWN`);
            lib/core/fence-shaped-bodies.js; the runtime's selector in lib/runtime.
done when — one rule for "this info string or class names a drawn fence", taken from what the runtime actually draws,
            and all four generated from it; a test that runs `mermaid`, `mermaid-x`, `mermaidx` and `Mermaid` through
            each and expects them to agree.
evidence  — the PR 3b equivalence harness (every Markdown file, the fuzzers, the soups) rerun, with any verdict that
            moves listed and explained.
verify    — tier 2 checker: a security reader changes what it reads.
