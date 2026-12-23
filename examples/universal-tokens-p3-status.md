---
marp: true
palette: indaco
size: hd
pagination: true
header: "Lattice · universal token system"
footer: "Phase 3 — status + diagram lifecycle"
---

<!-- @meta{layout=title, header="", footer=""} -->



# Two honest axes, not three muddled ones.

`Universal token system · Phase 3`

*One status vocabulary for the whole engine — and a separate, semantic name for the diagram lifecycle it was tangled with.*

---

<!-- @meta{layout=cards-grid} -->

## Status is not lifecycle.

- Status axis
  - `--status-pass` / `-warn` / `-fail` / `-info` / `-mute` — one vocabulary shared by the state-discs and the charts.
- Diagram lifecycle
  - `--mermaid-active` / `-done` / `-critical` — gantt task states, named for what they mean.
- Annotation
  - `--mermaid-today` (the today line) and `--mermaid-note` (aside surfaces).
- Why split
  - A gantt "in-progress" tone is not a "warn". Forcing them into one set was the magic; two axes is the truth.

---

<!-- @meta{layout=checklist} -->

## Status axis — the state-discs.

- [x] Signal taxonomy ratified
- [x] Decision log live in staging
- [-] Pilot teams trained, two still circling back
- [ ] Exec sponsor confirmed for launch comms
- [/] Legacy export path — waived for v1

---

<!-- @meta{layout=diagram} -->

`01 · Gantt`

## Diagram lifecycle — active, done, critical.

```mermaid
gantt
  title Plan
  dateFormat YYYY-MM-DD
  section Build
  Design   :done,   d1, 2026-01-01, 10d
  Develop  :active, d2, after d1, 15d
  Review   :crit,   d3, after d2, 5d
```

> Bars read `--mermaid-done` / `--mermaid-active` / `--mermaid-critical` (each with its paired `-mark` stroke); the today line reads `--mermaid-today`.

---

<!-- @meta{layout=diagram} -->

`02 · Sequence + note`

## Annotation — note surface and today highlight.

```mermaid
sequenceDiagram
  participant U as User
  participant S as Service
  U->>S: request
  Note over S: decision logged on close
  S-->>U: response
```

> The note surface reads `--mermaid-note`; its border borrows the `--mermaid-today` highlight — value reuse made explicit, not hidden.

---

<!-- @meta{layout=closing, header="", footer=""} -->



## One status vocabulary; an honest lifecycle.

`Phase 3 of 7 · see engineering/decisions/2026-06-11-universal-token-system.md`
