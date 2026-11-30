---
origin: 3670
priority: P3
recorded: 2026-11-30
area: math
severity: low
deferred: off-path — KaTeX's hidden MathML mirror, not the symbols fallback #3670 adds
swimlane: lib/plugins/math/math.render.js
source: https://github.com/Laticent/lattice/pull/3670
---

# KaTeX's hidden MathML copy draws from system fonts

why now   — The #3670 sweep found examples/cat-ink-tier drawing 198 glyphs from FreeSans, Liberation Serif and
            DejaVu Sans: all inside `.katex-mathml` (`<math>`, clipped, invisible). Chrome lays it out in the host's
            math fonts, and a PDF may still embed them, so the file varies by host even though nothing visible does.
where     — the KaTeX output (`.katex-mathml`) and how the CLI/PDF path treats it.
done when — the CDP font report on cat-ink-tier lists no system font, or the mirror is proven to reach no PDF bytes.
evidence  — the CDP report (`CSS.getPlatformFontsForNode` over `section *`) before/after.
verify    — render examples/cat-ink-tier.md and run the report.
