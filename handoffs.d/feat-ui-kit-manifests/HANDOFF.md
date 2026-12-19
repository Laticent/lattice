---
title: 🧰 UI kit
owner: James Tiberius Kirk · session_015KSkL7YP3TGVH4SiijbdsK
branch: feat/ui-kit-manifests
pr: 4378
role: worker
desk: none
tags:
  - line:ui-kit
  - plan:pr-4365
line: ui-kit
state: handed off
reason: usage
updated: 2026-12-19T13:58:36Z
budget: 3 of 6 agent runs (Opus) on the line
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
Two red checks on #4378 at c32e0e912. Both are this branch's, and both are fixed at resume, not followups:
- **docs-build, check-route-budget:** `playground eagerJsGz +2` (`_astro/PlaygroundIsland` +2, from the
  ResizableSplitPanel import split). Fix: add `docs/route-budget.d/4378-ui-kit-manifests.md` with
  `playground: +2` and a sentence (the import moved to ui/resizable-split-panel.tsx). Run
  https://github.com/Laticent/lattice/actions/runs/50493677452
- **docs-test, `src/lib/published-schemas.test.ts`:** "ui.manifest.schema.json is not under
  https://lattice.style/schemas/". Every `*.schema.json` needs an `$id` on that origin, served by the site.
  Fix: set `$id` to `https://lattice.style/schemas/ui.manifest.schema.json`, then read
  published-schemas.test.ts to see how the site serves schemas (it is likely a list or a
  docs/src/pages/schemas route), and add this one the same way.
- **CodeQL alert 1562** (js/incomplete-sanitization) is fixed in 9fcfdc53c (head 8c29678a3). Its CI run
  was in progress at the stop. Read the new head's checks first; the two items above still apply to it.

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

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Skip a hook to get past the red test (#14).
