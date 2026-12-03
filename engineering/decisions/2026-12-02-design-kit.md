---
status: in-progress
summary: Publish Lattice's design language as Claude Code skills - six portable Foundations, five Review loops and the Lattice deck skills - assembled by tools/build-design-kit.mjs from the canonical docs and code, published to dist-kits:design/, and read by the Studio chat from the same files.
---

# The Laticent design kit — Lattice's design language as Claude Code skills

**Status:** building (2026-12-02). Owner asks: publish Lattice's taste, token system and review
loops as small skills, in the shape of emilkowalski/skills, so they help the Studio chat and any web
app the owner or others build.

## What is portable, and what is not

Portable (**Foundations**): the taste and the 10/10 bar; role-based tokens with palette-blind
components, light/dark and color-vision palettes; the 12-role type scale and the type concepts with
their numbers; contrast and categorical data colors; space with `padding`/`gap` (no `margin`) and
named z-planes; the house voice. Portable (**Review loops**): the 10/10 screen review, break-it with
worst-case content, jank and layout stability, accessibility, and learn-taste (turn a correction into
a written rule, as `engineering/owner-profile.md` does by hand).

Not portable: anything about slides, `@meta`, Marp, `cqi` container units, layouts, decks. Those stay
in the **Lattice** group: the existing `design/skills/` deck skills, shipped as `lattice-*` and labeled
Lattice-specific.

## Skills

| Group | Skills |
|---|---|
| Foundations | `design-taste` · `design-tokens` · `design-type` · `design-color` · `design-space` · `design-voice` |
| Review | `review-screen` · `review-break-it` · `review-jank` · `review-a11y` · `review-learn-taste` |
| Lattice | the 19 `design/skills/*.md`, as `lattice-<name>` |

Each skill is a `SKILL.md` with `name`, `description` and `license: Apache-2.0` front matter, short and
rule-dense.

## One source of truth

- **Sources:** `design/kit/src/<name>.md`. Rule-dense prose that cites its canonical doc per rule, plus
  directives the build resolves: `<!-- kit:include <path>#<heading> -->` pulls a section verbatim
  from a canonical doc; `<!-- kit:type-scale -->` and `<!-- kit:z-planes -->` print tables from the
  code (`lib/typography/scale.js`, `lib/base/base.tokens.css`). Numbers therefore never drift.
- **Build:** `tools/build-design-kit.mjs` (a step of `npm run build`, checked by `build:check`)
  assembles the sources into committed `design/kit/skills/<name>/SKILL.md` plus `design/kit/index.json`,
  and writes the plugin to `dist/design-kit/`: `.claude-plugin/plugin.json`, `skills/` (Foundations,
  Review, and the Lattice skills copied from `design/skills/`), `tokens.css` (a starter, from the indaco
  palette's token names), `LICENSE` (Apache-2.0) and `NOTICE`. It fails on an unresolved include or a
  cited path that does not exist.
- **Publish:** `.github/workflows/publish-kits.yml` copies `dist/design-kit/` to `dist-kits:design/`
  beside `agent/` and `marp/`, and its path filter gains `design/kit/**` and the build tool. This is a
  CI change, so it is the owner's call (SECOND FILTER).

## How the Studio chat reads it

The chat's `read_guide` tool already serves `design/skills/*` lazily (`agent-library.ts`). It gains the
Foundations and Review skills from `design/kit/skills/*/SKILL.md`, the same committed files the kit
ships, offered as topics from `design/kit/index.json`. No prompt cost until the model asks. A unit test
fails when a kit skill is missing from the Studio's topics, or when the text the Studio serves differs
from the kit's `SKILL.md`. The Architect's name stays as is (#3776 renames it).

## License

The Foundations and Review skills, `tokens.css` and the plugin manifest: Apache-2.0, as the owner
decided (2026-12-02, "Apache for the kit"), with the `LICENSE` text and `NOTICE` lines the `@laticent`
libraries use. The `lattice-*` deck skills keep the repository's AGPL-3.0-only, as the agent kit ships
them, until the owner says whether "Apache for the kit" covers them too: relicensing them is a
one-line change in `tools/build-design-kit.mjs` (`DECK_LICENSE_ID`).
