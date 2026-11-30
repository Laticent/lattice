---
group: Project queue
---
Show which open PRs touch the same files: the top overlapping pairs, hot files (open in 3+ PRs) and a suggested merge order (independent PRs first, then each cluster smaller-first), in about 25 lines. `--branch <name> [--files …]` answers "who else is in these files?" before a branch starts; `--json` feeds the fleet board; `--verbose` lists everything. Changesets and generated files are left out; drafts count, bots do not. A re-run refetches only PRs whose head moved. File overlap is a lead, not a conflict: `merge:order` checks the real one.
