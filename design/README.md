# Laticent design kit

Lattice's design system as Claude Code skills. The system is medium-neutral; each medium gets an
adapter that says how the system maps onto it.

- **Core** (`design-*`): taste, token roles, type, color, space and depth, voice. True on any medium.
- **Review** (`review-*`): the loops that hold a surface to the bar. Any medium.
- **Web adapter** (`web-*`): the core translated for a web app: rem and `clamp()` type, rem space,
  CSS custom properties, `light-dark()`, z-index planes, zoom and reflow. Plus `tokens.css`.
- **Slides adapter:** Lattice itself. Its deck skills ship in the AI kit,
  [Laticent/kits](https://github.com/Laticent/kits) under `ai/`.
- **Print adapter:** not built yet.

Each skill is a `SKILL.md` an agent loads only when its description matches the task, so the kit
costs about 100 tokens a skill until one is used.

## Install

As a Claude Code plugin, from the `laticent` marketplace in
[Laticent/skills](https://github.com/Laticent/skills) (it publishes from Lattice's `main`):

```text
/plugin marketplace add Laticent/skills
/plugin install design@laticent
```

Or copy the skills into `~/.claude/skills/` (everywhere) or `.claude/skills/` (one project):

```sh
cp -r skills/* ~/.claude/skills/
```

Either way, copy `tokens.css` into your app as the start of its theme. A plugin install keeps it
in the plugin's folder, `~/.claude/plugins/cache/laticent/design/<version>/tokens.css`; a copy
keeps it beside `skills/` here.

## Core

| Skill | Use when |
|---|---|
| `design-color` | Use when picking colors or checking contrast: the WCAG floors per token tier, paired inks on fills, categorical data colors in fill, mark and ink tiers, and color-blind-safe charts. |
| `design-space` | Use when laying out anything on any medium: one 8-unit spacing scale, the container owns the space between its children, cards, alignment, and named depth planes instead of ad hoc stacking. |
| `design-taste` | Use before designing or judging anything a person sees (a screen, a slide, a page, a print piece): the Laticent taste in rules, and the 10/10 bar a surface must clear before it ships. |
| `design-tokens` | Use when setting up or extending a design system's tokens on any medium: role-based names, palette-blind components, light and dark as one token, paired inks, and color-vision palettes. |
| `design-type` | Use when choosing or checking type on any medium: twelve role-named sizes, their ratios to body on wide, square and narrow frames, and the step and measure numbers that keep a hierarchy readable. |
| `design-voice` | Use when writing any words a person reads in a product or its docs: headings that state the claim, active voice with named actors, concrete nouns, plain short sentences, American spelling. |

## Review

| Skill | Use when |
|---|---|
| `review-a11y` | Use when reviewing any surface for accessibility: contrast in both modes, color never the only signal, text alternatives, reading and focus order, keyboard paths, type size, zoom and motion. |
| `review-break-it` | Use after a component looks right with friendly content: feed it the worst real content (long words, empty values, huge numbers, many items, other scripts) and fix every way it breaks. |
| `review-jank` | Use when anything on a screen should hold still but might move: anchors that drift as content grows, boxes that collide, content that crowds its frame, and text that re-flows when a font loads. |
| `review-learn-taste` | Use when a person corrects your design, wording or process: turn the correction into a short written rule with its date and the person's words, so the same note never has to be given twice. |
| `review-screen` | Use before calling any screen, slide, page or component done: look at it rendered at every size and mode you ship, score it on the 10/10 rubric, fix what falls short, and look again. |

## Web adapter

| Skill | Use when |
|---|---|
| `web-layout` | Use when laying out a web app: rem spacing tokens, padding and gap instead of margin, container queries, reflow at 320px and 200% zoom, 44px touch targets, and named z-index planes. |
| `web-tokens` | Use when putting design tokens into a web app: CSS custom properties, light and dark with color-scheme and light-dark(), the starter tokens.css, and no color literals in components. |
| `web-type` | Use when setting type in a web app: the twelve roles as rem and clamp() tokens, why body stays 1rem, fluid display sizes that still scale with browser zoom and the user's text size, and measure in ch. |

## License

Apache-2.0: see `LICENSE` and `NOTICE`. Generated from the Lattice repository by
`tools/build-design-kit.mjs`; edit the sources there, not these files.
