---
status: in-progress
summary: Lattice's deck skills must work outside this repository, for any model, with the npm `lattice` CLI. An audit of the 20 skills, the AI kit and the plugin found 464 repo-only steps. The fix is one shared spine of skill text whose actions are named verbs, mapped by one generated table to a CLI command, a Studio chat tool or a repo script, with contributor passages in repo-only sections the plugin, kit and Studio builds strip.
---

# Portable skills: deck skills that work outside Lattice

**Status:** S2 done (2026-12-05); the plan's slices S3 to S7 follow. **Plan:** the 🗺️ portable-skills
card on #3832, approved by the owner on 2026-12-05 (event `8c8a54a8-dab9-4806-8e85-28cbf3c791d8`).
**Epic:** E2, agent knowledge and discovery (#3522), under the agent-native initiative (#3531).

## The owner's goal

The owner, 2026-12-05: people use these skills outside Lattice to create decks, plugins, themes and
finishes, through the `lattice` CLI from npm. Claude, Gemini, OpenAI, open-weight and small local models
all need to know how to author them; a model that can run commands uses the CLI to render. The Studio
stays the full experience and the priority, and not everyone wants a terminal, but Lattice must be
agent-native outside it too.

## What the audit found (S2)

One hand-written text, `design/skills/*.md`, reaches every surface word for word: the AI kit copies it
byte for byte (`tools/build-agent-kit.mjs`, the copy loop, pinned by
`test/unit/tools/agent-kit-structure.test.js`), the Studio chat's `read_guide` reads it raw
(`docs/src/components/studio/agent-library.ts`), and the npm package ships `design/skills/`. No surface
adapts a step, so `npm run lint:deck` reaches a plugin user and the Studio chat alike. The plugin's
`lattice-decks` is a separate generated text, and 13 of its pointers lead to files the plugin does not ship.

The 464 repo-only instructions (422 in `design/skills/`, 42 in the AI kit and plugin; 14 more are the
design kit's `Sources:` footers):

| Fix | Rows | What it means |
|---|---|---|
| Rewrite to the CLI | 71 | A command exists today, mostly `npm run lint:deck` → `lattice lint` |
| Bundle a file | 132 | Ship the target, or point at the copy the kit already ships |
| Needs a CLI feature | 47 | No command yet (below) |
| Repo-only section | 194 | Contributor material: decisions, tests, gates, generators |
| Drop | 18 | Dead references, such as the `dataviz` skill that exists nowhere |
| Needs a Studio tool | 2 | The chat cannot do it |

**CLI gaps.** Deck authoring: list layouts with purpose and capacity (`packages list --type component`
gives names only); print a slide skeleton (`npm run new:slide -- <name>`); print a layout's docs (the
files ship in the npm package, but no command prints them); `fmt`, `migrate meta|notes` and
`packages new plugin` work but are missing from `--help all`. Packaging: theme, finish and component
scaffolds; theme, contrast and typography audits; a shipped preview deck for a theme. Other: a Marp
export (`npm run export:marp`), a lens approval hash, explaining a lint rule by id.

**Studio chat gaps.** No tool applies lint fixes; none creates a theme, finish, component or lens; none
exports a deck; none audits contrast. Plugin docs (mermaid, math, chart family) and most canon docs are
unreachable, and five skills are not `read_guide` topics while `studio.md` points the chat at one.

## The design: one spine, actions as verbs

The owner chose (2026-12-05): one shared text, not per-surface copies.

- **Actions are verbs.** A skill says "check the deck", "list the layouts", "print the skeleton for
  `<layout>`", "render a preview", never a command. One generated table maps each verb to the CLI
  command, the Studio chat tool and the repo script; each build resolves the verb for its surface. A new
  CLI command or chat tool changes one row, not twenty skills.
- **Contributor passages are marked repo-only.** The plugin, AI kit and Studio builds strip them; the
  repo's `.claude/skills/` keeps them.
- **References resolve in every bundle.** A skill cites a file only if every surface carries it: the
  plugin bundles the layout docs and authoring rules its `lattice-decks` points to (about 0.8 MB), and a
  gate fails any skill text that names a repo-only path or an `npm run` script outside a repo-only section.

## Scope

The owner chose (2026-12-05): the deck-authoring CLI gaps close in S3 (list layouts, skeleton, layout
docs, the missing help text), enough for any model to write, check and render a deck. The theme, finish
and component scaffolds and audits join S7, where the extending skills end in a package. The Marp export
and the Studio chat gaps are follow-ups under E2.
