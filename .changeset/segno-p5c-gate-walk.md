---
"@laticent/lattice": patch
---

The component gate now finds a stylesheet's rules the way the browser does. It counted braces, so an escaped `\{` or a
`}` inside a `(` block hid a rule's real end: `section.x .a{--q:\{} section{visibility:hidden}` passed the gate, and the
browser applied the second rule to every slide. It now reads the shared CSS tokenizer and refuses that rule as unscoped.
A url written unquoted with an escaped quote at each end (`u\72l(\"#f\")`) is now read as the address it is, not as a
`#f` fragment.
