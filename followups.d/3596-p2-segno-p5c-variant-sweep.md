---
origin: 3596
priority: P2
recorded: 2026-12-01
area: engine
severity: high
swimlane: engineering/decisions/2026-10-22-segno-deck-pipeline.md
source: https://github.com/Laticent/lattice/pull/3729
deferred: off-path — the remaining #22 readers are Segno P5c's second PR (the census order in the pipeline note §P5c)
---

# Ten #22 holes closed in #3729; sweep the remaining CSS readers for their variants

```text
  P2 · [no ticket] 🛡️ security desk: variant sweep after the ten P5c holes
       fixed     — PR 3729, each confirmed in Chromium before and after:
                     1. css-comments.mjs opened a comment at `\/*` (an escaped `/`) and masked
                        the rest of the sheet, so a remote url() passed gateCss with no finding.
                     2. sanitize-diagram-svg.mjs cut each `@import` once; the cut spliced a new
                        live `@import url(…)` from `@im@import x;port url(…);`.
                     3. decl-value-safe.js balanced `(` but not `[`; an open `[` dropped the
                        engine's later declarations on the slide.
                     4. the Segno CSS grammar read `\` + newline as an escape in a name, so
                        `\<newline>url(/*` hid a later remote url() from the gates (red team).
                     5. sanitize-diagram-svg.mjs passed a remote url() through; it fetched
                        from a Mermaid label (red team, pre-existing).
                     6. the grammar read `1url(` and `éurl(` as `url(`, so `#")` was a phantom
                        fragment whose quote hid a later remote url() (red team).
                     7. the first dimension rule took a `.` with no digit: `1.url(/*` (red team).
                     8. `top` read `#` as text, so `#url(#")` hid a fetch from gateCss (grader).
                     9. no rule read the CDO `<!--`, so `<!--url(/*` hid one (grader).
                    10. a plain `url(#")")`, a bad url to the spec, kept a later remote url() live in
                        Chromium past every reader here (checker). Gates and diagram sanitizer now
                        refuse any bad url (`cssBadUrls`); `a\0url(#")` is one too.
       the class — a CSS reader that (a) misreads escapes, (b) edits text in one
                   pass, so a cut can join the two sides, (c) tracks one block kind of three, or
                   (d) reads a token boundary before `url(` that CSS does not.
       next      — P5c's second PR holds each remaining Family A reader (layout/ai.js `nextOpen`,
                   plugin-css.mjs `scopeSheet`, door-attr.mjs, themes.js, css-url.js, the docs
                   color checks, css-scan's rule regexes) to the tokenizer with a seeded
                   differential, checking exactly these four shapes.
       also      — css-scan's `urlIsLocal` strips a quote pair from an UNQUOTED url's decoded
                   value, so `u\72l(\"#f\")` reads as the fragment `#f` where the browser fetches
                   the relative path `"#f"` from its own origin (same-origin, not off-device; found
                   by the #3729 differential's corpus).
       done when — every Family A row in the pipeline note reads "moved" or "kept, reviewed",
                   each with its differential.
```
