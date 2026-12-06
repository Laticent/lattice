---
origin: 3817
priority: P2
recorded: 2026-12-05
area: website
severity: medium
swimlane: engineering/decisions/2026-12-05-css-architecture.md
source: https://github.com/Laticent/lattice/pull/3817
deferred: off-path — found while measuring the Studio for the CSS line; fixing a Studio bench is not CSS work and the owner asked for a lean pass
---

# The Studio frame bench fails every run: it never finds the editor

```text
  P2 · [no ticket] `node docs/scripts/frame-bench.mjs` fails 5 of 5 runs on main
       why now   — the bench HARD RULE #19 and #23 require for any Studio preview-speed claim cannot
                   run: on a fresh `npm run build` of docs (commit 45dec83c1), every run fails with
                   "Waiting for selector `.cm-content` failed" after `page.goto(`${base}${opts.url}?perf`)`
                   (frame-bench.mjs:130). The editor still uses CodeMirror (`.cm-content` appears in
                   src/components/studio), so the bench likely loads a route or viewport where the editor
                   is not mounted, or waits before it mounts. Not diagnosed.
       where     — docs/scripts/frame-bench.mjs (its url option and its editor wait).
       done when — `node scripts/frame-bench.mjs --cpu 4 --runs 5 --net none` completes and prints the
                   patch, restyle and write frame times.
       evidence  — the bench's output on main before and after.
       verify    — tier 1 checker.
```
