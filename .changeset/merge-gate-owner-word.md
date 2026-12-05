---
---

The merge gate is now four rules (owner, 2026-12-05):
1. The owner's typed `merge #N` or `merge N`, anywhere in a message and in any session, merges #N. So does picking an option that reads "merge #N".
2. A negation right before the word, or a sentence ending in "?", approves nothing.
3. The approval binds to the PR's head when the owner said it. A push after that asks once more.
4. Agent events never approve.

Gone:
- the whole-message rule;
- the words that voided an approval;
- the 24-hour lapse;
- the merge digest and its `all` answer;
- the safe-to-undo flow;
- the merge brake (`tools/merge-brake.mjs`);
- the merge-question hook;
- the fleet simulator.

Below VERY HIGH, the command center asks once: merge it anyway, or raise it? `node tools/arm-batch.mjs <N…> --arm` runs directly once the owner approved every PR named. `tools/merge-question.mjs` offers `merge #A and #B` in place of `merge all 2`. Contract: `engineering/workflow/merging.md` §Merging.

Group words cover the latest merge question's PRs, bound to the heads it showed: `merge all`, `ship them`, `land everything`, and `ship it` for a single PR. `merge all very high`, `ship the high ones` (HIGH and above) and `merge only high` filter by card level, and `except #N` carves one out. A bare `all`, `very high` or `high` counts as the whole message. `ship #N` and `land #N` work like `merge #N`.

A later stop takes an approval back: `don't merge #N`, `hold #N`, `cancel #N` stop that PR; a bare `stop`, `hold` or `wait`, or `stop the merge`, stops every approval before it; `don't merge them` stops the latest merge question's PRs. A new `merge #N` approves again.

A new hourly workflow, `ci-stale-sweep.yml`, re-runs the stale "head not built" failures on every open PR whose head already built green, so no PR stays blocked on one and nobody has to add `ci:run` by hand.
