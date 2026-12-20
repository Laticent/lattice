---
status: shipped
summary: CI runs the installed-package test on exactly the engines.node floor (22.17.0), because every other leg runs the newest 22.x; set by PR 3687 and PR 3703 (owner, 2026-11-30)
last-updated: 2026-12-18
---

# 2026-12-18 — CI runs the package on its Node floor (from the record of PRs 3687 and 3703)

This note records a contract that shipped without a note of its own. It is written from the
record for `NFR-COMPAT-001` in `../requirements/requirements.yml`, and adds no new decision.

## The symptom

Every CI leg pinned `node-version: 22`, the newest 22.x. So a floor stated too low in
`engines.node` would pass CI unseen, and the old `>=22.13.0` floor did; the checker on #3687 caught it: Node 22.13 to 22.16 mishandle an ES module
that imports both the package and a CommonJS file requiring it (22.13 and 22.14 throw
`ERR_REQUIRE_CYCLE_MODULE`; 22.15 and 22.16 hand the CommonJS file `undefined`).

## The rule, as shipped

- **The floor is `>=22.17.0`** (owner, 2026-11-30, in PR #3687, merged 2026-11-30). 22.17.0 is the
  first 22.x that loads the package's ES entry correctly, bisected across 10 Node versions.
- **One CI step runs the floor itself** (owner, 2026-11-30; PR #3703, merged 2026-11-30). In the
  merge queue, integration shard 2 switches to Node 22.17.0 and runs
  `test/integration/export/installed-package.test.js` again. #3687 left this step to its own small
  CI PR, by the owner's call.
- **The two cannot drift.** `test/unit/tools/ci-node-floor.test.js` fails if that step's version
  and `engines.node` disagree, so raising the floor moves both.

## Where it lives

`packages/lattice/package.json` (`engines.node`), `.github/workflows/ci.yml` (integration shard 2),
`test/unit/tools/ci-node-floor.test.js`, `../development/setup.md` §Node.
