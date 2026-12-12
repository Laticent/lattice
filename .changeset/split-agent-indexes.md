---
---

The generated agent indexes are now a one-screen page plus small pages: `dist/engineering/capabilities.md`, `decisions.md` and `gotchas.md` each list their pages (0.7k–1.3k tokens), and the rows live under `dist/engineering/capabilities/`, `decisions/` and `gotchas/` (at most ~5k tokens a page, down from 18k–57k for the whole file). Grep the folder: `grep -rni <term> dist/engineering/capabilities/`. `engineering/development.md` is now an index of eight topic files under `engineering/development/`. Decision `engineering/decisions/2026-12-11-split-agent-indexes.md`.
