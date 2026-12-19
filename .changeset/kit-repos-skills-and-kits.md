---
---

The design kit now publishes as a Claude Code plugin to the `laticent` marketplace in Laticent/skills (`/plugin marketplace add Laticent/skills`, then `/plugin install design@laticent`), and the AI and Marp kits to Laticent/kits.

Every publish of `main` now also pushes two public repositories, once the org's kit-repos GitHub App is configured. Laticent/skills holds `plugins/design` (the 14 design skills and `tokens.css`, Apache-2.0). The deck skills follow as `plugins/lattice` once they work outside this repository with the npm `lattice` CLI; until then they ship in the AI kit as before. Laticent/kits holds `ai/` (the agent kit) and `marp/` (the Marp kit), file for file. Only a publish from `main` reaches them, as one ordinary commit, never a force-push; the plugins carry no fixed version, so `/plugin update` picks up each publish. The `dist-kits` branch is retired: the kits publish only to these repositories, and every link that pointed at it now points at Laticent/kits. The design kit's README now gives the marketplace install first.
