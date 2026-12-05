---
status: in-progress
summary: Publish Lattice's design system as Claude Code skills - a medium-neutral core, review loops and a web adapter whose rem and clamp() type is generated from Lattice's own scales - assembled by tools/build-design-kit.mjs, published to dist-kits:design/, and read by the Studio chat from the same files.
---

# The Laticent design kit: Lattice's design system as Claude Code skills

**Status:** building (2026-12-02, reshaped 2026-12-03). The owner asked for Lattice's taste, token
system and review loops as small skills, in the shape of emilkowalski/skills, to help the Studio chat
and any web app the owner or others build.

## The model: a medium-neutral system, one adapter per medium

The owner's correction (2026-12-03): "this isn't about lattice. This is about design systems. Think
design system for the webapp vs presentations vs Illustrator." And: on the web, type is "rem and clamp
so that it works with zoom", so not everything translates as-is.

Three layers:

1. **Carries over unchanged (core):** role names and their order, hierarchy rules (one reading size,
   1.25× steps, two axes of difference), measure in characters, contrast floors, paired inks, token
   roles, palette-blind components, the spacing scale's proportions, depth as named planes, the voice.
2. **Same intent, translated per medium (adapters):** the unit (rem, pt, a fraction of the frame), how
   the scale adapts to the frame (web: `clamp()` between a phone and a desktop width; print: fixed),
   light and dark (web: `light-dark()` + `color-scheme`).
3. **Only one medium has it:** web zoom and reflow, touch targets, focus, font loading, stacking
   contexts; print bleed and CMYK; slide projection distance and frame overflow.

Lattice already curates the key semantic: its narrow (portrait) scale compresses the display roles
while body holds (h1 is 2.99× body on a wide frame, 2.08× on a narrow one). The web adapter generates
its `clamp()` tokens from exactly those two scales, with body pinned at `1rem`.

## Skills

| Group | Skills |
|---|---|
| Core | `design-taste` · `design-tokens` · `design-type` · `design-color` · `design-space` · `design-voice` |
| Review | `review-screen` · `review-break-it` · `review-jank` · `review-a11y` · `review-learn-taste` |
| Web adapter | `web-type` · `web-tokens` · `web-layout`, plus `tokens.css` |

The slides adapter is Lattice itself: its 19 deck skills ship in the agent kit (`dist-kits:agent/`), not
here, so nothing is published twice. A print adapter is not built yet.

## One source of truth

- **Sources:** `design/kit/src/<name>.md`, short and rule-dense, citing their canonical docs. Directives
  the build resolves: `kit:include <path>#<heading>` (a canonical section verbatim), `kit:type-ratios`
  (from `lib/typography/scale.js`), `kit:web-type` (rem + `clamp()` from the same scales), `kit:web-space`
  (the `--sp-*` coefficients from `lib/base/base.tokens.css`, in rem), `kit:web-z` (the web z-index planes, each with the core plane it implements), `kit:web-radius` (the `--radius-*` coefficients, in rem). `tokens.css` also carries `--shadow-card`, blur 12px at opacity 0.05, inside `design/design-principles.md` §1.8's 8–16px and 0.03–0.06.
- **Build:** `tools/build-design-kit.mjs`, a step of `npm run build` gated by `build:check`. It writes the
  committed `design/kit/skills/<name>/SKILL.md` and `design/kit/index.json`, and `dist/design-kit/`
  (plugin manifests, skills, `tokens.css`, `LICENSE`, `NOTICE`, `README.md`). It fails on an unresolved
  directive, a missing cited file, an undefined token, or a description over 200 characters.
- **Publish:** `.github/workflows/publish-kits.yml` copies `dist/design-kit/` to `dist-kits:design/`
  (owner consent: command-center event e5133d31, 2026-12-02).

## Measured: what browser zoom does to the web type

Computed from the tokens and confirmed in Chromium with `tokens.css` on a specimen page: 1440px window,
zoom EMULATED as a narrower viewport at a higher pixel ratio, not real browser zoom (#23). Body, compact
and meta scale exactly (200% at 200% zoom). Fluid roles grow by less, because zoom narrows the viewport:
h2–h4 about 190%, h1 163%, hero 151% at 200% zoom; at 300% zoom h1 220%, hero 194%. No horizontal
scroll at 320px or at 200% zoom. A 20px user default lifts body to 20px and every role with it.

WCAG 1.4.4 covers all text, headings included, and auditors disagree on whether fluid headings that
reach 200% only at a higher zoom pass. `web-type` says so and gives both choices: fluid (the default;
titles compress on phones) or strict (each display role fixed at its 1280px rem; every role zooms
exactly). A maker-checker review of the reshape caught the first draft's claim that 1.4.4 protects only
reading text.

## How the Studio chat reads it

The chat's `read_guide` serves `design/kit/skills/*/SKILL.md`, the files the kit ships. It offers the
core and review skills (`studio: true` in the index); the web adapter is not a deck topic. Listing the 11
topics adds about 400 tokens to each cloud-tier prompt; a body loads only when asked for. Tests fail if
a kit skill is missing from the chat's topics or shelf, or if the chat serves text that differs from the
kit's. The Architect's name stays (#3776 renames it).

## License

Apache-2.0 for the whole kit, as the owner decided (2026-12-02, "Apache for the kit"), with the `LICENSE`
text and `NOTICE` lines the `@laticent` libraries use.
