---
origin: 4353
priority: P2
recorded: 2026-12-20
area: engine
severity: medium
swimlane: engineering/architecture.md
deferred: large — about 200 spread pushes across lib/engine, lib/core, lint-core and the plugins, on the canonical render path
source: https://github.com/Laticent/lattice/pull/4353
---

# A slide with tens of thousands of tokens crashes the render with a stack overflow

why now   — A deck whose one slide holds a table of about 60,000 cells stops the render with `RangeError: Maximum
            call stack size exceeded`, on `main` and on #4353 alike. `dst.push(...src)` passes every token as a
            call argument. The first sites hit are `lib/core/panes.js:521` (`out.push(...group)`) and, once that
            is fixed, `lib/engine/slides.js:239` (`out.push(open, ...slideTokens, close)`). Fixing one only moves
            the crash to the next.
where     — every `push(...<token array>)` on the render path: `grep -rn "push(\.\.\." lib` (lint-core.js has 121,
            panes.js 7, chart-narration.js 8, runtime/index.js 5, and more).
done when — a deck with one 1,000-column table of 60 one-cell rows renders to a PDF, and a lint rule or test
            keeps a spread push of a token array off the render path.
evidence  — `.scratch/mi-bigtables.md` from #4353's session (two 1,000-column tables): both versions throw the
            RangeError; the main build was main's ported paths with markdown-it 14.3.3.
verify    — render that deck with `node lattice.js`, on the fix and on main; the fix exits 0, main throws.
