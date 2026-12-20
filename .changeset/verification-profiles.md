---
---

A PR's proof plan now starts from the kind of work it is, so the proofs that kind always needs are planned on day one.

- `engineering/workflow/pre-merge-card.md` §Verification profiles holds one row per kind of work (export, slide layout,
  engine, Studio UI, CI, workflow tooling and more): its fixed proofs, the ceiling a session reaches alone, the owner's
  steps and the probes to run first, written from every card on 1,114 PRs.
- `npm run evidence` names every kind a diff touches and prints the proof plan pre-filled from those rows. A diff that
  spans several kinds takes the union of their proofs, the strictest ceiling, and one `Interaction: A × B:` claim per pair.
- `npm run card` prints the kinds as a `kinds` row and refuses a multi-kind plan without its interaction claims (PRs
  opened before 2026-12-20 get a warning).
- `/confidence` tags each miss with its kind, so a kind that keeps missing gets a new probe in its row.
