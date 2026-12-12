---
name: gotchas
description: Use when something behaves strangely, or after working around a surprise: look up the symptom first, and record each new one by symptom with its cause, fix and when it can be removed.
license: Apache-2.0
---

# Gotchas

The same surprise costs every new session the same hour until someone writes it down where the next
session will look. Sessions look by **symptom** ("the test passes locally and fails in CI"), not by
cause, so that is how gotchas are filed.

## Look first

When something behaves strangely, before debugging: grep the gotchas for the symptom's words (the
error text, the tool, the surface). A hit saves the hour.

## One entry per surprise

In `docs/gotchas/<topic>.md`, one topic file per area (ci, git, tests, build, a tool), each entry
under a heading that is the symptom:

```markdown
### CI passes but the merge queue ejects the PR

- **Cause:** The queue tests the PR merged with the queue's head, not with main.
- **Fix:** Reproduce by merging the queue head locally; fix the conflict in behavior.
- **Triggered by:** Two PRs that each pass alone and change the same contract.
- **Removable when:** The contract has a test that runs on both sides.
```

**Removable when** is the most important field. It turns a workaround into tracked debt: when the
condition holds, delete the entry and, often, the workaround with it.

## A generated index

Generate `docs/gotchas.md` from the headings at build time: one line per symptom, grouped by topic,
linking to the entry. The agent index points at it. Agents grep it, never read it whole.

## When to write one

- You spent more than fifteen minutes on something a sentence would have saved.
- A tool, platform or service behaves differently from its docs.
- A check reads green when it did not run, or red for a reason unrelated to the change.

General lessons from a handoff's `traps` section (`handoff`) go here too.

## Keep it honest

- An entry whose symptom no longer reproduces is deleted, not kept "just in case".
- `retro` lists entries whose removal condition may now hold.
- A gotcha that keeps biting is a defect to fix at its cause, or a rule to gate (`gates`), not an
  entry to keep growing.
