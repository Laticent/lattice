---
status: in-progress
summary: Lattice's deck skills must work outside this repository, for any model, with the npm `lattice` CLI. An audit of the 20 skills, the AI kit and the plugin found 464 repo-only steps. The fix is one shared spine of skill text whose actions are named verbs, mapped by one generated table to a CLI command, a Studio chat tool or a repo script, with contributor passages in repo-only sections the plugin, kit and Studio builds strip.
---

# Portable skills: deck skills that work outside Lattice

**Status:** S2 done (2026-12-05); the plan's slices S3 to S7 follow. **Plan:** the 🗺️ portable-skills
card on #3832, approved by the owner on 2026-12-05 (event `8c8a54a8-dab9-4806-8e85-28cbf3c791d8`).
**Epic:** E2, agent knowledge and discovery (#3522), under the agent-native initiative (#3531).

## The owner's goal

The owner, 2026-12-05: people use these skills outside Lattice to create decks, plugins, palettes and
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
`packages new plugin` work but are missing from `--help all`. Packaging: palette, finish and layout
scaffolds; palette, contrast and typography audits; a shipped preview deck for a palette. Other: a Marp
export (`npm run export:marp`), a lens approval hash, explaining a lint rule by id.

**Studio chat gaps.** No tool applies lint fixes; none creates a palette, finish, layout or lens; none
exports a deck; none audits contrast. Plugin docs (mermaid, math, chart family) and most canon docs are
unreachable, and five skills are not `read_guide` topics while `studio.md` points the chat at one.

## The design: one spine, actions as verbs

The owner chose (2026-12-05): one shared text, not per-surface copies.

- **Actions are verbs, spelled as their CLI command.** A skill says `lattice lint deck.md`,
  `lattice layouts`, `lattice layouts skeleton <layout>`, `lattice deck.md deck.png`: the one spelling
  every shell surface shares. `design/skills/verbs.json` maps each command to the Studio chat tool and
  the repo script, with a `match` regex that finds it in a skill. The Studio chat appends a "How to act
  here" table of the rows a skill uses. A new CLI command or chat tool changes one row, not twenty
  skills. (As built: an abstract verb would have needed a per-surface rewrite of every sentence; the
  CLI spelling already reads right on every shell surface, so only the Studio needs the table.)
- **Contributor passages are marked repo-only**, each marker alone on its line at column 0.
  `lib/authoring/skill-surface.js` strips them for the npm package, the AI kit, the plugin and the
  Studio; the repo reads the source as written, and its `.claude/skills/` pointer says `lattice` is
  `node lattice.js` here.
- **References resolve in every bundle.** A skill names a file only if every surface carries it. The
  plugin's `lattice-decks` references point at `npx @laticent/lattice lint` and `lattice layouts docs`
  instead of kit files (`tools/build-agent-kit.mjs` `SKILL_REWRITES`, which fails the build when a
  pattern stops matching), so the plugin bundles no layout docs. Gates:
  `test/unit/tools/skill-portability.test.js` fails a deck skill that names an `npm run` script, a repo
  script name, a repo path or a harness-only tool outside a repo-only block, or a `lattice` command the
  verb table lacks; `test/unit/tools/kit-repos.test.js` runs the same check over every file the plugin
  ships.

## Scope

The owner chose (2026-12-05): the deck-authoring CLI gaps close in S3 (list layouts, skeleton, layout
docs, the missing help text), enough for any model to write, check and render a deck. The palette, finish
and layout scaffolds and audits join S7, where the extending skills end in a package. The Marp export
and the Studio chat gaps are follow-ups under E2.
