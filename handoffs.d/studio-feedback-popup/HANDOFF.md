---
title: 🩺 Studio watch · A (invariants, journeys, error log, feedback chat)
owner: John Luke Picard · session_01DPMMjFhVqiK2QM6FPcaKiG
branch: studio/feedback-popup
pr: 4243
role: worker
desk: none
tags:
  - area:studio
  - line:studio-watch
line: feedback-popup
state: working
updated: 2026-12-15T04:25:12Z
budget: 4 agent runs (Opus)
goal: "#4243 merged with a VERY HIGH card"
waits_on: none
unblocks: none
---

## Where it stands
- Merged on this line: #4219 (typed-text invariants), #4226 (journeys on merge_group), #4240 (Copy log for the error log).
- #4243 is at c3bf06f and still a draft. It holds:
  - the `/feedback` popup;
  - `open_feedback`, the first kernel use case (manifest, pure kernel, the dispatcher's kernel path, the chat host's `outcome`, the guard on the raw typed words);
  - "Attach the error log": off by default and shown before it goes.
- `main` (d34d097) is merged in for `lib/error-log.ts`.
- A blast-radius check ran on the kernel path. Findings 1–5 and 7 are fixed.
- Screenshots at 1440, 820 and 390 px, light and dark, were sent for both the plain popup and the attach state.

## Open questions
None.

## Next steps, in order
1. **P1 · Ready #4243 and post its card**
   - why: it is the last PR on this line
   - where: PR #4243, branch studio/feedback-popup
   - done when: card posted, `card ready` sent
   - evidence: e2e logs, unit arms, screenshots
   - verify: one card checker on the head

## Gotchas met
- After every branch switch, run `npm run build` before you push. A `dist/` built on another branch fails the pre-push build:check (agent-kit skills drift).
- After merging `main`, rebuild before you commit, or the pre-commit unit run fails on a stale `dist/`. `regex-census-recheck` needs `npm ci --prefix tools/recheck --omit=optional --ignore-scripts`.
- A new `lib/use-cases/<id>/<id>.validate.mjs` needs `npm run lint:coverage:bless`, with its class set to `generated`.
- At 820 px on the desktop project, `openChat` times out. Open the popup with the `lattice:open-feedback` event instead.
- A draft PR skips CI even with `ci:run`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change the legacy use-case list or the 2026-11-17 decision note.
