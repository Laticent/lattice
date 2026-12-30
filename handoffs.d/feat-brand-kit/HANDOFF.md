---
title: Feybon brand kit
owner: James Tiberius Kirk · session_015KSkL7NhsEL4WXk9gqSGAT
branch: feat/brand-kit
pr: 4787
role: worker
desk: none
tags: []
line: feat-brand-kit
state: working
checkpoint: 25% (kirk)
updated: 2026-12-30T10:14:56Z
budget: 1 agent runs (Opus)
goal: A brand kit in design/logo/ a stranger can use, and the logo's own letters on the site and in the Studio
waits_on: "#4791 to land (one iPhone Simulator run, then the owner's merge), and the owner's look at the lettering (https://claude.ai/artifact/2738dVugtVhf9ZMAfLGVRY)"
unblocks: none
---

## Where it stands
The kit, its guide, the small logo and the lettering are built and committed. The branch contains #4791's code (`fix/brand-faults` at 41525f8), merged in locally so the lettering could build on it.

Checked locally: 14 of 14 kit unit tests; logo and Studio parity specs 49 of 49 in Chromium, Firefox and WebKit; on the final code, the Studio parity, instant-shell and first-paint specs 50 of 50 in Chromium. Startup script: 229 to 240 bytes more per page than #4791's code, 300 declared in `docs/route-budget.d/4787-brand-lettering.md`. CI has not run on this head.

#4791 (`fix/brand-faults`) is graded HIGH, its card is posted, and its Simulator run is third in the Mac line. Its script is comment 8210386181 there. Don't push to that branch until the run reports.

## Open questions
Is the lettering right as shown in the before and after pictures? The command center asks the owner.

## Next steps, in order
1. **P1 · When #4791's Simulator run reports, get its regrade and repost its card**
   - why: the run is what kept its card at HIGH
   - where: the harness comment that follows the script on #4791, artifacts `mark-*.png` and `mark.log`
   - done when: the log says `MK VERDICT | 24 of 24 as expected` and the checker has regraded
   - evidence: the run's URL on the card
   - verify: open the pictures and read the log
2. **P1 · When #4791 has landed, merge `main` into this branch, then CI, the repeat runs, the grade and the card**
   - why: until then this branch's diff shows #4791's changes too
   - where: `design/logo/`, `docs/src/components/site/`, `docs/e2e/brand-mark.spec.ts`; in a conflict with #4791's files, keep this branch's version
   - done when: `ci:run` is green, `studio-e2e-nightly.yml` passes with `spec=e2e/brand-mark.spec.ts` at repeat 10 and again at repeat 5 with 4 workers, and the card is on the PR
   - evidence: the run URLs in the PR body
   - verify: read each project's shard

## Gotchas met
- The Playwright suite rebuilds `docs/dist` its own way before it runs. Run `npm run build` in `docs/` again before any page-weight measurement, or it reads about 1 KB too high.
- To prove a spec fails on a broken build, serve that build on port 4321 yourself; otherwise the suite rebuilds over the breakage.
- The name's outline must not go in the HTML: the getting-started page has under 1 KB left below its ceiling. It is a mask in `docs/src/styles/brand-name.generated.css`.
- In Firefox the footer logo can sit half a pixel off on sharp screens. The footer's position depends on the text above it, so it stays, and the card says so.
- PNG icons differ slightly between Chromium builds: don't commit a re-run of `tools/make-pwa-icons.js` when the symbol hasn't changed.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Mark this PR ready or add `ci:run` before #4791 lands.
