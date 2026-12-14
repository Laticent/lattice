---
"@laticent/lattice": minor
---

Every slide and every pane now has a title. A slide's title is its heading and a pane's is its `###`; a slide or pane with neither can take one in its record, which is never drawn: `<!-- @meta{layout=quote, title=Customer voice} -->`, `<!-- @meta{pane=chart, title=Revenue by line} -->`. The outline, a lens's address and the chat name a slide or pane by it.

A new lint warning, `title-missing`, names a slide or pane with no title and offers a guess from its own words: the eyebrow, else the layout's own label (a contact's name, a big number's figure and caption, a quote's attribution), else the opening words cut to six. `lattice lint` prints the guess. A person confirms every title, so Fix all leaves it alone. In the Studio, the source editor's card shows a text field prefilled with the guess and a Done button in place of a fix button, and in Compose the layout menu shows a Title field on any slide with no heading, prefilled with the guess and marked as one until you type. What you type applies to the slide as you type it, like every other choice in the menu; Done, tapping outside or Back keep it, Undo takes it back, and Escape in the field puts back what it held.

The decks Lattice ships carry titles on their 161 untitled slides and 76 untitled panes; none renders differently.
