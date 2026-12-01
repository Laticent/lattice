---
origin: 3596
priority: P2
recorded: 2026-12-01
area: engine
severity: high
swimlane: engineering/decisions/2026-10-22-segno-deck-pipeline.md
source: https://github.com/Laticent/lattice/pull/3729
deferred: blocked — the backstop changes which shipped sheets the gates accept; that is the owner's call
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
       swept     — P5c PR 2 (#3746) held every remaining Family A reader to the tokenizer and Chromium:
                   gateCss's rule walk moved (an escaped `\{` let a rule escape its class), the
                   engine's import patterns act only on real rules, css-scan's urlIsLocal and
                   vetrina's color check were fixed, and the rest were kept with reasons.
       open      — one owner decision: a fail-closed backstop that refuses a sheet whose raw text
                   (escapes decoded, comments included) holds more `url(` / `@import` /
                   `image-set(` than the tokenizer reads. It would catch a future grammar slip
                   whatever the grammar says, but as written it refuses 16 of 149 shipped sheets
                   (prose comments that mention `url(`), so it needs those comments reworded or a
                   scope of untrusted sheets only. Measured in #3746.
       also open — the component gate's scope test (layout/gate.js `partScoped`) asks only whether
                   `.name` appears in a selector, so `:is(section.x, section)`, `section:not(.x)`
                   and `section.x ~ section` pass and reach other slides (the #3746 red team). That
                   is selector semantics, not tokenization: the subject compound must carry the
                   class outside `:not()` and every `:is()`/`:where()` arm. Not reproduced at render.
       done when — the owner decides the backstop (adopt it, with reworded comments or an
                   untrusted-only scope, or close it), and partScoped reads the subject compound.
```
