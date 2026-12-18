---
title: "📦 Fix: port the @codemirror/view patch to 6.44.3 (unblocks #4235)"
owner: James Tiberius Kirk · session_015KSkL52hJBZQYMibB5oGf5
branch: deps/codemirror-view-6.44.3
pr: 4291
role: worker
desk: none
tags: []
line: deps-codemirror-view-6.44.3
state: working
updated: 2026-12-18T04:24:00Z
budget: 0 agent runs (Opus)
goal: unblock Dependabot
waits_on: none
unblocks: "#4235"
---

## Where it stands
ad28ee4 bumps @codemirror/view to 6.44.3 and deletes the 6.44.2 patch: both fixes met their retire criteria unpatched (select-all spec 45/45 on desktop, webkit-phone, gecko; setEditorContent after boot 120/120 on webkit-phone at 4 workers). docs vitest 852/852 files. PR #4291 open, CI running.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4291 green, then the card flow**
   - why: #4235 stays red until this merges
   - where: PR #4291
   - done when: all checks green, `npm run queue:precheck` exits 0, the 🚦 card is posted, `card ready #4291 <sha>` sent to the command center
   - evidence: the CI run, the card comment
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`
2. **P2 · After merge, confirm #4235 goes green; tell the 📦 desk (session_015KSkL47VF3VUBRSeaaFEaF)**
   - why: the desk dispatched this fix
   - where: PR #4235
   - done when: #4235's checks are green on Dependabot's rebased head
   - evidence: its check runs
   - verify: `gh api repos/laticent/lattice/pulls/4235`

## Gotchas met
- On `webkit-phone` the Source pane is hidden until its tab ("Markdown source") is clicked; a probe that clicks `Deck source` first times out on every run.

## Do not
- Push to a branch another session holds (HARD RULE #31).
