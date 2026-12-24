---
status: in-progress
summary: Publish Lattice's design system as Claude Code skills - a medium-neutral core, review loops and a web adapter whose rem and clamp() type is generated from Lattice's own scales - assembled by tools/build-design-kit.mjs, published to dist-kits:design/ and as plugins in Laticent/skills (with the AI and Marp kits in Laticent/kits), and read by the Studio chat from the same files.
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
   roles, palette-blind layouts, the spacing scale's proportions, depth as named planes, the voice.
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
| Core | `design-taste` · `design-tokens` · `design-type` · `design-color` · `design-space` · `design-voice` · `design-style` (added 2026-12-24) |
| Review | `review-screen` · `review-break-it` · `review-jank` · `review-a11y` · `review-learn-taste` |
| Web adapter | `web-type` · `web-tokens` · `web-layout` · `web-motion` (added 2026-12-23, from `engineering/motion.md`), plus `tokens.css` |

The slides adapter is Lattice itself: its 19 deck skills ship in the agent kit (`dist-kits:agent/`), not
here, so nothing is published twice. A print adapter is not built yet.

## One source of truth

- **Sources:** `design/kit/src/<name>.md`, short and rule-dense, citing their canonical docs. Directives
  the build resolves: `kit:include <path>#<heading>` (a canonical section verbatim), `kit:type-ratios`
  (from `lib/typography/scale.js`), `kit:web-type` (rem + `clamp()` from the same scales), `kit:web-space`
  (the `--sp-*` coefficients from `lib/base/base.tokens.css`, in rem), `kit:web-z` (the web z-index planes, each with the core plane it implements), `kit:web-radius` (the `--radius-*` coefficients, in rem). `kit:flags` declares the command-line flags a skill names, so the token check skips them. `tokens.css` also carries `--shadow-card`, blur 12px at opacity 0.05, inside `design/design-principles.md` §1.8's 8–16px and 0.03–0.06.
- **Bundled files:** a skill may carry a folder, `design/kit/src/<name>/`, copied verbatim beside its
  `SKILL.md` in `dist/design-kit/` and so into Laticent/skills. `review-screen` carries `scripts/`:
  `capture.mjs` and `capture.py`, one capture tool (PDF pages and web pages to PNG) in Node and Python,
  held identical by `test/unit/tools/capture-scripts.test.js` (owner's call, 2026-12-11: both
  languages). The committed `design/kit/skills/` keeps only `SKILL.md`, which is all the Studio chat reads.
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

## Measured: the skills on real models (2026-12-07)

