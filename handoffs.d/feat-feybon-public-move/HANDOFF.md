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
updated: 2026-12-26T05:41:23Z
budget: "2 agent runs (Opus): 1 scout, 1 plan checker"
goal: move Feybon to feybon.com, feybon.studio and Laticent/feybon; the rename gate reads 0 with no S8 allow entry
waits_on: the desk answers to Q1–Q6, sent 2026-12-26
unblocks: npm release
---

## Where it stands
Three commits pushed: the .dev domain becomes feybon.com, the site domain becomes feybon.com (CNAME, astro site, CSP, schemas, content), and every repository link becomes Laticent/feybon (outside .github, .claude/hooks and the merge-gate tools, which wait on Q1). The Studio staging script is drafted in the scratchpad and proven against `wrangler pages dev`: Chromium, WebKit and Gecko boot the Studio at `/`, with no CSP violation once feybon.studio is a CSP self-origin.

## Open questions
Q1–Q6 to the desk (2026-12-26): workflow and hook name swaps; feybon.com/studio forwards to feybon.studio; keep or retire the old routes; the Buttondown list; branch-prune's former names; the Cloudflare account id and the Pages project hosts.

## Next steps, in order
1. **P1 · Studio origin commit**
   - why: owner decision 2, the Studio at the root of feybon.studio
   - where: docs/scripts/stage-studio-origin.mjs (+ test), csp.mjs selfOrigins, .github/workflows/studio-publish.yml
   - done when: the unit test passes and the staged folder passes the three-engine smoke
   - evidence: smoke JSON and screenshots
   - verify: `node docs/scripts/stage-studio-origin.mjs` then `wrangler pages dev docs/dist-studio`
2. **P2 · Apply the desk's answers**, then remove every S8 allow entry, with a test that fails if one returns.
3. **P3 · Proof, owner-steps list to the desk, changeset, card.**

## Gotchas met
- The pre-commit hook runs the affected unit tests: about 10 minutes a commit. Rebuild `dist/` (`npm run build`) before committing, or the stale-dist tests fail.
- The engine tree's frames are `.html` files under `playground/v/<hash>/`: the staging redirects only `index.html` pages outside it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change DNS, claim accounts or create Cloudflare projects: the command center does that.
