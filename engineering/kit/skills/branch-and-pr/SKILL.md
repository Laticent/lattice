---
name: branch-and-pr
description: Use when starting work, committing, opening a PR, or when the base branch moves: one line of work per branch and PR, item-sized commits, rebase only on a real conflict, one changelog file per PR.
license: Apache-2.0
---

# Branches, commits and pull requests

Parallel agents turn every shared file into a merge conflict and every rebase into wasted CI. These
rules come from measuring what actually caused conflicts, ejections and rework.

## One line of work, one branch, one PR

- A branch belongs to one line of work for its whole life. Do not reuse it for something else.
- **Never stack PRs** (B based on A based on main). A stacked chain multiplies rebases and reviews,
  and one change to A ripples through all of them. Ship A, then branch B from the updated main.
- Batch a session's related slices into one PR with **one commit per item**, so review reads like a
  list and a single item can be reverted.
- Check for overlap before starting: if open PRs already touch the same files, coordinate or wait.

## Commits and PR titles

- Format: `area(scope): short summary`. Imperative, lower case, no trailing period.
- The PR body follows the project's template. Lead with one or two plain sentences, then: problem,
  what changed (files and functions), tests, caveats, and what was **not** verified.
- Link the issue with a closing keyword per issue it fully resolves; none for partial work. Before
  merge, make the issue's text match what shipped.

## Rebase only on a real conflict

**Never rebase or merge the base branch in just because it moved.** "Drift" costs a full CI run and
gains nothing: the merge queue or the merge itself tests the combination. Rebase (or merge the base
in, on a shared branch) only when the PR actually conflicts. A precheck script can answer that:
`node <plugin>/scripts/precheck.mjs` exits 0 when the PR merges cleanly. Never watch a branch for
drift.

## Changelog: one file per PR

Never edit a shared `CHANGELOG.md` in a PR; every parallel PR conflicts on its top lines. Each PR
adds one small file (a changeset or a `changelog.d/` fragment) whose first line is the release note.
The release step folds them in. Every user-visible change gets one; an internal change does not.

## Never commit a file generated from "everything"

An index, a catalog or a count generated from all the files in a folder changes in every PR that
touches that folder, so every pair of PRs conflicts. Generate it at build time and keep it out of git,
or generate it from one-file-per-item sources so each PR only adds its own file.

## Follow-ups

Work you defer goes in the issue tracker or a one-file-per-item follow-ups folder, never only in a
chat. Each entry says why it was deferred and what done looks like. Small work is never a follow-up:
do it now. Keep a budget: a PR that adds follow-ups without closing any says why.

## Ending a PR

A PR ends merged or closed by its owner. If another PR supersedes it, the newer one's owner closes
the old one with a link. Delete merged branches. Sync your local base after a squash merge before
starting the next branch.

## Hooks and drafts

Run the project's pre-commit and pre-push hooks; a failing hook is a cause to fix (`gates`). Open the
PR as a draft while you are still pushing checkpoints if your CI skips drafts; mark it ready when the
work is complete.

`<plugin>` is this plugin's own folder: two levels up from this skill's base directory
(`skills/<name>/`), the path Claude Code shows when it loads the skill.
