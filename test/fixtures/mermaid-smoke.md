---
marp: true
palette: indaco
size: hd
pagination: false
---

<!-- @meta{layout=title} -->

# Mermaid smoke test

A single trivial flowchart used by the Mermaid integration test. Kept
small so the test stays fast (one diagram ≈ 3-5 s through mmdc).

---

<!-- @meta{layout=diagram} -->

## A to B

```mermaid
flowchart LR
  A[Start] --> B[End]
```
