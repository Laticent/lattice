---
name: agent-index
description: Use when creating or editing CLAUDE.md or AGENTS.md: keep it a short index of operative rules pointing to full docs, under a token ceiling a gate enforces; every session pays for it.
license: Apache-2.0
---

# The agent index

Every session and every subagent reads `CLAUDE.md` (or `AGENTS.md`) before doing anything. A 16k-token
index costs 16k tokens on every one of them, forever, and agents still skip the parts that matter
because the operative rule is buried in rationale. The fix is to make it an index.

## Shape

1. **One paragraph**: what the project is, and the one or two facts an agent gets wrong without them.
2. **The default operating mode** in a table: when X, do Y (see `operating-mode`).
3. **The rules**: one line each, the operative core plus a pointer to its full text
   (`rule-registry`). IDs, not prose.
4. **A routing table**: "working on X → read doc Y first". One row per area.
5. **The build and test commands** an agent needs in the first five minutes.

Everything else (rationale, history, examples, edge cases) lives in the doc the index points to.

## Rules for every line

- **The operative rule, not the story.** "Never rebase on drift; rebase only on a conflict
  (branches.md)" — not three sentences of why.
- **The pointed-to text is binding.** Say so once at the top, so a one-line summary is never read as
  the whole rule.
- **Read by section.** Tell agents how: list a doc's headings, then read only the section they need.
  Note which docs are large.
- **No duplicates.** A rule is stated once, in its canonical doc; the index points to it.

## A ceiling, enforced

Set a token ceiling (4,000 to 5,000 is plenty) and a gate that counts the file and fails above it.
When the index hits the ceiling, the next line in must push an old line out into a doc. That pressure
is the point: without it, the index grows back.

## Keep it true

- A gate checks every path the index mentions exists.
- When a rule changes, its one line changes in the same commit.
- Read the index cold once a month as if you were a new agent (`retro`): anything you would misread
  is a defect.

## Generated companions

Some indexes are better generated than written: a code map (one line per folder), a capabilities list
(every script and tool with its one-line description), a decisions list, a gotchas list. Generate
them from the source files at build time, keep them out of git, and have the index point at them with
a note to grep, not read whole.
