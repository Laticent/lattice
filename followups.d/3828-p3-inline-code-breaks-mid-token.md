---
origin: 3828
priority: P3
recorded: 2026-12-05
area: website
severity: low
deferred: off-path — the docs framework's inline-code wrapping on every page, and not a one-rule fix: a hyphen is a line-break opportunity in CSS, so only `white-space: nowrap` stops `--div-N` splitting, and that makes a long path overflow at 390px. Choosing the trade-off is site-wide design work
swimlane: engineering/visual-review.md
source: https://github.com/Laticent/lattice/pull/3828
---

# Inline code on docs pages breaks in the middle of a token name

```text
  P3 · [no ticket] inline code wraps mid-token on docs prose pages
       why now   — /spec/theme/ at 1440 wraps `--div-N` as "--div-" / "N" and `--bg` as "-" / "-bg" at
                   a line end. A token name split at a hyphen reads as two names. Every docs page with
                   inline code wraps the same way: no site stylesheet sets it, so it is the docs
                   framework's default. A hyphen is a break opportunity, so `white-space: nowrap` is the
                   only CSS that keeps a token whole, and it makes a long path overflow at 390px.
       where     — docs/src/styles/ (an inline-code rule for prose pages).
       done when — inline code in docs prose breaks only where it has no room at all (a long path at
                   390px), never at the end of an ordinary line.
       evidence  — /spec/theme/ and /spec/lfm/ at 1440, 820 and 390, before and after.
       verify    — tier 1 checker; the axe-site and site-chrome e2e specs at three widths.
```
