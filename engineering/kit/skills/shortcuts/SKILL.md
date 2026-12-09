---
name: shortcuts
description: Use when building a status command a human types (queue, progress, board, usage): code prints the answer from a saved snapshot, actions run only on "go", unreadable facts say "not read".
license: Apache-2.0
---

# Shortcuts: code prints the answer

When a human types "queue" or "progress" into a coordinator session, a model that composes the answer
from memory gives a different answer each time and sometimes an invented one. A shortcut makes the
answer a function of the data.

## The pattern

1. **Snapshot.** The session gathers the raw facts (sessions, PRs, comments, usage) and saves them as
   one JSON file. Gathering is the only part the model does.
2. **Print.** A pure, tested function reads the snapshot and prints the answer:
   `node <plugin>/scripts/shortcut.mjs <word> --snapshot snap.json`. Same snapshot, same output, every
   time.
3. **Paste.** The session pastes the output verbatim. It does not summarize, reword or add to it.

## Side effects are listed, not chosen

A shortcut that acts (archive finished sessions, ask stale sessions to checkpoint, rotate sessions)
prints a `CALLS` block: one line per action, exact arguments. The session runs exactly those calls,
and only after the human types `go`. Without `go`, the shortcut is a dry run.

```text
CALLS
CALL archive_session id=abc123   # its PR merged, done-check clean
CALL send_message id=def456 text="checkpoint: edit your handoff comment"
```

## Fail closed

- A source that could not be read prints `not read: <why>`, never `none`. "No blocked PRs" and "could
  not read PRs" must never look the same.
- A reading that is stale prints its age, or `unknown`.
- An unknown word prints `not a shortcut` and the list of shortcuts. No improvised answer.

## One dispatcher

Ship one shortcut skill with the word as its argument, not one near-identical skill per word. Each
word is a function in the script, with golden tests: a fixed snapshot in, the expected text out.

## Good first shortcuts

| Word | Prints |
|---|---|
| `queue` | What waits on the human: merge-ready PRs by card level, open decisions, then the one merge question |
| `progress` | One row per line of work: PRs merged of planned, the next step |
| `board` | Every session, loudest first, with the action each needs |
| `confidence` | One row per PR: card level, what limits it, whether the card is on the current head |
| `usage` | Spend so far, burn rate, projected at reset |

`<plugin>` is this plugin's own folder: two levels up from this skill's base directory
(`skills/<name>/`), the path Claude Code shows when it loads the skill.
