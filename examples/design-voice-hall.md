---
marp: true
theme: indaco
pagination: true
venue: hall
header: "Lattice · the design voice at a hall"
---

<!-- @meta{layout=title, class=silent} -->

# In a hall, diagrams grow with the room

`venue: hall · the design voice`

The same flowchart as `examples/design-voice.md`, with the deck set for a hall.

---

<!-- @meta{layout=diagram} -->

`venue: hall · 30.7 px labels`

## Labels grow with the room.

```mermaid
flowchart LR
  A[Lead captured] --> B[Qualified]
  B --> C{Fit?}
  C -->|yes| D[Proposal]
  C -->|no| E[Nurture]
```
