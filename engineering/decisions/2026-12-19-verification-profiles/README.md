# Verification profiles: the dataset

`cards.jsonl` holds every 🚦 pre-merge card on the 1,114 PRs whose first card was posted from 2026-10-28 (when the
raise loop began) to 2026-12-18, read once from GitHub on 2026-12-19, so no one has to re-read the cards. One line
per PR: number, title, merge date, the files it touched, and each card's level, `confidence`, `raise it` and `raised`, and
`first grade` and `ceiling why` / `ceiling takes` / `ceiling who` where the card had them, in posting order.

`node profile.mjs` sorts each PR into a kind of work by its files (its first matching kind) and prints, per kind, how often the first card was
VERY HIGH, how often it was right first time, rounds per PR, and what most often limited and then raised the card.
The causes come from keywords in the card text, so they are approximate.

The kinds come from `tools/work-kinds.js`, the same path rules `npm run evidence` uses. This folder is the appendix
of `engineering/decisions/2026-12-19-verification-profiles.md`; the profiles it fed are the table in
`engineering/workflow/pre-merge-card.md` §Verification profiles.
