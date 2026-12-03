# Workflow — commits, changesets and opening a PR

## Commit discipline

- Small, focused units. One logical change per commit.
- Message format: `area(scope): short summary` — follow `git log` for the established pattern.
- If a fix is non-obvious, add a gotcha **before** committing, and link it from the commit message. Write it as a `##` entry in the matching `engineering/gotchas/<topic>.md`, and nothing else: the symptom index is generated into `dist/engineering/gotchas.md` on install, and `engineering/gotchas.md` is the hand-written guide, where an entry would never be listed (`gotchas:index:check` refuses one). **Keep the heading to a scannable symptom**: it is rendered twice per index row (link label, then slugged again as the anchor), so a character there costs two, and a heading over `ROW_CAP` (280 characters of row, in `tools/build-gotchas-index.js`) makes `npm run gotchas:index:check`, and so `build:check`, refuse and name the entry (the plain write only warns). Put the detail in the entry body, where nobody pays for it until they open the topic file.
- Gallery edits and feature decks: look at the render locally (`npm run preview -- <deck>`), and commit only the markdown. CI shows the before/after on the PR, and the nightly bless commits the PDFs to `main`.

## Changelog entries — one file per PR (`.changeset/`)

**Record the change in a changeset: `npx changeset`, or a file in `.changeset/` by
hand. Never edit a `CHANGELOG.md`.** This is HARD RULE #10; the full contract
(front matter, bumps, the first-line rule, which packages may be named) is in
`.changeset/README.md`, and the reasoning is
`engineering/decisions/2026-10-07-first-npm-release.md` §11 (Changesets) and
`engineering/decisions/2026-08-11-changelog-fragments.md` (one file per PR).

**A `changelog.d/` fragment still works.** The contract is unchanged
(`changelog.d/README.md`), and the release converts each pending fragment into a
changeset for `@laticent/lattice` with the bump its category always picked. A
fragment cannot name a library, so a library change needs a changeset.

**Why one file per PR, in one measurement.** The old `CHANGELOG.md` `## Unreleased`
was one shared region every PR appended to at the top, so two PRs in flight always
edited the same lines. Under a merge queue that is not a conflict you resolve once
— it is an **ejection**, and an ejection **silently clears auto-merge**, so the PR
goes green again and merges nothing. Shipping five PRs in one evening produced
**seven ejections, every one a `MERGE_CONFLICT` on `CHANGELOG.md`**:

| PR | ejections | what landed in the gap |
|---|---|---|
| #1566 | 6 | 3 sibling PRs, 3 unrelated (#1568, #1573, #1561/#1580) |
| #1560 | 1 | a sibling |

Every resolution was the same mechanical "keep both entries"; #1566 needed six
cycles across about four hours for a change whose content stopped moving after
the second. Two PRs never write the same changeset file, so the conflict cannot
occur.

**The release consumes them.** Release (prepare) runs `tools/release.js
--prepare`: it converts the pending fragments, runs `changeset version` (which
bumps each named package, writes each package's `CHANGELOG.md`, and deletes the
changesets), and commits that as the release PR, serialized behind the `release`
concurrency group. `npx changeset status --verbose` previews the bumps at any
time. The first release, 1.0.0, bumps nothing and archives what is pending; see
`RELEASE.md`.

**Nothing regenerates a `CHANGELOG.md` per PR, on purpose.** Assembling at build
time would make it a generated-from-*everything* committed artifact byte-gated
by `build:check` — which is the *other* merge-queue hazard (#1594, and #1547
before it). That trades a visible conflict for a silent ejection, which is
strictly worse.

## Before opening a PR

1. `npm test` — full unit suite must be green.
2. `npm run test:integration` — rebuilds both galleries through both renderers; asserts page-count parity. This is the merge gate in CI.
3. `npm run lint` — Biome over every JS file. CI runs this on Node 22/24.
4. If you touched CSS or themes, confirm the visual result in a rebuilt PDF. If you cannot rebuild, say so explicitly — do not claim success.
5. Rebase onto current `main` **only if the branch conflicts with it** (or you
   need code from `main`). Being behind is fine; the merge queue re-tests on
   current `main` (`engineering/workflow/open-pr.md` §Keeping an open PR mergeable):
   ```bash
   git fetch origin
   git rebase origin/main
   ```

   Two conflicts recur on nearly every rebase here — resolve them
   mechanically, never hand-merge:

   - **Generated artifacts** (`dist/**`, `docs/public/playground/*.js`)
     conflict constantly. Don't merge them by hand — take *either* side just
     to continue (you're about to overwrite it), finish the rebase, then
     **regenerate** with `npm run build` and fold the result into its owning
     commit (`git commit --fixup=<sha>` then `git rebase -i --autosquash`).
     The build is deterministic, so `npm run build:check` on a **clean** tree
     is the real proof HEAD is fresh (uncommitted-but-rebuilt files mask a
     stale HEAD).
   - **`CHANGELOG.md` `## Unreleased`** used to conflict on every rebase.
     It no longer should: entries are per-PR changesets (see § Changelog entries
     below), and the root `CHANGELOG.md` is an index that takes no entries. If
     you still hit one — an older branch that edited a changelog, or a
     changeset or fragment two branches genuinely named the same — resolve by
     **keeping both** entries, never picking a side.
   - A PDF conflict should not happen any more: pull requests do not commit
     PDFs, and only the nightly bless writes them. If an older branch still
     carries one, take `main`'s copy (`git checkout origin/main -- <file>`)
     or drop it from the branch; the bless re-renders it after the merge.

   Force-push the rebased branch with `git push --force-with-lease` — never
   plain `--force`.

For inner-loop iteration, scoped test scripts (`test:palette`, `test:components`, …), `test:watch`, the pre-commit / pre-push / commit-msg hooks, coverage, and the integration-test cache all live in `engineering/development.md`. That file is the tooling reference; this one is the process reference.
