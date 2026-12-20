---
title: 🧰 UI kit
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjJdz6JiW2TQVQ4xzKm
branch: feat/ui-kit-manifests
pr: 4378
role: worker
desk: none
tags:
  - line:ui-kit
  - plan:pr-4365
line: ui-kit
state: working
updated: 2026-12-20T15:12:59Z
budget: 5 of 6 agent runs (Opus) on the line
goal: "ui-kit S2: manifests, drift test, SKILL.md"
waits_on: none
unblocks: "S3: the kit build and its Pages site"
---

## Where it stands
- Plan approved (Apache-2.0); S1 (#4365) merged as 0984756.
- S2 is committed on `feat/ui-kit-manifests`: the split-panel move (689a414aa), the merge of main for
  4126c5c41 (#4377, which unblocked commits), the manifests with their test and registry (e1b6b3ee8),
  and SKILL.md (500d7589d).
- Evidence for all 8 plan claims is in the PR body draft (`scratchpad/pr2-body.md`): test:ui-kit 37/37
  with 4 failing arms, split.spec 7/7, the checker's 34-manifest read (fixed), two fresh-agent rounds.

## Claims
P1 reds at 86e51f8, fixed in this session:
- **docs-build, check-route-budget** (`playground eagerJsGz +2`): da13544 adds
  `docs/route-budget.d/4378-ui-kit-manifests.md`. Confirm on the next CI run.
- **docs-test, published-schemas**: 1903525 sets the `$id` on https://lattice.style/schemas/ and adds the
  schema to `PUBLISHED_SCHEMAS`. Local: published-schemas.test.ts 16/16, manifest-schemas.test.js 31/31.
- **lint, quality check `tests duplicatedLines 45513 → 45514`**: not in kirk's brief. Does not reproduce on
  this branch, nor on the branch merged with main at the time of this checkpoint (both "No regression vs
  baseline", run in a worktree outside the repo: one under `.scratch/` is gitignored and zeroes the areas).
  Read the next CI run's lint first.
- Kirk's PR body draft and skill-test files were in kirk's scratchpad and did not come across.

P2 and P3, this session:
- **Claim 4:** split.spec 7/7 desktop + mobile, `--retries 0` (needed cdn.playwright.dev, which the owner
  allowed on the Default environment, 2026-12-20). The 1440px drag: x 662 → 461 → 461 after reload, 0 page
  errors. Running: split.spec on all six width and touch projects plus webkit-phone, webkit-tablet and
  gecko, and `npm run test:integration:pr`.
- **Claim 6:** a third fresh agent built the panel from SKILL.md + manifests (20 gaps, several caused by the
  prompt asking for what the docs rule out). Its render showed fieldsets 16px in; 33f1925 folds that
  and four more gaps into SKILL.md. Renders before and after, light and dark, plus the split shots:
  https://claude.ai/artifact/Eb5huXSxK96hKqWsiHaGEG (link it from a PR comment).
- **P4:** the checker read all 34 manifests: 34 findings, 16 manifests. Fixed in 1ab49c6 (SKILL.md and 12
  manifests) and 49a559e. Finding 15 (schema publish) settled: 3f95b47 keeps it unpublished with an exact
  test exception; the S3 task is on #4365 (comment 7888561351). Finding 33 (Apache-2.0) was approved with the plan.
- **unit shard 4/4 red at 868cabb**: on the merge with main, which changed sheet and sonner and added
  keyboard-inset and toast-reach. c3919b8 merges main; 49a559e adds the two helpers to the kit (36
  manifests) and sonner's `@/lib/notify` to the exact exceptions.
- 2c8c165: the drift test also holds the kit to no new margins (exact list of the inherited ones, for S4).
- Owner, in this session 2026-12-20: "finish #4378 first, then post the plan change". The plan change: an
  audit of kit gaps, the email inbox as the test app in up to 3 fresh-agent rounds, S3 runs round 1 outside
  the repo, a new S4 (layout primitives, then the settings window, the menu, the keyboard-safe sheet, margins).
- Render slice: 1874 tests, 1818 pass, 56 skipped, 0 fail. First grade MEDIUM (Evidence: sonner position stale, CI pending); fixed in edcc3c1.
- Next: CI green on the head, the same checker regrades, close the folder, card, then the plan (draft: scratchpad cards/plan.yml).

## Owner answers
- 2026-12-20, owner via command center session_01DPMMjHboqSrg81guj7AHeg, event
  85a521e1-b042-837a-9d9f-c90f3e6d8a10, to "publish ui.manifest.schema.json now, or wait for S3?":
  "you decide. i want the best outcome". The command center chose B, wait for S3 (done in 3f95b47).

## Open questions
None.

## Next steps, in order
1. **P1 · Fix the two red checks above, push, add ci:run**
   - why: nothing else in S2 can land first
   - where: this branch, two commits
   - done when: committed, pushed, PR body filled
   - evidence: hook output; `npm run test:ui-kit`
   - verify: `npm run build:check` clean (claim 7)
2. **P2 · The split evidence (claim 4)**
   - why: the move must not change the Studio or Playground split
   - where: docs/e2e/split.spec.ts, desktop and mobile
   - done when: green with --retries 0; a drag shot at 1440
   - evidence: the run log, screenshots
   - verify: the checker reads the log
3. **P3 · Render the fresh agent's panel (claim 6)**
   - why: proves SKILL.md is enough on its own
   - where: scratchpad/skill-test/NotificationSettings.tsx
   - done when: light and dark renders attached to the PR's evidence page
   - evidence: the screenshots, NOTES.md
   - verify: the checker reads NOTES.md against SKILL.md
4. **P4 · Checker reads every manifest against its source (claim 5), then grades the card**
   - why: the hand-written prose is the part no test checks
   - where: the 34 manifests
   - done when: findings fixed; VERY HIGH card on #4378
   - evidence: the checker's report
   - verify: card grade

## Gotchas met
- **This repo builds a PR only on the `ci:run` label.** A push runs nothing (#3656); add the label after
  each completed push.
- **Editing the PR body while CI runs** starts a run whose gate fails on an unbuilt head. Edit the body
  before adding `ci:run`.
- **The `/components/` page renders 524 badges.** A longer badge class string blows its HTML ceiling.
- **The Motion contract's next PR edits** dialog, sheet, dropdown-menu, popover, select and tooltip motion
  classes, and restructures persistent-surface. S3 waits for it.
- **The commit helper in the scratchpad** now stops on a failed hook. Its first version did not, and a chain of
  commits ran on after a failure.
- **After a merge of main, run `npm run build` before committing.** The kit builder reads gitignored
  built CSS (`dist/themes/*.css`); stale, it fails marp-kit.test.js "dist/marp-kit/cuoio.css is stale".

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Skip a hook to get past the red test (#14).
