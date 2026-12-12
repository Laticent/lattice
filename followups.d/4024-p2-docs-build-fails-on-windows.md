---
origin: 4024
priority: P2
recorded: 2026-12-12
area: website
severity: medium
deferred: off-path — a docs build bug in lib/core and the docs scripts, outside the desktop app; found while proving #4114 on a Windows runner
swimlane: engineering/decisions/2026-09-24-lattice-studio-desktop.md
source: https://github.com/Laticent/lattice/pull/4114
---

# The docs site does not build on Windows

```text
  P2 · [no ticket] make `npm run build:e2e` (and `build`) pass on Windows
       why now   — the desktop app embeds docs/dist, and its Windows release job (plan #4024,
                   D4) must either build the Studio on Windows or carry a Linux build across.
                   Two failures on windows-2025 (warm harness, #4114, 2026-12-12):
                     1. an npm script sets a variable POSIX-style (LATTICE_E2E_HTTP_FETCH=… cmd);
                        cmd.exe refuses it. Running npm scripts with Git Bash gets past it.
                     2. bake-newcomer-frame: "ReferenceError: require is not defined" at
                        lib/core/front-matter-key.js:39 under Vite's SSR runner (astro build
                        itself finished; the bake steps and csp.mjs did not run).
       done when — build:e2e exits 0 on windows-2025 and csp.mjs writes its policy there
       cost      — M: a cross-env (or node) form for the script; an ESM-safe load in
                   front-matter-key.js; a platform suite that runs the build
```
