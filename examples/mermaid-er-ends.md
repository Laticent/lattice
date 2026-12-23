---
marp: true
palette: indaco
pagination: true
header: "Lattice · Mermaid ER ends"
---

<!-- @meta{layout=title, class=silent} -->

# An ER line ends in the notation it means

`Diagram · Mermaid ER relationship ends`

A crow's foot draws as three open prongs, and a "zero" ring stays hollow on a light or a dark slide. Before this fix the prongs filled into a solid wedge that read as an arrowhead, and the ring turned into a white dot on dark.

---

<!-- @meta{layout=diagram} -->

`01 · Every cardinality, both ends`

## Each end of a line says how many rows can join.

```mermaid
erDiagram
  direction LR
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  PRODUCT |o--o{ LINE_ITEM : "appears in"
  ACCOUNT |o--|| CUSTOMER : owns
```

The ring means zero, the bar means one, and the three prongs mean many.

---

<!-- @meta{layout=diagram} -->

`02 · Ends beside attribute tables`

## Attribute tables keep their rows, and the ends stay open.

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER {
    string name
    string email
  }
  ORDER {
    int id
    date placed
  }
```

The zero-or-many end on ORDER shows a hollow ring and three prongs in both color modes.
