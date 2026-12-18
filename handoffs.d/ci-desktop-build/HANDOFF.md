---
title: "🛡️ Desktop: Tauri 2.12 + current updater (clears zip advisories)"
owner: James Tiberius Kirk · session_015KSkL58zK9YdzdkT7Mu1Q7
branch: ci/desktop-build
pr: 4295
role: worker
desk: none
tags:
  - config:session-created
  - desk:security
  - origin:desk-security
line: ci-desktop-build
state: working
updated: 2026-12-18T04:39:40Z
budget: 1 agent run (Opus)
goal: CI builds the desktop app on PRs that touch desktop/
waits_on: none
unblocks: the Tauri 2.12 bump (PR B)
---

## Where it stands
The advisory `desktop-build` job is written in ci.yml with its apt-cache-warm row; actionlint and the
workflow unit tests pass; the current tree builds cold in 1m35s here. Owner word: event 09efe408
(command center), "Add a desktop CI job (Recommended)".

## Open questions
None.

## Next steps, in order
1. **P1 · Prove the job on its own PR**
   - why: the owner asked to see it run on its own PR
   - where: .github/workflows/ci.yml `desktop-build`
   - done when: `desktop build (Linux)` is green on the PR's head
   - evidence: the job's run link and its log
   - verify: list the PR's check runs for `desktop build (Linux)`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
