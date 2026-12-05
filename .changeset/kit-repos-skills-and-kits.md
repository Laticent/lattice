---
---

The design kit and the deck skills now publish as Claude Code plugins to the `laticent` marketplace in Laticent/skills (`/plugin marketplace add Laticent/skills`, then `/plugin install design@laticent` or `lattice@laticent`), and the AI and Marp kits to Laticent/kits.

Every publish of `main` now also pushes two public repositories, once the org's kit-repos GitHub App is configured. Laticent/skills holds `plugins/design` (the 14 design skills and `tokens.css`, Apache-2.0) and `plugins/lattice` (`lattice-decks` plus the 19 deck skills as `lattice-<name>`, AGPL-3.0 with the output exception). Laticent/kits holds `ai/` (the agent kit) and `marp/` (the Marp kit), file for file. Only a publish from `main` reaches them, as one ordinary commit, never a force-push; the plugins carry no fixed version, so `/plugin update` picks up each publish, and the `dist-kits` branch keeps publishing as before so its links still work. The design kit's README now gives the marketplace install first.
