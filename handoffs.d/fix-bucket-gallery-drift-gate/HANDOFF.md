---
title: 🧪 Flake · gallery drift + npm-plugin-export
owner: John Luke Picard · session_01DPMMjG8mcTWXAQWvXXzvUR
branch: fix/bucket-gallery-drift-gate
pr: 4174
role: worker
desk: none
tags: []
line: fix-bucket-gallery-drift-gate
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:09:49Z
budget: 1 agent run (Opus, checker)
goal: the nightly's bucket-gallery drift is fixed, and every PR now checks gallery .md freshness in npm test
waits_on: "#4173, the hang watcher fix that turns unit shard 4/4 green"
unblocks: none
---

## Where it stands
- a41de24 on #4174: regenerates the statement and connect gallery .md files (#4071 committed them out of step) and moves the .md freshness check from the nightly into `test/unit/tools/bucket-gallery-sources.test.js`. No CI step changes. #34 evidence is in the PR body.
- CI: everything green except `unit (node 22, shard 4/4)`: export-media-addresses hung on a slow disk. #4173 owns that; explained on the PR, no re-run (#33).
- Separate line, desk-approved ("ship 3349"): branch fix/export-check-installs-browsers (d70e716, 0a37526, on main) makes npm-plugin-export-check install WebKit and Firefox off CI. Evidence runs in /tmp/claude-0/s/331010803425/scratchpad/wt3349; PR to follow.
- :338's chromium rows: closed by the desk, not a red (the reporter's harness).

## Open questions
None.

## Next steps, in order
1. **P1 · drive #4174 green**
   - why: the nightly stays red on gallery drift until it merges
   - where: fix/bucket-gallery-drift-gate
   - done when: CI green on its head (after #4173 lands), the raise loop run, the card posted, `card ready #4174 <sha>` sent to the 🧪 desk and the command center
   - evidence: the PR's checks
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`
2. **P2 · open the 3349 PR**
   - why: sandbox runs of the nightly stop showing 8 false WebKit and Firefox reds
   - where: fix/export-check-installs-browsers
   - done when: PR open with #34 evidence (repeat ×5, 4 concurrent ×5) and a body that says CI behavior is unchanged
   - evidence: npe-evidence.txt in the scratchpad
   - verify: `node --test test/integration/export-nightly/npm-plugin-export-check.test.js` 12/12

## Gotchas met
- The clone is shallow (root 6de9412): date breaks from the nightly logs, not git log.
- integration-nightly.yml keeps its job green and files an issue on failure, so read the run's log, not its conclusion.

## Do not
- Push to a branch another session holds (HARD RULE #31).
