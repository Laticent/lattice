---
"@laticent/lattice": patch
---

A reference-style link inside a pane now renders as a link, as it does anywhere else on a slide. `See [the report][q3].` in a `columns` or `rows` pane, with `[q3]: https://…` defined anywhere in the deck, used to print the brackets as text; it now links to the definition, in the pane's body and in its `###` title. The first definition of a label wins, as on a slide, and a label with no definition stays text.

Lattice Studio's slide preview now draws a reference link whose definition sits on another slide, on any slide, panes included. It used to show the brackets as text there, while the export drew the link.
