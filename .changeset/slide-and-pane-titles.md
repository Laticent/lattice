---
"@laticent/lattice": minor
---

Every slide now has a title and every pane a heading. A slide's title is its own heading and a pane's heading is its `###`; a slide or pane with neither can take one in its record, which is never drawn: `<!-- @meta{layout=quote, title=Customer voice} -->`, `<!-- @meta{pane=chart, title=Revenue by line} -->`. The outline, a lens's address and the chat name a slide or pane by it.

A new lint warning, `title-missing`, names a slide with no title or a pane with no heading, and offers one from its own words: the eyebrow, else the layout's own label (a contact's name, a big number's figure and caption, a quote's attribution), else the opening words cut to six, else the component and where it sits (`Quote · slide 7`), so an offer always exists. `lattice lint` prints it. A person confirms every title, so Fix all leaves it alone. A pane's `###` is that pane's heading, never the slide's title. In the Studio, the source editor's card shows a text field prefilled with the offer and a Done button in place of a fix button. In Compose, a slide whose component has no title slot (a quote, a big number) shows a "Title · not shown" field where a drawn title would sit, filled with the offer and marked Suggested until you type; typing writes it after a short pause, and Escape puts back what it held. A pane's `###` is tagged "Heading", and a slide's own drawn `#` or `##` now sits in the same box, tagged "Title". The style buttons read "H1 Big title" and "H2 Title" (they were "Heading" and "Section"). The layout menu holds layout choices only.

The decks Lattice ships carry titles on their 161 untitled slides and 76 untitled panes; none renders differently.
