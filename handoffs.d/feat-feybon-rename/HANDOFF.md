---
title: 🏷️ Feybon rename · session J (S3b, tools, CI and env vars)
owner: John Luke Picard · session_01DPMMjFEcpnAhFFCxAtNgt8
branch: feat/feybon-rename--tooling
pr: 4534
role: worker
desk: none
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-25T07:53:59Z
budget: 1 agent run (Opus) used of 3, one checker
goal: S3b's files hold 0 old-name lines outside the allowlist, and no CI behavior changes
waits_on: none
unblocks: S7, the integration
---

## Where it stands
S3b is done on feat/feybon-rename--tooling, cut from 91cef3bf. I read every line S0 changed in S3b's files and fixed five meaning flips (56f429d2, e47c9497, 68b647fa): the 7x7 grid, the §2 concept-map diagram, branch-prune's phrase-search example, the skillspector npm comment and "every clone of this repository". `rename-feybon --check` over S3b's globs finds 0 matches. lint, build and the full unit suite are green. actionlint parses every workflow; its only finding is a pre-existing macos-26 label warning. One checker reviewed the slice and graded it correct; its one finding is fixed. Session A keeps its own copy of this file at the S7 merge.

## Open questions
- None for the owner. The LFM/LTT acronyms are logged in #4532 for S1 or the desk.

## Next steps, in order
1. **Session A merges this branch into feat/feybon-rename** at S7.

## Gotchas met
- A stale dist/ from before the rename fails about 40 unit tests: run `npm run build` first.
- The brand gate refuses a bare npx command for the unscoped names, even in a comment.

## Do not
- Push to a branch another session holds (HARD RULE #31).
