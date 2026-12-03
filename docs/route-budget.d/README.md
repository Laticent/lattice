# `route-budget.d/` — one explanation per PR that grows a route past its free bytes

A PR may add up to **2KB** (gzipped) of startup JavaScript to a route in
`docs/route-budget.json`, measured against `main`, **as long as the route stays at or
under its soft target.** Every byte that lands above the soft target must be declared.
Past that, the docs build fails and prints the exact line to add. Add **one file here**:

```
docs/route-budget.d/<slug>.md
```

with one line per route that grew, plus a sentence or two on what grew and why:

```
studio: +5123
The card-tag rows ship with the Studio's live lint, which is lint-core itself.
Given back first: the frame geometry is baked once for all three layouts.
```

- **`<slug>`**: the issue or PR number and a couple of words, for example `2493-card-tag-rows`.
- **The numbers must cover what CI says is owed** for each route. A file with numbers but
  no sentence, or a sentence but no numbers, counts for nothing.

One file per PR means two PRs never edit the same line. The next reset
(`npm run route-budget:rebaseline` in `docs/`) folds the files here into
`docs/route-budget.history.md`, records how much of the raise was declared, and deletes them.
A plan allowance file (below) is never folded: it is the record of what its plan has spent.

CI measures the growth on pull requests. To check it locally, see the header of
`docs/scripts/measure-route-base.sh`. The rules are in
`engineering/decisions/2026-09-29-route-budget-soft-hard.md`.

## A small raise for an open feature PR, merged without the owner's ask

When a feature PR needs a route's eager-JS **ceiling** raised by 512 bytes or less, open the raise PR
(the ledger, its history row, at most one changeset) with a line `raise-for: #N`, alone, in its commit
message, naming the feature PR. The file that PR adds here must declare at least the raise for the route,
less any raise already merged for it. The safe-to-undo flow
then merges the raise like any other green, VERY HIGH, non-visual PR, once a day per route. The rules:
`engineering/workflow/fleet.md` §Desks, "What `tools/merge-eligible.mjs` checks".

## A plan allowance: raising the ceiling inside the feature PR

When the owner approved a 🗺️ plan with a byte allowance for a route
(`engineering/workflow/fleet.md` §🗺️ Plan gate), a PR on that plan that takes the route past its
**ceiling** raises the ceiling itself. Add two lines to the same file:

```
plan: https://github.com/Laticent/lattice/pull/3650#issuecomment-123
allowance: studio +12000 of 20000
studio: +12000
The plan's second slice ships the Studio's tag reader eagerly.
```

- **`plan:`** links the comment that holds the approved 🗺️ plan card, exactly in this form
  (`https://github.com/<owner>/<repo>/pull/<N>#issuecomment-<id>`, or `issues/<N>`).
- **`allowance: <route> +<bytes> of <total>`**: the bytes this PR spends, out of the plan's total
  for that route. The ceiling rises by exactly this much, so spend a little more than the overage
  you measured, and nothing when the route is under its ceiling.

Then, in `docs/`, run `npm run route-budget:rebaseline -- --plan --reason "<what grew>"` (it reads
the file before you commit it) and commit `route-budget.json` and `route-budget.history.md` in the
same PR. The gate fails when the ceiling rise and the spend differ, when this spend plus the plan's
earlier ones (their files stay here) passes the total, and when a PR deletes, edits or renames an
earlier plan file. When the allowance runs out, ask the owner for a bigger one. It moves the
eager-JS ceiling only; a soft target or any other metric still needs a reset PR. Rules:
`engineering/decisions/2026-09-29-route-budget-soft-hard.md` §9.
