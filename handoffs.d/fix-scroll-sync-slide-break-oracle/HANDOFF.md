---
title: 🧪 Flake — scroll-sync oracle
owner: John Luke Picard · session_01DPMMjFoqadcUPTXj9LgWLY
branch: fix/scroll-sync-slide-break-oracle
pr: 4524
role: worker
desk: none
tags: []
line: scroll-sync-oracle
state: working
updated: 2026-12-25T01:22:16Z
budget: 0 agent runs (Opus)
goal: Make the scroll-sync oracle read slides as the product does
waits_on: the :77 arm at 6 workers, then CI repeats on the new head
unblocks: none
---

## Where it stands
PR #4524 (test only), ready for review. main is merged in (0e128fcf5, one conflict with #4531 resolved). On 0e128fcf5, PR CI and repeat=10 were green (1120 passed); repeat=5 at 4 workers had one red, quick-scroll:77 (idle hide between polls, desktop). The flake desk folded :77 in: 21fa98795 arms a MutationObserver before every "act, then poll for shown" site in quick-scroll.spec.ts (`engageWhenShown`, and the new record-only `seenShown`). Checker adf0b534 graded 0e128fcf5 VERY HIGH, conditional on the runs. The seenShown pass tripped the quality gate (clones +3); two helpers fix it. A first :77 arm at 12 workers was invalid (Compose never loaded on main or the fix); rerun at 6 workers. A :665 red (webkit-tablet, end-of-jump atBottom) is a separate cause, sent to the desk.

## Open questions
None.

## Next steps, in order
1. **P1 · :77 failing arm**
   - why: #34; main's :77 against the fix, ×60 at 12 workers, desktop
   - where: local
   - done when: main red at least once, the fix 0 red
2. **P1 · CI evidence on 21fa98795**
   - why: #34 green alone and under load
   - where: nightly dispatch (both specs), PR CI
   - done when: green on every project
3. **P2 · checker regrade, then the card; it merges before the rename's whole-tree pass**

## Gotchas met
- The merge commit needed `recheck` (`npm ci --prefix tools/recheck --omit=optional --ignore-scripts`) for the regex-census hook.

## Do not
- Push to a branch another session holds (HARD RULE #31).
