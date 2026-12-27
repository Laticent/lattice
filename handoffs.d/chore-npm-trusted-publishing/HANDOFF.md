---
title: 🚢 npm Trusted Publishing switch · release-publish.yml (proposal PR)
owner: John Luke Picard · session_01DPMMjEzndGeDcjrFNfdPfB
branch: chore/npm-trusted-publishing
pr: 4575
role: worker
desk: none
tags: []
line: chore-npm-trusted-publishing
state: working
updated: 2026-12-27T01:34:50Z
budget: 1 agent run (Opus), the checker, which also grades the card
goal: release-publish.yml upgrades npm to 11.21.3 so trusted publishing can replace NPM_TOKEN after rc.1, with the owner's npmjs.com steps in RELEASE.md
waits_on: none
unblocks: none
---

## Where it stands
Committed and pushed (06e4dbf7): the workflow step, RELEASE.md step 7 plus a new section with the owner's steps, and the follow-ups. Draft PR #4575 is open. A checker is reviewing the code; the 🚦 card comes after.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker review, then the 🚦 card**
   - why: a CI change needs one checker (#25) and a card (#28) before the owner's merge question
   - where: PR #4575, branch chore/npm-trusted-publishing
   - done when: the card is on the PR and the command center has `card ready #4575 <sha>`
   - evidence: the checker's report, actionlint, lint, unit tests
   - verify: npm run queue:precheck exits 0

## Gotchas met
- npm expires a new trusted publisher that has not published within 2 days, and its Allowed actions must include `npm publish` (docs.npmjs.com/trusted-publishers).
- A follow-up needs a `deferred:` line, or the ownership guard fails build:check.

## Do not
- Push to a branch another session holds (HARD RULE #31).
