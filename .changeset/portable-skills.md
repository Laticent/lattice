---
"@laticent/lattice": minor
---

The deck skills now work outside this repository. Each step names a `lattice` command, so any agent that can run the npm CLI can follow it, Claude or not.

- The 14 deck skills (writing, editing, restyling and checking a deck, charts, diagrams, math, notes, typography, lenses, import, the CLI and the Studio) say `lattice lint deck.md`, not `npm run lint:deck`. Contributor steps sit inside `<!-- repo-only -->` blocks.
- The npm package and the agent kit ship each skill without its repo-only blocks.
- In the Studio chat, each skill ends with a "How to act here" table: the Studio tool for each `lattice` command (`check_deck`, `read_component`, `render_slide`). `design/skills/verbs.json` holds that table. A skill too long to send whole still sends that table, beside its section list.
- The `lattice-decks` skill's references point at `npx @laticent/lattice lint` and `lattice layouts`, not at kit files a plugin does not carry.
- The component docs, the layout catalog and the capacity hints say `lattice lint` too.
- The five skills that build a theme, finish, component, chart kind or gallery still work only in this repository, until a later change gives them a package path.
