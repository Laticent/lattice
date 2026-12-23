# `handoffs.d/`: the handoff folder

A line of work keeps everything the next session needs in **one folder on its own work branch**:
`handoffs.d/<slug>/HANDOFF.md` plus `artifacts/`. The baton holder rewrites it at every checkpoint, it
travels with every handover, and the session removes it in the last commit before the merge ask. This
README is the only file here that lives on `main`.

Design and the owner's decisions: `engineering/decisions/2026-11-23-handoff-folder.md`. Rules:
`engineering/workflow/relay.md` §Relay. Tool: `tools/handoff.js`.

## The two verbs

| Verb | What it does | The record says |
|---|---|---|
| `npm run checkpoint` | save and keep working: rewrite HANDOFF.md, commit, push, post the living record. The baton stays held. `-- 25\|50\|75\|90\|97` marks a usage checkpoint (no level stops a session); `-- --local` commits without pushing. | `state: working` |
| `npm run handoff -- <reason>` | checkpoint, then stop: release the baton with one reason. `usage` adds `release --pause`, `gate` adds `release --gate`. `--taker "<who>"` names who picks it up. | `state: handed off: <reason>` |

The reasons: `usage` (the account's limit itself, or work parked on the reset; never a level such as 90% alone), `gate` (parked at the merge gate), `rotate` (a fresh session takes
over, relay.md §Session rotation), `done` (nothing left), `person` (a colleague restores it in their own
account with `npm run handoff -- restore`).

After `close`, `gate` and `done` only release the baton: a push would void the 🚦 card.

Other verbs: `init` writes the skeleton; `record [PR] [--note "<text>"]` posts the living record only
(`--note` fills `since last push:` for a comment-only checkpoint, when the work is red); `check` runs the
gate's checks; `close` lists what to keep and removes the folder; `restore` plans a colleague's restore.

## Layout

```
handoffs.d/<slug>/
  HANDOFF.md              the one file a new session reads first
  artifacts/
    decks/  css/  recipes/  prototypes/  tools/  measurements/
    LINKS.md              PDFs and large images: links, never the files
  since-<session>.md      only after a lost baton race; the holder folds it in
```

`<slug>` is the branch name with a leading `claude/` removed and every other `/` turned into `-`. One
folder per branch. A subfolder exists only once something is in it.

## HANDOFF.md

Front matter the tools read, then five sections people read. The living record (the PR's
`<!-- relay-handoff -->` comment) is generated from it and never edited by hand.

| Field | Holds |
|---|---|
| `title` | the session's exact title, emoji included: restore recreates the session by it |
| `owner` | `<person> · session_<id>`, rewritten at every save |
| `branch`, `pr` | the work branch and its PR (`none yet` before the first push) |
| `role`, `desk` | `worker`, `desk` or `command-center`; `desk: <lane>` or `none`. A desk's handoff lives on `desk/<lane>` and its `tags` carry `desk:<lane>` |
| `tags`, `line` | the session's tags, restored with it; the line of work |
| `state`, `reason`, `taker` | `working`, `handed off` (with a reason) or `closing` |
| `checkpoint`, `updated` | the last usage checkpoint and whose meter (`50% (kirk)`); the save time |
| `budget` | the line of work's agent runs, one running total across sessions |
| `goal`, `waits_on`, `unblocks`, `shipped`, `read_first` | the 🎯 card's context |
| `claims` | the session's `claim:` tags as `test:<file>#<name>` lines, the record's CLAIMS (`npm run relay` shows them) |

**Next steps** feed the 🎯 card: each step is `1. **P1 · <title>**` with `- why:`, `- where:`,
`- done when:`, `- evidence:` and `- verify:` lines under it. **Open questions** are `### ` headings;
quote the owner exactly, with the session and event the words came from. The branch is public: never
quote anything private. **Gotchas met** bullets become the record's TRAPS; optional `## Owner answers`,
`## Decisions`, `## Unverified` and `## Caveats` sections become its lists of the same names. Placeholders
(`<…>`) in `title` or `goal` are refused at the first checkpoint.

