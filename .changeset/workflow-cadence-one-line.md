---
---

Fewer, calmer questions for the owner (owner, 2026-12-06, Workflow 1.0):
- The command center asks one merge dialog per check-in, at most every 3 hours, or sooner when 5 PRs are ready or one has waited 4 hours. A `card ready` line alone opens no dialog.
- "Raise or merge?" offers "raise" only when the card's ceiling says an agent can raise it; otherwise it is merge or hold, asked once.
- A dialog cut off by a restart is asked again: `tools/ask-once.mjs` counts only a dialog the owner answered, and `tools/merge-question.mjs` keeps a built question pending until `--answered`, so a lost one stops blocking after 30 minutes.
- Workers send one-line messages: `card ready #N <sha>`, `ask #N`, the one `🧱 blocker` line with its five fields, and `done`. The command center reads the card on the PR and never forwards a worker's words.
