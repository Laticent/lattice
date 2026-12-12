---
name: learn-the-human
description: Use when the human corrects you, answers a question or states a preference, and before asking them anything: log each decision with date and exact words, and promote repeat corrections.
license: Apache-2.0
---

# Learn the human

The most annoying thing an agent does is ask a question the human already answered, or repeat a
mistake the human already corrected. Both happen because the answer lived in a chat that ended. This
skill makes every correction permanent.

## The decision log

`docs/owner-profile.md` (or similar), read at the start of every session. One entry per decision:

```markdown
### 2026-03-14 — Merges are squash by default
"squash unless I say otherwise" (PR #N comment)
Applies to: all PRs. Supersedes: 2026-02-02 rebase-merge entry.
```

- **Dated, with the human's exact words** and a link to where they said it. A paraphrase drifts.
- **What it applies to**, so it is not over-applied.
- **Supersedes**: when a newer entry changes an older one, mark the older one superseded in the same
  change. Never keep two entries that disagree.
- **Taste, not just rules.** "I prefer plain words over jargon on cards" is as useful as a rule.

## Before asking

Search the log (and the decision notes) for the topic. If it is answered, apply the answer. If the
situation changed since, ask again and say what changed. A hook can enforce "ask once": it blocks a
question identical to one already asked unless the question states what changed.

## When corrected

1. Fix the thing.
2. Write the entry, with their words, in the same change.
3. Look for the same mistake elsewhere and fix it there too.
4. If this is the second time for the same correction, **promote it** one rung up the ladder.

## The promotion ladder

decision log → the canonical doc for the area → a skill → a lint → a gate → a hook.

Each rung is cheaper to follow and harder to forget. A correction given three times is a process
defect, not a human being picky.

## What the log is not

It is not license to answer for the human. A recorded preference tells you how to act; it does not
let you approve a merge, a spend or anything irreversible on their behalf.