## What may go in, and what the gate checks

`checkHandoffs` in `build:check` reads committed files only.

- **Always an error:** anything that looks like a key or token (a public branch must never carry one;
  rotate it if it was real), a PDF, an archive, a symbolic link, a binary file over 1 MB, a folder over
  5 MB.
- **A notice on a work branch, an error in the merge queue:** the layout above, the front matter, two
  folders, a pending `since-` file, and the folder's presence itself.
- **Freshness, an error under `build:check`:** every work commit must be an ancestor of a commit that
  updated HANDOFF.md. The fix is one command: `npm run checkpoint -- --local`. A shallow clone cannot
  tell and passes with a notice; the pre-push hook checks it on full history.

`npm run queue:precheck` refuses the merge ask while a folder is committed. Biome and the pre-commit
unit run skip `handoffs.d/`, so a throwaway script never blocks a checkpoint.

## Desks and restore

Desks are derived, never stored: the live desks are the open `desk/<lane>` handoffs whose record says
`state: working`. A `create_session` (or `set_session_tags`) adding `desk:<lane>` is refused while one does,
or while the branch moved past a handoff (a taker has not checkpointed yet) (`.claude/hooks/desk-guard.mjs`);
so is a restore while another live session carries the tag. A desk whose session was archived without
handing off is freed by saving your own `get_session` of its holder as `.scratch/desk-guard/<session id>.json`.

`npm run handoff -- restore --sessions <dir>` reads every open PR's record and plans one
`create_session` per `handed off: person` handoff (`--all` for every reason): exact title, tags, branch,
and HANDOFF.md as the brief, with a read-back first turn. It skips the command center and any session
still running, and a restored session's first act is `npm run checkpoint`. Save your own `list_sessions` pages as `sessions-1.json`, `sessions-2.json` … in `<dir>`:
paging stops at the first page that is all archived. A `person` handoff comes from the other account,
whose sessions you cannot see, so it needs no read; with `--all`, each other holder no page showed needs a
`get_session` read saved as `<session id>.json`. The tool names each read it still needs.

## The fixture

The tests read this example (`test/unit/tools/handoff.test.js`).

<!-- fixture -->
```markdown
---
title: "🧊 Cabina core: handoffs (cabina-core)"
owner: James Tiberius Kirk · session_015KSkL7j6iZqPDd1NTAJ6d2
branch: feat/cabina-handoffs
pr: none yet
role: worker
desk: none
tags:
  - line:cabina-core
  - area:fleet
line: cabina-core
state: working
updated: 2026-12-12T18:00:00Z
budget: 7 of 11 agent runs (Opus)
goal: a colleague restores every session by name
waits_on: none
unblocks: K2, the approval core
shipped: "#4112: corpus 118,067 to 103,002"
read_first: issue 4058, the plan and its amendments
---

## Where it stands
H is half built: the tool and the gate are committed (abc1234). Terms: a record is the PR's living
comment, generated from this file.

## Open questions
### Q1 Should restore also recreate usage handoffs?
> "Yes, as proposed (Recommended)" (the owner, 2026-12-12, command center, event 49fe8259-1c5f-48c1-8913-02425dd04ef1)
Options: person only, or every reason. Recommendation: person only; --all for the rest.

## Next steps, in order
1. **P1 · H: handoffs.d and restore**
   - why: approved amendment on 4058
   - where: tools/handoff.js
   - done when: every arm fails then passes
   - evidence: arms, one cold pickup, one restore
   - verify: one resumed checker grades the card
2. **P2 · Fold in the paging fix**
   - why: restore reads open handoffs
   - where: tools/session-pages.js
   - done when: restore pages by the rule
   - evidence: the paging tests
   - verify: node --test test/unit/tools/handoff.test.js

## Gotchas met
- Pre-push build:check on an old checkout: see engineering/gotchas/ci.md

## Do not
- Push to another session's branch (HARD RULE #31).
```
