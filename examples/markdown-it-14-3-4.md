---
marp: true
palette: indaco
pagination: true
header: "Lattice · markdown-it 14.3.4"
---

# Inputs that now read differently

markdown-it 14.3.4 changed how its parser treats three edge cases. No committed deck uses any of them; this deck uses the two a slide can show.

- A no-break space inside an HTML tag
- Reference links that expand past the document's link budget
- A table that autocompletes past the document's cell budget

---

## A no-break space inside a tag

The tag below has a no-break space (U+00A0) between `mark` and `class`.

Here is a <mark class="x">marked phrase</mark> in a sentence.

On 14.3.3 it reads as HTML. On 14.3.4 only space, tab and line ending separate a tag's parts, so the tag shows as text.

---

## Reference links past the budget

Each `[r]` expands to a 1,021-character address. A document may spend about 100,000 characters on them.

[r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r] [r]

On 14.3.3 all 110 are links. On 14.3.4 the first 97 are links and the rest show as text.

[r]: https://example.com/budget/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa

---

## A table past the cell budget

14.3.4 stops a table once the document has autocompleted 100,000 empty cells. 14.3.3 stopped each table at 65,536.

Either limit takes tens of thousands of cells on one slide, and Lattice cannot render a slide that large on either version. So no deck's exported bytes change for this input.
