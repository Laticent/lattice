---
title: 🧭 Agenda · rail and page numbers
owner: James Tiberius Kirk · session_015KSkL7stoQjnMNVEoydW6k
branch: claude/agenda-rail-column
pr: 4376
role: worker
desk: none
tags:
  - area:engine
  - line:agenda-rail
line: agenda-rail-column
state: working
checkpoint: 75% (kirk)
updated: 2026-12-19T05:24:35Z
budget: 1 agent run (Opus, the checker)
goal: the agenda's rail sits right (dot on each row's rule by default, with-rail column), with no-rail/with-rail/no-pages/with-pages
waits_on: none
unblocks: none
---

## Where it stands
Built, owner-signed-off renders (examples/agenda-rail.md, dark and light, 2026-12-19), checker's 8 findings fixed,
quality-gate complexity split out (28bef613). PR #4376 open; CI building on `ci:run`.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4376 CI green**
   - why: the merge card needs green on the current head
   - where: PR #4376 checks; add `ci:run` once per completed plan item
   - done when: every required check passes on the head
   - evidence: the PR's checks page
   - verify: `gh api repos/Laticent/lattice/commits/<head>/check-runs`
2. **P1 · Post the 🚦 card and send `card ready #4376 <sha>` to the command center**
   - why: the owner merges through the command center (#28)
   - where: `npm run queue:precheck`, then `npm run card` per engineering/workflow/pre-merge-card.md
   - done when: the card is on the PR and the command center has the line
   - evidence: the card comment
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- A push does not run CI here: add the `ci:run` label to build the head.
- The pre-commit hook runs the whole unit suite (~11 min); do not edit tracked files while it runs.
- The CSS gate rejects a custom property it cannot see written: write `--ag-at:` literally in the transform.
- `round()` inside a `var()` value has no usable fallback declaration (it fails at computed time).
- The quality gate counts functions over complexity 15: split helpers rather than bless upward.

## Do not
- Push to a branch another session holds (HARD RULE #31).
