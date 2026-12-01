---
origin: 3722
priority: P3
recorded: 2026-12-01
area: math
severity: medium
swimlane: lib/plugins/math/math.docs.md
source: https://github.com/Laticent/lattice/pull/3722
deferred: off-path — equation numbering is math layout, not the style loader; #3722 checked the rule still reaches the page and renders the same as main
---

# Numbered display equations all read (1), and the number overlaps the equation

```text
  P3 · [no ticket] make \begin{equation} number 1, 2, 3 and sit clear of the equation
       why now   — found while proving PR 3722 kept KaTeX's counter: a slide with two
                   $$\begin{equation}…\end{equation}$$ blocks renders "(1)" on both, and the
                   number is drawn over the equation's right end. The page carries
                   body{counter-reset:katexEqnNo mmlEqnNo} and .eqn-num:before increments it,
                   so something between body and the equation scopes the counter (a
                   `contain: style`, or a counter-reset on a wrapper). main's sheet renders the
                   same slide pixel-identically, so this predates 3722.
       where     — lib/plugins/math/math.styles.css, the math layout and section containment
                   (grep -rn "contain:" lib/base lib/components/math).
       done when — two numbered equations on one slide read (1) and (2), the number sits in its
                   own column, and a gallery or fixture slide pins it.
       evidence  — a render of that slide before and after.
       verify    — tier 1 checker.
```
