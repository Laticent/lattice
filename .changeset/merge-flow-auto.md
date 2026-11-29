---
---

The owner can now turn on day auto-merge for their non-visual VERY HIGH PRs, and every other merge is asked as one question in the command center.

- After the owner types `/fleet` and then exactly `auto on` in the command center, the merge gate lets that session merge
  any PR `tools/night-eligible.mjs` finds eligible, until the owner types `auto off`; other stops (`halt`, `ask me first`, `don't merge anything`)
  end it too, best effort, and a stop also disarms PRs already armed. Writing about
  one PR, or answering a question about it without choosing it, holds that PR alone.
- Workers no longer ask to merge in their own chat: they post the 🚦 card on the PR and send `card ready #N <sha>` to
  the command center, which merges what auto mode covers and asks about the rest in one multi-select question.
- No session asks the owner anything while night mode is on.
- Agent budgets are tighter: a line of work with 2+ sessions or 3+ PRs needs a one-question plan first, at most 2
  parallel sessions per line, desks 4 new sessions or agents a day and the command center 2, one checker per card, and
  the raise loop stops after two rounds.

No package changes, so this changeset bumps nothing.
