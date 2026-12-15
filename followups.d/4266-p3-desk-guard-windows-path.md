---
origin: 4266
priority: P3
recorded: 2026-12-15
area: infra
severity: low
swimlane: engineering/development.md
deferred: blocked — a change to a Claude hook is the owner's call (CLAUDE.md SECOND FILTER)
source: https://github.com/Laticent/lattice/pull/4266
---

# The desk-guard hook's fallback root breaks on Windows

```text
  P3 · [no ticket] .claude/hooks/desk-guard.mjs:29 falls back to new URL(import.meta.url).pathname
       why       — on Windows that gives /D:/..., and path.resolve turns it into D:\D:\... #4266 fixed
                   the same bug in two e2e specs, 20 tools and one docs test. The hook reads
                   CLAUDE_PROJECT_DIR first, which Claude Code sets, so only the fallback is wrong.
       fix       — import { fileURLToPath } from 'node:url';
                   path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
       needs     — the owner's OK to change a hook
       done when — the hook has no URL .pathname, and its tests pass
```
