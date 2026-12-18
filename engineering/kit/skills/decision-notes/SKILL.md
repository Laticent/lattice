---
name: decision-notes
description: Use when a choice or root cause is worth keeping: a dated note with a closed status set and a one-line summary, a generated index, and shipped notes absorbed into docs, then deleted.
license: Apache-2.0
---

# Decision notes

The question "why is it like this?" costs a session hours when nobody wrote the answer down, and
costs every session tokens when the answers pile up unread. Decision notes keep the answers and keep
the pile small.

## One note per decision or root cause

`docs/decisions/YYYY-MM-DD-topic.md`, dated when first written. Short filenames: the index prints
them on every read.

```markdown
---
status: proposed | in-progress | blocked | shipped | superseded
summary: One line: what this decides or explains.
superseded-by: (only when superseded) the note that replaced it
---

# <title>

Lead with the symptom or the question, then the root cause or the options, then the decision and
why. Measured numbers beat adjectives. Link the canonical docs; do not restate them.
```

## Closed status vocabulary

| Status | Means | What happens next |
|---|---|---|
| `proposed` | Written, not built | Build it or close it |
| `in-progress` | Being built | Update when it ships |
| `blocked` | Waiting on a human or a dependency | Say on what |
| `shipped` | Built and verified | **Absorb into the canonical docs, then delete the note** |
| `superseded` | Replaced | Point at the replacement |

The front matter is flat `key: value` lines so a script can read it.

## A generated index

Generate the index (status, date, summary, link) from the notes' front matter at build time. Never
hand-maintain it. Cap each row's length so the index stays cheap to read, and cap the total.

## Absorb, then delete

A shipped note's lesson belongs in the doc an agent will actually read for that area. Once it is
there, delete the note. The folder is not an archive; git history is. Run an aging report (in
`retro`): notes `proposed` or `in-progress` for more than a month, and `shipped` notes not yet
absorbed.

## When to write one

- A choice between options that someone will question later.
- A root cause that took more than an hour to find.
- An owner's decision with lasting effect (also record it in `learn-the-human`).
- Not for routine work: the PR body covers that.
