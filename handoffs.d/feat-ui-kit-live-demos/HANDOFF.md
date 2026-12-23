---
title: "🧱 UI kit site: live demos"
owner: John Luke Picard · session_01DPMMjFGyTN7q2dYE7XPGWh
branch: feat/ui-kit-live-demos
pr: none yet
role: worker
desk: none
tags:
  - line:ui-kit-demos
  - origin:command-center
line: ui-kit-demos
state: working
updated: 2026-12-23T14:02:21Z
budget: 2 agent runs (Opus), plan checker and code checker
goal: every component page on laticent.github.io/kits runs the real component live, light and dark, with its code beside it
waits_on: owner, on the publish-kits workflow change (decision card on the PR)
unblocks: none
---

## Where it stands
Three commits: the demos and site (feat), the command shortcut contrast fix, the publish-kits CI step.
All 38 demos built and proven in Chromium, WebKit and Firefox; axe clean; keyboard walk green; code
checker's 4 findings fixed (CI unit tier, layer leak, no-JS buttons, undeclared packages).

## Open questions
- The owner: may publish-kits install docs/ packages and run on ui kit changes? (❓ card on the PR)

## Next steps, in order
1. **P1 · Drive the PR's CI green, then grade and post the 🚦 card**
   - why: the merge ask needs a graded card (#28)
   - where: this PR
   - done when: checks green, the checker grades, `npm run card` posts it
   - evidence: the scripts in the PR body's Tests section
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- The kit's `radix-ui` barrel + esbuild code splitting put all of Radix on every page; tools/build-ui-kit-demos.mjs rewrites the imports at bundle time.
- CI's unit job has no docs/node_modules: the publish guard lives in build-kit-repos main(), not kitsRepo().
- ToggleGroupItem needs the same `variant` as its group.

## Do not
- Push to a branch another session holds (HARD RULE #31).
