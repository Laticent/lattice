---
title: 🧰 UI kit slice 4
owner: John Luke Picard · session_01DPMMjHLkiVJqhhSdm6L483
branch: feat/ui-kit-slice-4
pr: 4421
role: worker
desk: none
tags:
  - line:ui-kit
  - plan:pr-4365
line: ui-kit
state: working
updated: 2026-12-21T04:51:32Z
budget: 1 agent run (Opus); the line has 3 left of its 10, slice 4 plans all 3
goal: "ui-kit slice 4: whole kit, built and published"
waits_on: none
unblocks: the typography slice, then slice 5, then the showcase inbox
---

## Where it stands
- Cut from main at 67e6a75. The proof plan (30 rows, ceiling HIGH) is reviewed by checker a4dd610415546fba2 at low effort and sits in the PR body.
- Scope sources on #4365: the approved plan text (7889475247; the approval question named "the settings window, ☰ menu and keyboard-safe sheet"), the nine fixes (7891976704 items 1–9), the schema task (7888561351, carried from S3, confirmed by the slice 3 worker), and the order (7898918508).
- Carried from the slice 3 worker: close the EXCEPTIONS list (dialog and sheet on persistent-surface and focus-return, sonner on @/lib/notify); update SKILL.md's Status paragraph and focus line; fix 6 covers pill-tabs too; the Tip and help-tip line stays "checked on a real iPhone".

- P1 committed (00f7941): one tokens.css shared by the site and the kit (the compiled site CSS differs only in the order of non-overlapping rules); tools/build-ui-kit.mjs writes dist/ui-kit/tokens.css; EXCEPTIONS is empty (persistent-surface, focus-return, keep-mounted joined the kit; the toast phone query moved to ui/toast-reach.ts).
- P2 committed (b851f82): the nine fixes, each with a unit test whose failing arm was run (8 arms red), plus browser proof in the outside-app harness: 27 checks pass in Chromium 1440 and 390 and WebKit's iPhone profile (scratchpad outside-app/fixes-report.txt). Dialog and sheet share useFocusHandBack; new kit helpers use-phone and use-shortcut.
- P3 committed (ce2c63c): settings-window and app-menu (generic, from the Studio's patterns; the Studio adopts them after the typography slice, followups.d/4421-p2-studio-on-kit-settings-and-menu.md, so plan rows 14 and 15 must say so); KIT_MARGINS empty (menu boxes measured unchanged). Looked at 1440 and 390, light and dark, in the outside app; the sidebar widened to 240px so a status no longer truncates its label.
- P4 committed (025a76b): dist/ui-kit/ui (102 files, 48 parts) and dist/ui-kit/site (the Pages site: index, guide, a page per part, license); build-kit-repos copies them to ui/ and docs/; the schema is published. Axe 0 violations on 7 pages x 2 widths x 2 schemes; links checked; looked at 1440/820/390 light and dark. Kits diff vs Laticent/kits 87262f6: only ui/, docs/, the README row, and the agent kit's checker bundle size (not this branch).
- P5 committed (62224ee): round 2 scored (33 parts, 0 outside imports, 0 margins, 69 lines CSS, axe clean; none of fixes 1-9 recurred; 27 gaps, the on-path ones fixed, the rest in followups.d/4421-p2-inbox-round-2-gaps.md). Census of production builds (base 67e6a75 vs branch), 48 views: 0 moved elements; it caught the separator collapsing to 8px under the site's border-box, now fixed; menu shots byte-identical. Next: e2e on all projects (running), the code checker (agent 3 of 3), PR body, close the handoff, card.
- P6 committed (65318d6): the code checker's findings (menu row runs after close so dialog focus returns; closed bottom sheet stops listening; toggle sizes scoped to segment and chip; menu/select content box-border; kits-tree test covers ui/ and docs/). Plan amended (rows 1, 2, 5, 8, 14, 17, 29, 30; new 32): proof-plan-v3 in the scratchpad.
- e2e on the final production build, 9 projects, --retries 0, 2 workers: 138 passed, 1 skipped. Trap: a leftover `astro dev` on 4321 is reused by Playwright (dev toolbar intercepts clicks); stop it first (`npx astro dev stop`).
- New finding from the outside-app harness (scratchpad outside-app/): toggle items and pill-tabs took their height from the host's line-height; both now state 1.6 (the Studio's), so the Studio does not move.
- Commit trap: the hooks test the working tree, and lefthook hides the unstaged part of a partly-staged file. Commit an item from a clean tree: `git stash push --keep-index --include-untracked`, commit, `git stash pop`.

## Open questions
- For the owner, batched through the command center: (a) should publish-kits.yml gain a `docs/src/components/ui/**` trigger path? It's a CI change. My default is no: the daily 06:29 run publishes it. (b) Agent budget past the line's 10, for round 3 and the three later slices.
- Fix 3's warning color: add it only if every theme defines a warning token, and record which way it went.

## Next steps, in order
1. **P1 · the whole tokens.css, and close EXCEPTIONS**
   - why: outside apps need it whole
   - where: ui/tokens.css, ui-kit tests
   - done when: plan rows 1 to 4
   - evidence: unit tests with failing arms; a bare outside app; the site diff
   - verify: one checker, then the card
5. **P5 · SKILL.md, inbox round 2, the changeset**: rows 20 to 22

## Gotchas met
- After any merge of main, run `npm ci` in the root and in docs/, then `npm run build`. Also run `npm ci --prefix tools/recheck --omit=optional --ignore-scripts` when main changes tools/regex-census.json.
- On a kit-test count conflict, merge main, never rebase. `regress` drifts in the sandbox; `--control` needs `git fetch --unshallow`.
- A shared chunk that grows needs docs/route-budget.d/<slug>.md.

## Do not
- Push to a branch another session holds (HARD RULE #31).
