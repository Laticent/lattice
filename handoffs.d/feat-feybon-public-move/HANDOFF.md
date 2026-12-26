---
title: "Feybon rename PR 2 (S8): the public move"
owner: John Luke Picard · session_01DPMMjGBaY3qPShxjiSFVni
branch: feat/feybon-public-move
pr: 4552
role: worker
desk: none
tags:
  - line:feybon-rename
line: feybon-rename
state: working
updated: 2026-12-26T05:50:02Z
budget: "2 agent runs (Opus): 1 scout, 1 plan checker"
goal: move Feybon to feybon.com, feybon.studio and Laticent/feybon; the rename gate reads 0 with no S8 allow entry
waits_on: the desk answers to Q1–Q6, sent 2026-12-26
unblocks: npm release
---

## Where it stands
Four commits: the .dev domain and the site domain become feybon.com; every repository link becomes Laticent/feybon (outside .github, .claude/hooks and the merge-gate tools, which wait on Q1); the Studio staging script, its test and feybon.studio in the CSP. The staged folder passes the three-engine smoke on `wrangler pages dev`.

## Open questions
Q1–Q6 to the desk (2026-12-26): workflow and hook name swaps; feybon.com/studio forwards to feybon.studio; keep or retire the old routes; the Buttondown list; branch-prune's former names; the Cloudflare account id and the Pages project hosts.

## Next steps, in order
1. **P1 · Apply the desk's answers to Q1–Q6**
   - why: workflows, routes, Buttondown, branch-prune
   - where: .github, .claude/hooks, map, discovery
   - done when: each answer has its commit
   - evidence: the commits on #4552
   - verify: git log on the branch
2. **P2 · Studio publish workflow and preview move**
   - why: owner decisions 2 and 9
   - where: .github/workflows
   - done when: actionlint is clean
   - evidence: the PR checks
   - verify: the workflow diff
3. **P3 · Empty the S8 allow list, with a test**
   - why: the gate reads 0 with no S8 entry
   - where: tools/rename-feybon.map.json
   - done when: the gate is clean
   - evidence: the gate output
   - verify: node tools/rename-feybon-gate.mjs

## Gotchas met
- The pre-commit hook runs the affected unit tests: about 10 minutes a commit. Rebuild `dist/` (`npm run build`) before committing, or the stale-dist tests fail.
- The engine tree's frames are `.html` files under `playground/v/<hash>/`: the staging redirects only `index.html` pages outside it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change DNS, claim accounts or create Cloudflare projects: the command center does that.
