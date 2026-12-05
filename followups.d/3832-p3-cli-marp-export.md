---
origin: 3832
priority: P3
recorded: 2026-12-05
area: engine
severity: low
deferred: off-path — the owner scoped it out of portable-skills on 2026-12-05; a CLI feature of its own
swimlane: engineering/decisions/2026-12-05-portable-skills.md
source: https://github.com/Laticent/lattice/pull/3832
---

# The CLI has no Marp export; three skills tell an outside user to run `npm run export:marp`

```text
  P3 · [no ticket, E2 #3522] add a `lattice` command for the Marp export
       why now   — cli.md:69, import.md:119 and the AI kit's render/lattice-export-to-marp.md
                   and authoring/registers.md:433 send users to `npm run export:marp`, which
                   needs a clone. Under the portable-skills verb table this verb has no CLI row.
       where     — the export:marp script and lattice.js's command table
       done when — `lattice <deck.md> <out>` (or a subcommand) writes the Marp bundle, and the
                   verb table maps "export for Marp" to it
       evidence  — the exported deck opening in Marp for VS Code
       verify    — tier 1 checker; integration test for the bundle
```