The owner asked whether the kit was tested on a model, and on Sonnet and Haiku. It had not been: the
gates above check the files, not what a model does with them. `tools/design-kit-eval.mjs` now measures
two things through OpenRouter (HARD RULE #24: opt-in, on demand, capped; the owner approved USD 2, then about 70 cents more for a 20-run rerun):

- **Route.** The model sees the 14 descriptions and a short task in a user's words, and names the
  skills it would load, or NONE. 16 design tasks and 6 that are not design work (SQL, git, CI).
- **Apply.** Eight tasks, each run without and with its skills on the same model and seed. Only
  complete pairs are scored: a run whose partner errored or was never made is left out. Code scores
  every reply, never a model: WCAG contrast ratios, color literals, `margin`, undefined `var()`, token
  names, a 44px target, seeded defects found in an HTML page. Each task has a reply that scores 100%,
  and careless replies that between them fail every check (`test/unit/tools/design-kit-eval.test.js`).
  Temperature 0.7 reached Haiku and Sonnet's `low` run. With the default reasoning budget the call
  sends no temperature to a Claude model (`complete` in `tools/agent-pack-eval.mjs`), so Sonnet's other
  runs used the provider's default. Whether the provider honors the seed is UNVERIFIED. `design-taste`, `review-screen` and `review-learn-taste`
  have no apply task: no check in code can score them. Route covers them.

**Route, Haiku 5.5 (3 runs) and Sonnet 5.5 (1 run):**

| Measure | Haiku | Sonnet |
|---|---|---|
| Design tasks where it picked a fitting skill | 48 of 48 | 16 of 16 |
| …and nothing that does not fit | 35 of 48 | 14 of 16 |
| Other tasks where it loaded nothing | 18 of 18 | 6 of 6 |

The extra picks were neighbors, not wrong skills: `review-a11y` on copy tasks, `web-layout` on fluid type,
`review-jank` on a dashboard review. They cost context, not correctness.

**Apply: share of checks passed, without → with the skills (3 paired runs per task unless noted):**

| Task | Skills | Haiku | Sonnet |
|---|---|---|---|
| dark-mode | `web-tokens`, `design-tokens` | 17% → 89% | 50% → 100% |
| type-scale | `design-type`, `web-type` | 42% → 88% | 29% → 100% |
| jank-review | `review-jank` | 96% → 96% | 74% → 100% |
| voice-rewrite | `design-voice` | 86% → 100% | 86% → 100% |
| pricing-css | `web-layout`, `web-tokens`, `design-space` | 85% → 96% | 89% → 100%¹ |
| break-it | `review-break-it` | 81% → 94% | 92% → 100% (2 pairs²) |
| text-contrast | `design-color`, `design-tokens` | 93% → 100% | 100% → 100% |
| a11y-review | `review-a11y` | 94% → 97% | 100% → 100% |
| **All eight** | | **74% → 95%** | **77% → 100%** |

¹ At reasoning `low`. At the default 1,500-token reasoning budget two of Sonnet's three WITH runs spent
all 6,000 output tokens and returned no text; Sonnet 5.5 refuses reasoning `none` ("Reasoning is
mandatory"). The one complete pair scored 89% → 100%.
² The run's cap stopped the third WITH call.

What the numbers say:

- **The skills carry the house rules a model does not know.** Without them neither model used
  `light-dark()`, named size tokens by role, wrote fluid `clamp()` sizes, avoided `margin` or kept
  American spelling in a rewrite, and Sonnet never kept body at `1rem` (Haiku did in 2 of 3). With
  them, nearly always.
- **Where a model already knows the field, the skill adds little.** Contrast picks and the accessibility
  review were near 100% without the skill on both models. Haiku's quiet text was the exception: without
  `design-color` it failed 4.5:1 on the card surface in 2 of 3 runs, with it in none.
- **Haiku follows the skills less fully than Sonnet**, and its misses are real (each reply was read):
  it defined `--measure: 65ch` and never applied it (0 of 3), used `margin-inline: auto` once, and once
  built a second token set under `[data-theme="dark"]` instead of `light-dark()`.
- **Scorer mistakes were found by reading real replies** and fixed before the numbers above: a
  decorative accent dot owes no ink, a `:hover` rule keeps its base rule's ink, `max(var(--sp-sm), …)`
  reads the scale, "two seconds" is a number, "a fourth tag" is more items. A `checker` review then
  found loose patterns ("translated" read as "late"), a vacuous test, and a cap that four parallel
  calls of different sizes could overrun (USD 1.42 booked on a 1.40 cap with stubbed calls; no real run
  crossed its cap). Each call now reserves its ceiling before it starts, and a test fails the old
  check. `--rescore <run dir>` scores saved replies again, so a scorer fix needs no paid rerun.

**Round two: tightening the skills for Haiku (2026-12-08).** The owner asked to close Haiku's gaps and
re-measure. Old and new skill text ran side by side on Haiku, 5 runs per task:

| Task | Old text | Rules added | Exact snippets |
|---|---|---|---|
| type-scale | 88% | 88% | 95% |
| pricing-css | 93% | 93% | 98% |
| dark-mode | 93% | 93% | — |
| break-it | 97% | 93% | — |

Rules phrased as prose moved nothing on Haiku: "apply the measure", "center with the layout, not
margin", "the toggle declares nothing else", "test past the stated limit". Exact code did. Haiku applied
the measure in 3 of 5 runs, up from 0, once `web-type`'s example read `p, li, .prose { max-inline-size:
var(--measure); }`. It used `margin` in 1 of 5, down from 3, once `web-layout` gave the padding that
centers a section: `padding-inline: max(var(--sp-md), (100% - 72rem) / 2)`. Both misses also come from
the task: its prompt names only `body` and headings, and centering with `margin-inline: auto` is the
web's default habit. The prose rules stay because they are true and short; five runs cannot show a
small effect either way. Sonnet scored 100% with the new text on both tasks (one pair each, where the
cap's worst-case reservation stopped it). Round two cost USD 0.17.

**Round two at 20 runs (2026-12-08).** Five runs could not tell the snippets from noise, so the owner
approved a rerun: old and new text on Haiku, 20 runs per task, both arms. With the skills loaded,
type-scale went from 88% to 93% and pricing-css from 92% to 96%. The two checks the snippets target
moved clearly. Reading lines were capped in 1 of 20 runs with the old text and 10 of 20 with the new
(Fisher's exact test, p = 0.003). Pricing CSS used no `margin` in 6 of 20 old runs and 14 of 20 new
(p = 0.03). The without-skills arm, which the edit cannot reach, read 37% and 43% on type-scale: that
gap is the noise floor. The measure still misses in half the runs, because the task names only `body`
and headings. The rerun cost USD 0.13 (`--arm apply --model haiku --repeat 20 --only type-scale,pricing-css`, the old text from a `main` worktree).

Spend: USD 1.31 at OpenRouter's figures (Haiku 0.03, Sonnet 1.28), plus 0.17 for round two and 0.13 for its 20-run rerun: USD 1.61 in all. The tool also booked USD 0.34 for five
calls OpenRouter rejected before running them (the `none` attempt), at their worst case, so its cap held.
Limits: three runs per cell tell a 70-point lift from noise, not a 5-point one; route measures the
descriptions in a plain list, not Claude Code's own skill loader.

## How the Studio chat reads it

The chat's `read_guide` serves `design/kit/skills/*/SKILL.md`, the files the kit ships. It offers the
core and review skills (`studio: true` in the index); the web adapter is not a deck topic. Listing the 11
topics adds about 400 tokens to each cloud-tier prompt; a body loads only when asked for. Tests fail if
a kit skill is missing from the chat's topics or shelf, or if the chat serves text that differs from the
kit's. The Architect's name stays (#3776 renames it).

## License

Apache-2.0 for the whole kit, as the owner decided (2026-12-02, "Apache for the kit"), with the `LICENSE`
text and `NOTICE` lines the `@laticent` libraries use.

## Where it publishes: Laticent/skills and Laticent/kits

The owner created two public repositories (2026-12-03) and chose, 2026-12-05 in the design-kit session:
publish them from CI after #3779 merged, not by hand, and push with an org-owned GitHub App.

- **Laticent/skills** is a Claude Code plugin marketplace named `laticent`. `plugins/design` is this kit
  (Apache-2.0). `plugins/lattice` is held back (owner, 2026-12-05): the deck skills cite `npm run`
  scripts and `lib/layouts/`, and lattice-decks points at files the plugin lacks, so they work only
  inside this repository. The portable-skills plan on #3832 makes them work with the npm CLI, then
  turns `LATTICE_PUBLISHED` on in `tools/build-kit-repos.mjs`. When it ships, `plugins/lattice` is
  `lattice-decks` plus every deck skill in `dist/agent-kit/skills/`,
  renamed `lattice-<name>` as `.claude/skills/` already names them (AGPL-3.0 with the output exception).
  Install: `/plugin marketplace add Laticent/skills`, then `/plugin install design@laticent`.
- **Laticent/kits** is `ai/` (the agent kit; the owner's word is "ai", not "agent") and `marp/`, each
  file for file what `dist-kits` carries under `agent/` and `marp/`. Since the ui-kit plan's slice 4 (#4421)
  it also holds `ui/`, the React ui kit from `dist/ui-kit/ui/`, and `docs/`, its GitHub Pages site from
  `dist/ui-kit/site/` (owner, 2026-12-19: the kits repo gets its own Pages site, which the owner turns on).
  Each UI component page runs that UI component live, with its code beside it (owner, 2026-12-23: "Live demos
  on each page"), so the build needs the docs site's packages: the publish runs `npm ci --prefix docs`.
  Every page carries one grouped list of the parts (`GROUPS` in the builder, which refuses an unlisted
  UI component) and previous and next links, and each UI component page shows its kinds, sizes and states
  (owner, 2026-12-23, on #4504's follow-up). An example is one `<name>.<id>.demo.tsx` file plus its
  line in `examples.json`; `test/unit/ui-kit/demos.test.js` fails when a kind, size, side or disabled,
  invalid, mixed or loading state a manifest lists has none.
- **Assembled by** `tools/build-kit-repos.mjs` from `dist/` after `npm run build`: it copies, renames
  folders and writes manifests and READMEs, and never edits a kit file. Plugin descriptions never say
  they are generated (owner, 2026-12-03).
- **Pushed by** `.github/workflows/publish-kits.yml`, after the `dist-kits` publish. `GITHUB_TOKEN`
  cannot push outside this repository, so a step gets a one-hour token from the org's GitHub App
  (`vars.KIT_REPOS_APP_ID`, `secrets.KIT_REPOS_APP_PRIVATE_KEY`), installed on those two repositories
  only with Contents: read and write. Best practice over a personal token (expires, tied to a person,
  broader) or deploy keys (long-lived). Until both are set the steps skip with a notice.
- **One commit per publish, never a force-push.** `dist-kits` re-orphans every run because nobody
  builds on it; these two are cloned and forked, so history only grows, and an unchanged tree makes no
  commit.
- **`dist-kits` keeps publishing** `agent/`, `marp/` and `design/`, so every existing link still works.
- **Only `main` publishes there.** The App step runs only on `refs/heads/main`: a dispatch from a branch
  would leave that branch's kits in their history for good, where `dist-kits` heals on its next run.
- **No `version` in either plugin.json.** Claude Code keys its plugin cache on it; with `1.0.0` fixed,
  `/plugin update` answered "already at the latest version" after a new publish and kept the old files
  (checker, 2026-12-05, claude 2.1.337). Without it each publish commit is a version, and the update
  landed (`f24ed7aa8d81` to `f88a3f59d65e`). `claude plugin validate` warns that no version is set.
- **The tree is generated, root and all.** A publish replaces it, so a file added in either repository
  by hand is removed. Neither has a root LICENSE: each folder carries its own (Apache-2.0 for `design`,
  AGPL-3.0 with the output exception for `lattice`, `ai/` and `marp/`), so GitHub shows no license.
