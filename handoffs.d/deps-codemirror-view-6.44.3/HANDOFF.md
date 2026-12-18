---
title: "📦 Fix: port the @codemirror/view patch to 6.44.3 (unblocks #4235)"
owner: James Tiberius Kirk · session_015KSkL52hJBZQYMibB5oGf5
branch: deps/codemirror-view-6.44.3
pr: 4291
role: worker
desk: none
tags: []
line: codemirror-view-6.44.3
state: working
updated: 2026-12-18T04:25:30Z
budget: 0 agent runs (Opus)
goal: unblock Dependabot
waits_on: none
unblocks: "#4235"
---

## Where it stands
Patch retired; PR #4291 in CI.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4291 green + card**
   - why: #4235 stays red until this merges
   - where: PR #4291
   - done when: green and the 🚦 card posted
   - evidence: the CI run, the card comment
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`
2. **P2 · Confirm #4235 green, tell desk**
   - why: the desk dispatched this fix
   - where: PR #4235
   - done when: #4235 green after rebase
   - evidence: its check runs
   - verify: `gh api repos/laticent/lattice/pulls/4235`

## Gotchas met
- On `webkit-phone` the Source pane is hidden until its tab ("Markdown source") is clicked; a probe that clicks `Deck source` first times out on every run.

## Do not
- Push to a branch another session holds (HARD RULE #31).
