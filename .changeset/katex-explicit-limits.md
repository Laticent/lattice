---
"@laticent/lattice": patch
---

A formula can no longer draw a box millions of em wide: math now renders with declared size and expansion limits on the command line, in the Playground and in the Studio.

KaTeX runs with `maxSize: 20` (em), `maxExpand: 500` and `trust: false`, from one declaration in the math plugin (`lib/plugins/math/shared/katex-limits.mjs`). The slide renderer passes them on every typeset, which reaches the command line's walled KaTeX, and the browser KaTeX bundle applies them last on every `renderToString` call, which covers the engine and the Studio's compose preview. Before, `maxSize` had no limit anywhere: the command-line wall caps memory, stack and time, not size, so `\rule{1000000em}{1em}` drew a million-em box on every surface. Macro expansions were already capped at KaTeX's default of 1000; the declared limit is 500. Every formula in the repository renders byte-identical under these limits (125 distinct typesets; the most any needs is 1.5em and 6 expansions), and the command-line PDFs of both math galleries and the three math examples are byte-identical before and after. Hostile cases hold the limits: a huge `\rule`, a huge `\kern`/`\hspace`, an expansion bomb, 600 expansions, a `javascript:` `\href` and a `</span><script>` breakout. Math in a Mermaid diagram label uses Mermaid's own KaTeX, which these limits do not reach yet.
