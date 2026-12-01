---
"@laticent/lattice": patch
---

The component gate now reads a stylesheet the way the browser does, so a Studio component can no longer style other
slides through a rule the gate misread:

- **Rule boundaries.** It counted braces, so an escaped `\{` or a `}` inside a `(` block hid a rule's real end:
  `section.x .a{--q:\{} section{visibility:hidden}` passed, and the browser applied the second rule to every slide.
- **At-rules.** It entered only a literal `@media` or `@supports`. It now enters `@layer`, `@container`, `@scope`,
  `@starting-style` and `@document` too, by their real names (`@media(…)` and an escaped `@\6d edia` included), and refuses
  any other at-rule with a block, such as `@page` or `@view-transition`.
- **Nested rules.** It never read a rule nested inside another, so `section.x { & ~ section {…} }` reached every other
  slide. A nested rule must now stay inside its parent: `&:hover`, `& .a` and `.a` pass; `& ~ section` and
  `:root:has(&) section` are refused.
- **Scope.** The class must sit outside `:not()` and `:has()`, with no sibling combinator right after it:
  `section:not(.x)`, `:is(section.x, section)` and `section.x ~ section` are refused. `section:where(.x.a)` and
  `@scope (section.x) {…}` pass.
- **Shared names.** `@keyframes`, `@counter-style` and `@font-face` names must start with the component's name (`x-…`),
  and `@property`, `@font-palette-values` and `@position-try` names with `--x-…`: a component's `@property --color-text`
  turned every slide red.
- **Addresses.** The on-device check trims only what the URL parser trims, so `url("\a0 data:/../collect")` (a no-break
  space first) is now refused; the browser fetched it. An unquoted url with an escaped quote at each end
  (`u\72l(\"#f\")`) and an `image-set()` string holding quotes are read as the addresses they are.
- **Speed.** The gate is linear in the sheet: 16,000 rules took 5.3 seconds and now take milliseconds.
