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
updated: 2026-12-21T01:56:29Z
budget: 1 agent run (Opus); the line has 3 left of its 10, slice 4 plans all 3
goal: "ui-kit slice 4: whole tokens.css, the nine round-1 fixes, kit build, Pages site, schema, settings window, ☰ menu, keyboard-safe sheet; inbox round 2 as the test"
waits_on: none
unblocks: the typography slice, then slice 5, then the showcase inbox
---

## Where it stands
- Cut from main at 67e6a75. The proof plan (30 rows, ceiling HIGH) is reviewed by checker a4dd610415546fba2 at low effort and sits in the PR body.
- Scope sources on #4365: the approved plan text (7889475247; the approval question named "the settings window, ☰ menu and keyboard-safe sheet"), the nine fixes (7891976704 items 1–9), the schema task (7888561351, carried from S3, confirmed by the slice 3 worker), and the order (7898918508).
- Carried from the slice 3 worker: close the EXCEPTIONS list (dialog and sheet on persistent-surface and focus-return, sonner on @/lib/notify); update SKILL.md's Status paragraph and focus line; fix 6 covers pill-tabs too; the Tip and help-tip line stays "checked on a real iPhone".

## Open questions
- For the owner, batched through the command center: (a) should publish-kits.yml gain a `docs/src/components/ui/**` trigger path? It's a CI change. My default is no: the daily 06:29 run publishes it. (b) Agent budget past the line's 10, for round 3 and the three later slices.
- Fix 3's warning color: add it only if every theme defines a warning token, and record which way it went.

## Next steps, in order
1. **P1 · the whole tokens.css, and close EXCEPTIONS**
   - why: kit apps need the whole stylesheet and no app-only imports
   - where: docs/src/components/ui/tokens.css, from docs/src/styles/tailwind.css; test/unit/ui-kit/
   - done when: plan rows 1 to 4
   - evidence: unit tests with failing arms; a bare outside app; the site diff
   - verify: one checker, then the card
2. **P2 · the nine fixes**: plan rows 5 to 13
3. **P3 · the settings window, the ☰ menu and margins**: rows 14 to 16
4. **P4 · the kit build, the schema and the Pages site**: rows 17 to 19, 29 and 30
5. **P5 · SKILL.md, inbox round 2, the changeset**: rows 20 to 22

## Gotchas met
- After any merge of main, run `npm ci` in the root and in docs/, then `npm run build`. Also run `npm ci --prefix tools/recheck --omit=optional --ignore-scripts` when main changes tools/regex-census.json.
- On a kit-test count conflict, merge main, never rebase. `regress` drifts in the sandbox; `--control` needs `git fetch --unshallow`.
- A shared chunk that grows needs docs/route-budget.d/<slug>.md.

## Do not
- Push to a branch another session holds (HARD RULE #31).
