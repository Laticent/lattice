# Palette token names for 1.0 — T1 draft

**Status:** DRAFT, for the owner and the PR's adversarial review. **T6 (2026-12-04) applied the category rows, the
`--on-mark` split and the AUDIT rows below; each row it settled says "done T6".** Nothing else is renamed here. This is T1 of the token
plan (`engineering/decisions/2026-11-27-token-system-1-0.md` §9, on #3554): every token a palette declares today, its
job, where it goes, and its proposed 1.0 name. The rename itself is T6.

**Measured on `main` at `90a387d4`:** 198 names declared by at least one palette. "Readers" is the number of files in
`lib/`, `docs/src/` and `tools/` that mention the name; "themes" is how many palette files declare it.

**Rules applied** (token note §3, §8): role, never look; one word per job; `--{family}-{role}[-{variant}]`; numbers
`-N` from 1; ink on a surface is `--on-{surface}`; no color mode in a name; the palette owns the core, a plugin owns its
own colors (§8.3); no computed color except a see-through wash. Where the owner already chose a name, it stays: `--bg`.

**Where each name goes:** CORE (the palette file, frozen by THEME 1.0) · MERMAID or CODE (that plugin's per-palette file) ·
FOLD (the dark value moves into its light name's pair, so the name goes) · AUDIT (not enough evidence yet that it is
load-bearing; the review decides keep or drop).

## Surfaces and text

| Today | 1.0 | Goes to | Why |
|---|---|---|---|
| `--bg` | `--bg` | CORE | the owner kept it |
| `--bg-alt` | `--bg-alt` | CORE | pairs with `--bg` |
| `--surface-inverse` | `--bg-inverse` | CORE, done T6 | one word for one job: the inverse page is a background |
| `--border` | `--border` | CORE | |
| `--text-display` `--text-heading` `--text-body` `--text-secondary` `--text-label` `--text-muted` | unchanged | CORE | already role names |
| `--on-inverse-muted` | `--on-bg-inverse-muted` | CORE, optional | done T6: the core keeps it (owner); one palette declares it, the chrome falls back to `--text-muted` |
| `--on-dark-primary` `--on-dark-secondary` `--on-dark-ghost` `--on-dark-watermark` | `--on-bg-inverse`, `--on-bg-inverse-secondary`, `-ghost`, `-watermark` | CORE, optional (`--on-bg-inverse`); helpers (the other three) | done T6: the core keeps `--on-bg-inverse` (owner); the engine defaults all four, and the three rungs are renamed with it so the family keeps one spelling, outside the spec |
| `--scheme-dark-*` (10) | the dark half of their light names | FOLD, done (token note §9.12, ramps): each palette writes the value inside its `light-dark()` pair; dropped from the spec and `REQUIRED_TOKENS`, `dropped-token` names it | color mode is not a name (§3 rule 4); the values agree (0 of 180 differ) |
| `--bg-warm-mid` | — | dropped | done T6: no engine file read it; its one reader was each declaring palette's own `--accent-soft` dark arm (9 of 14), which now holds the value, so no pixel moves |

## Accent and brand

| Today | 1.0 | Goes to | Why |
|---|---|---|---|
| `--accent` `--accent-soft` | unchanged | CORE | |
| `--on-accent` | unchanged | CORE | |
| `--brand-accent` `--brand-alt` `--brand-bright` `--brand-canvas` | unchanged | theme-private | done T6: helpers, out of the spec (owner); THEME 1.0 §4.1 lets a palette declare its own tokens |

## Status

Five statuses: `pass` `warn` `fail` `info` `muted` (`mute` today; one word for de-emphasis, §2.1).

| Today (per status) | 1.0 (per status) | Goes to | Why |
|---|---|---|---|
| `--pass` | `--pass` | CORE | the strong color |
| `--pass-bg` | `--pass-bg` | CORE | pale background behind text |
| `--pass-mark` | `--pass-mark` | CORE | the color of a graphic mark |
| `--pass-on-mark` … `--mute-on-mark` | `--on-pass-mark` … `--on-mute-mark` | CORE, done (token note §9.12, ramps; mute renamed in place, its row still held) | ink on a surface is `--on-{surface}` |
| `--pass-vivid-mark` | `--pass-mark-vivid` | CORE, done T6 | variant after the role |
| `--pass-edge-mark` `--pass-vivid-edge-mark` (pass … info; mute has no vivid) | `--pass-edge`, `--pass-vivid-edge` | CORE, done (token note §9.12, ramps; the owner's brief named `--X-vivid-edge`) | an edge needs no `-mark` |
| `--warn-signal-mark` `--fail-signal-mark` | `--warn-signal`, `--fail-signal` | CORE, done T6 | only the two exceptions carry a signal ring |
| `--mute` `--mute-mark` `--on-mute-mark` `--mute-edge` | `--muted`, `--muted-mark`, `--on-muted-mark`, `--muted-edge` | CORE, **held for the owner** (T6: `--mute-mark` would fold into the existing `--muted-mark`, a different color in 36 of 36 readings; §9.12) | one word: `muted` |
| `--muted-mark` (the de-emphasis tier, 52 readers) | `--muted-mark` | CORE | already the target spelling |
| `--on-mark-shade` `--status-shade-mark` | unchanged | helpers | done T6: helpers, out of the spec (owner); `--on-mark` itself split, § Categories |

## Categories (12, each light and dark)

Corrected 2026-12-04 (T7 review): this table had the jobs of `--cat-N-mark` and `--cat-N-ink` swapped against the code,
and its 1.0 names were a draft. The jobs below are the code's; the 1.0 names are the owner's pick, relayed by the
command center.

| Today | 1.0 | Goes to | Why |
|---|---|---|---|
| `--chart-catN` (12; slots 9–12 added in T4) | `--cat-N` | CORE, done T6 | the STRONG color, for marks, bars and boxes (THEME 1.0 §4.3, Rule 1) |
| `--cat-N-fill` (12) | `--cat-N-pale` | CORE, done T6 | the PALE color, behind text only (§8.2, THEME 1.0 §4.3, Rule 2); "fill" says how it is used, not what it is |
| `--cat-N-mark` (12) | `--cat-N-edge` | CORE, done T6 | a mark that stands 3:1 off the page under `--cat-on-mark` (`FAMILIES` in `lib/palette/contract.js`): deep under a light ink on the light face, light under a dark ink on the dark face |
| `--cat-N-ink` (12), `--chart-catN-ink` (8) | `--cat-N-text` | CORE; `--cat-N-ink` done T6, `--chart-catN-ink` **held** (token note §9.12: it does not hold the values `--cat-N-ink` holds, so folding it moves the chart labels; the owner decides) | the category's hue as text on the page, 4.5:1 on `--bg` and `--bg-alt` (`FAMILIES`; `lib/palette/cat-ink.js`). Since T4 the two hold near-equal values, so they fold into one (§9.9) |
| `--on-mark` | `--on-cat` (new), `--on-mark` (kept) | CORE | done T6, a SPLIT (owner, 2026-12-04): `--on-cat` is the ink on the category solids and the neutral, required, Rule 1's ink; `--on-mark` stays the ink on the status solids. Every palette declares `--on-cat` at its `--on-mark` value |
| `--cat-on-fill` | `--on-cat-pale` | CORE, done T6 | the ink on every pale color |
| `--cat-on-mark` | `--on-cat-edge` | CORE, done T6 | the ink on every edge mark |
| `--chart-neutral-mark` | `--cat-neutral` | CORE, done T6 | the "no category" color |

## Ramps (new in T4)

| Today | 1.0 | Goes to | Why |
|---|---|---|---|
| `--heatmap-stepN` (percentages), `--heatmap-stepN-ink` | `--seq-N`, `--on-seq-N` (N 1–9) | CORE, done (token note §9.12, ramps): dropped; the heatmap paints `--seq-1`, `-3`, `-5`, `-7`, `-9`, and the finishes map a step to a step | real colors, built by one algorithm (lib/palette/ramps.js) |
| `--seq-500` | `--seq-text-1` | CORE, done (token note §9.12, ramps): the word cloud's text tiers are `--seq-text-1..4`, built with the ramp | text on the page is its own job |
| `--seq-50` … `--seq-900` (base-derived), `--seq-pole-low` `--seq-pole-high` | — | dropped (token note §9.12, ramps) | no layout computes a ramp color |
| `--ramp-hue` `--ramp-ink` | unchanged | helpers: the algorithm's input hue (`--ramp-hue`) and etch's ramp edge (`--ramp-ink`) | |
| — | `--div-N`, `--on-div-N` (N 1–9, 5 the middle) | CORE | the diverging scale, new |
| `--div-5` as the empty cell | `--seq-empty`, `--div-empty` | CORE (token note §9.12, the "no data" ruling): one "no data" fill per ramp; `--seq-empty` keeps the old `--div-5` value exactly, `--div-empty` is lifted 1.15:1 off the page; `--div-5` is now only the diverging middle | a value at the center and a region nobody measured are two jobs |
| `--risk-critical-keep` `--risk-critical-shade-keep` `--risk-critical-step-ink` | unchanged | helpers | done T6: helpers, out of the spec (owner); the chart family's file is still their natural home |

## Spectrum, code, plugins

| Today | 1.0 | Goes to | Why |
|---|---|---|---|
| `--spectrum` `--spectrum-vertical` `--spectrum-end` `--spectrum-solid` | unchanged | CORE | the slide-edge stripe is a core surface |
| `--code-inline-fg` `--code-text` | `--code-inline`, `--code-text` | CORE, done T6 | a code block is a core surface; drop the `-fg` suffix (no other token has one) |
| `--syntax-*` (14) | `--code-<role>` in the code plugin's file | CODE | highlighting is the code plugin's (owner, §8.3) |
| `--diagram-*` (11) `--c-*` (6) | `--mermaid-<role>` in Mermaid's file | MERMAID | the plugin owns them; the flowchart's two reads move to core (T5) |
| `--marp-slide-*` (4) | unchanged | helpers | done T6: helpers, out of the spec (owner); the engine's bookend rule sets them |
| `--panel-edge-mark` | unchanged | helpers | done T6: a helper, out of the spec (owner) |
| `--tag-bg` | unchanged | helpers | done T6: a helper, out of the spec (owner) |

## Counts

| | Today | Draft 1.0 |
|---|---|---|
| Names any palette declares | 198 | about 150 in the core, before the AUDIT rows are settled |
| Moved to plugins | 0 | 31 (14 code, 17 Mermaid) |
| Folded (dark copies, duplicate inks, four ramp spellings) | — | about 20 |
| AUDIT rows to settle | — | 22 names in 9 rows; settled in T6: 2 kept in the core (optional), 1 dropped, the rest helpers out of the spec |

The AUDIT rows are the review's first job: each one is either a job the core needs (then it gets a job name) or a
helper one palette uses (then it is that palette's, out of the spec).
