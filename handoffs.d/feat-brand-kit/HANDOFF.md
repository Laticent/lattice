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
updated: 2026-12-30T13:34:55Z
budget: 1 agent runs (Opus)
goal: A brand kit, and the real lettering on the site
waits_on: "#4791 to land"
unblocks: none
---

## Where it stands
The kit, its guide, the small logo and the lettering are built and committed. The branch contains #4791's code (`fix/brand-faults` at 41525f8), merged in locally so the lettering could build on it.

Checked locally: 14 of 14 kit unit tests; logo and Studio parity specs 49 of 49 in Chromium, Firefox and WebKit; on the final code, the Studio parity, instant-shell and first-paint specs 50 of 50 in Chromium. Startup script: 229 to 240 bytes more per page than #4791's code, 300 declared in `docs/route-budget.d/4787-brand-lettering.md`. CI has not run on this head.

#4791 (`fix/brand-faults`) is graded HIGH, its card is posted, and its Simulator run is third in the Mac line. Its script is comment 8210386181 there. Don't push to that branch until the run reports.

## Open questions
None on the lettering: the owner typed "lettering approved" in this session on 2026-12-30, about the before and after pictures (https://claude.ai/artifact/2738dVugtVhf9ZMAfLGVRY). The final contact sheets still go to them before the card.

## Next steps, in order
1. **P1 · Regrade #4791 after its Simulator run**
   - why: the run is what kept its card at HIGH
   - where: the harness comment on #4791, `mark.log`
   - done when: 24 of 24 as expected, and regraded
   - evidence: the run's URL on the card
   - verify: open the pictures, read the log
2. **P1 · Merge main in once #4791 lands**
   - why: until then the diff shows #4791's changes too
   - where: `design/logo/`, `docs/src/components/site/`
   - done when: `ci:run` is green on the new head
   - evidence: the run URL in the PR body
   - verify: the diff shows only the kit
3. **P1 · Repeat runs, grade, card**
   - why: the logo spec must hold in every engine
   - where: `studio-e2e-nightly.yml`, the brand-mark spec
   - done when: 10 repeats, then 5 with 4 workers, pass
   - evidence: the run URLs in the PR body
   - verify: read each project's shard

## Gotchas met
- The Playwright suite rebuilds `docs/dist` its own way before it runs. Run `npm run build` in `docs/` again before any page-weight measurement, or it reads about 1 KB too high.
- To prove a spec fails on a broken build, serve that build on port 4321 yourself; otherwise the suite rebuilds over the breakage.
- The name's outline must not go in the HTML: the getting-started page has under 1 KB left below its ceiling. It is a mask in `docs/src/styles/brand-name.generated.css`.
- In Firefox the footer logo can sit half a pixel off on sharp screens. The footer's position depends on the text above it, so it stays, and the card says so.
- PNG icons differ slightly between Chromium builds: don't commit a re-run of `tools/make-pwa-icons.js` when the symbol hasn't changed.
- Where this branch conflicts with #4791's files, keep this branch's version.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Mark this PR ready or add `ci:run` before #4791 lands.
