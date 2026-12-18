---
---

A 🚦 card is now planned before the code, so the first card is usually the last.

- The PR body carries a `## Proof plan` table written before the code: each claim, the surface that
  must prove it, and the level the session can reach alone. A checker at low effort reviews it.
- `npm run card` reads the plan from the PR body (or `--body <file>`) and refuses a card that skips a
  claim, or gives a device, person or post-merge claim no owner steps that say how to reply. It also
  needs `first_grade` and a checker's `code_review`, and reads `raised` as `none` or `N rounds`.
  Below VERY HIGH, `raised: none` stands when only the owner or a device can raise the card.
- `/confidence` in the command center shows each PR's first card level, first grade, raise rounds
  and misses, and one tally line over open and recently merged PRs.
