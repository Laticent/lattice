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
state: working
updated: 2026-12-19T05:18:13Z
budget: 3 of 6 agent runs (Opus) on the line
goal: "S2 of the ui-kit plan (#4365): a manifest per kit component, a drift test, SKILL.md"
waits_on: "the proof-plan.test.js fix (🧱 sent to the command center 05:0xZ; owner session_015KSkL7QHNbRuqDpGW6RPkE, #4366)"
unblocks: "S3: build dist/ui-kit, the GitHub Pages docs site, copy into Laticent/kits"
---

## Where it stands
- **Plan:** approved, Apache-2.0. The plan card and the plan change (no showcase; kits repo gets a Pages
  site in S3) are the first and a later comment on #4365.
- **S1 (#4365) merged** as 0984756.
- **S2 is on `feat/ui-kit-manifests`.** One commit, 689a414aa: ResizableSplitPanel moves to
  `ui/resizable-split-panel.tsx`. Not pushed.
- **Uncommitted and passing:**
  - 34 `ui/*.manifest.json`, generated from `/tmp/…/scratchpad/prose.mjs` by `gen-manifests.mjs`. The
    scratchpad copies may be gone: the manifests in the tree are the source now, so edit those.
  - `ui/ui.manifest.schema.json`.
  - `tools/ui-kit-facts.mjs` and `test/unit/ui-kit/manifests.test.js` (37/37; failing arms shown: a planted
    var, an app-only manifest, an app import, an unclassified file).
  - The `ui kit` family in `tools/manifest-schemas.js` (`flat: true`), plus its stub in
    `test/unit/tools/manifest-schemas.test.js` (31/31).
  - `test:ui-kit` in package.json and `tools/script-docs/test+ui-kit.md`.
  - `ui/SKILL.md`, revised after the fresh-agent test.
- **The PR body draft** with the reviewed proof plan (8 claims) is in the scratchpad as `pr2-body.md`. If it
  is gone, rebuild it from the plan in this file's Next steps.

## Claims
- **Red test, not ours (#33):** `test/unit/tools/proof-plan.test.js` "card CLI: --body holds the card to the
  plan…" spawns `tools/card.js --check --base HEAD`, whose `evidence-plan.changedFiles` adds uncommitted and
  untracked files. A tree spanning studio ui + workflow tooling makes it demand an Interaction claim, so the
  pre-commit affected-tests hook fails. It passes 16/16 with S2 stashed and fails with it present. Tried: no
  split of S2 avoids both kinds, because the manifests need the registry change in `tools/`. 🧱 sent to the
  command center with a suggested fix (an env flag so the test reads committed changes only).

## Open questions
- Whether the #4366 session, the flake desk or this session fixes the test. The command center decides
  ("ui-kit: fix it" means this session does, on its own branch from main).

## Next steps, in order
1. **P1 · Commit S2 once the test is fixed**
   - why: nothing else in S2 can land first
   - where: this branch; three commits: the manifests and their test and registry, SKILL.md
   - done when: both commits pass the hooks; push; open the PR from `pr2-body.md`
   - evidence: hook output; `npm run test:ui-kit`
   - verify: `npm run build:check` clean (claim 7)
2. **P2 · The split evidence (claim 4)**
   - why: the move must not change the Studio or Playground split
   - where: `docs/e2e/split.spec.ts` on desktop and mobile, with the e2e build of this tree
   - done when: green with --retries 0, plus a drag-and-reload screenshot at 1440
   - evidence: the run log, screenshots
   - verify: the checker reads the log
3. **P3 · Render the fresh agent's panel (claim 6)**
   - why: proves SKILL.md is enough on its own
   - where: `scratchpad/skill-test/NotificationSettings.tsx` on a temporary page; NOTES.md lists the 17
     gaps it found, now fixed in SKILL.md and the manifests
   - done when: light and dark renders attached to the PR's evidence page
   - evidence: the screenshots, NOTES.md
   - verify: the checker reads NOTES.md against SKILL.md
4. **P4 · Checker reads every manifest against its source (claim 5), then grades the card**
   - why: the hand-written prose is the part no test checks
   - where: the 34 manifests
   - done when: findings fixed, the VERY HIGH card posted on #4378, and the command center told it is ready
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
