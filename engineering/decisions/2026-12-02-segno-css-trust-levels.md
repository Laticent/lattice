---
status: shipped
summary: Segno's CSS checks become one `trust` option, 'untrusted' by default; Lattice's gates become callers
---

# Segno CSS trust levels: safe by default, one option to choose

**The decision (owner, 2026-12-02, command center events `11e259bc-69cb-4eeb-ae58-4712ba260d43` and
`d68bfd38-0379-45ca-b9dd-2728f466bddf`, "option B").** Segno's CSS reader gets one option, `trust`,
with two levels today: `'untrusted'` (the default) and `'trusted'`. Each level is a named set of
checks. A caller can still switch one check on or off, but the level is the normal choice. This
follows cmark, which is safe unless a caller asks for unsafe output. The owner's words: "a safe
parser is a thing right? we want safety built in. if segno is to be a general purpose then it needs
to have features like this that can be enabled based on use case."

**Why now.** The P5c reader sweep (#3729, #3746) left two questions that were really one: should
the gates add a fail-safe `url(` count check, and should a Studio draft be allowed `@property`?
Each makes the gates stricter for hostile CSS and costs something for trusted CSS. As written in
#3746 the count check refused 16 of 149 shipped sheets, whose comments mention `url(` (a figure
from #3746's working notes, its script not kept: UNVERIFIED until the build PR measures it again).
A level answers both: the strict check runs where the input is hostile, and never where it is ours.

This note is the design; § Built records the build (#3746 merged first, so every row below exists on `main`).

## The levels

Rows marked **(#3746)** exist only once #3746 merges; on `main` today the component gate skips
any at-rule other than `@media` and `@supports` without a finding, and stops descending past 32
levels instead of refusing.

| Check | `untrusted` (default) | `trusted` |
|---|---|---|
| Sink guard: `</style` neutralized (`sanitizeStyleText`) | always | always |
| Fetch: every `url()`, `image-set()`, `image()`, `src()` and address string reads as on-device (`#…`, `data:`) | refuse | off |
| Script: `expression()`, `-moz-binding`, `javascript:` / `vbscript:` | refuse | off |
| Bad url: a malformed `url(` that hides the next one | refuse | off |
| `@import`: only to a name the caller allows (no allowlist: refuse every import) | refuse others | off |
| Count backstop (new): the raw `url(` / `@import` / `image-set(` count, escapes decoded and comments included, must equal what the tokenizer reads | refuse on mismatch | off |
| Scope: every rule stays inside `section.<name>` | refuse | off |
| Shared names **(#3746)**: `@keyframes`, `@counter-style`, `@font-face` carry the `<name>-` prefix, outside the house namespaces | refuse | off |
| `@property`, `@font-palette-values`, `@position-try` **(#3746)** | refuse | allow |
| `@page`, `@view-transition`, unknown block at-rules **(#3746)** | refuse | allow |
| Work caps **(#3746)**: 32 levels of `(`, the per-sheet work budget, the nesting cap | refuse past cap | refuse past cap |

Two rows hold at every level, on purpose:

- **The sink guard is not a check on the CSS; it guards the `<style>` element.** HARD RULE #22 puts
  every `<style>` write through `sanitizeStyleText`, whoever wrote the CSS. It stays a separate call at
  the sink, not an option of the reader, so no `trust` value can turn it off.
- **The work caps bound the reader itself.** A trusted sheet can still be large or deep by mistake,
  and a cap that fails closed costs nothing on real CSS: on #3746, none of the 99 shipped component
  and plugin sheets reaches the budget, and the largest, chart-family.styles.css, is about 167 KB.

**Room for a middle level.** `'author'` (a deck's own author, writing in the Studio for their own
decks) can come later without changing the API: it would keep the fetch and script checks and drop
scope and shared names. Nothing needs it today.

## The API, for a general-purpose caller

```js
const { checkCss } = require('<segno css entry>');

checkCss(css, {
  trust: 'untrusted',          // 'untrusted' (default) | 'trusted'
  component: 'kpi-strip',      // the component the sheet styles, or null for an unscoped sheet
  allowImports: (imp) => …,    // the @import allowlist (themes): true allows; a string refuses with that message; absent: every import refused
  checks: { countBackstop: false }, // switch one check off, or on
});
// → { ok, findings: [{ check, rule, level, line, message }], relaxed: [], scope: 'on' | 'off' }
```

- **One entry, one result shape.** Each finding names its `check` (the row above), so a caller can
  filter or explain without knowing the rule ids.
- **`component` is required at `'untrusted'`.** A caller passes the component's name, or `null` for
  a sheet that is unscoped by design (a theme). Leaving it out is an error, so a component caller that
  forgets it cannot silently drop scope and shared names; `scope` in the result says which ran.
- **`checks` overrides one row, never the sink guard or the work caps.** Turning a refusing check off
  at `'untrusted'` puts it in `relaxed`, so a reviewer sees it.
- **No option means safe.** A caller that passes nothing gets `'untrusted'`.

## How Lattice's gates map onto it

| Today | Input | Becomes |
|---|---|---|
| `gateCss` (lib/layout/gate.js): Studio drafts (Fabricate), imported components and plugin styles (`import-gate.ts`), `lattice packages add`, and each installed component again at every CLI render (`lattice.js`, `withInstalledComponents`) | hostile | `checkCss(css, { trust: 'untrusted', component })`, then Lattice's house rules on top (no hex, no margin, `--fs-*` sizes). Those are style rules, not trust checks, so they stay in `gateCss`. |
| `gateThemeCss` (lib/palette/gate.js): author themes and hand-edited themes (Fabricate), theme imports, themes received in a live session, `lattice packages add`, the installed theme at every CLI render, and `tools/palette-conformance.js` | hostile | `checkCss(css, { trust: 'untrusted', component: null, allowImports })`. The token contract and the non-root-rule advisory stay in the theme gate. |
| `lib/packages/import-gate.js` (`REFUSING_RULES`): not a reader; it decides which gate findings refuse an import: off-device and script findings, `theme-import` and `skeleton-remote` | hostile | **Unchanged by default.** Today a scope finding makes an imported sheet "worse but not dangerous" and does not refuse it. If imports ran the full `'untrusted'` set they would also refuse scope, shared names, `@page` and `@property`, so components that import cleanly today would be refused in the Studio, in `lattice packages add` and at render. Keeping today's behavior means filtering findings by `check` as it filters by rule now. Decided: unchanged (§ Decided with the owner, 4). |
| Plugin CSS (`lattice.js`, `lib/cli/lint-deck.js`: `findCssExfil`, `pluginCssRefusal`) | hostile | the fetch and script rows of `'untrusted'`, as today. |
| Shipped themes and components (`palettes/`, `lib/components/`, `lib/plugins/`) | ours | `'trusted'`. No gate runs on them today; this names what they would pass if one did. |
| `sanitizeStyleText` | any | unchanged: the sink guard, called at every `<style>` write. |

## When the checks run, and what they cost

The owner asked whether this costs speed.

**When.** The checks run when CSS comes in, and in two places more often than that:

- an import (the Studio's import gate, `lattice packages add`), a theme save, a live session's theme;
- **every CLI render**, once per installed package: the package store is a plain folder, so the CLI
  re-gates each installed component, theme and plugin before it renders;
- the Studio's editor (Fabricate), which re-runs `gateCss` on every change to a draft's CSS and
  `gateThemeCss` on every change to a hand-edited theme, with no debounce. It already does today.

The engine's own compose never runs them: shipped and already-accepted CSS goes straight in. The
sink guard runs per `<style>` write, as it does now, at about 0.25 ms on the 3.2 MB base sheet.

**Cost, measured today.** `gateCss` on the largest shipped component sheet (chart-family, warm,
10 runs) takes 92 ms on `main` and 28.5 ms on #3746, whose linear line lookup removed most of it.
So Fabricate's per-change gate on a sheet that size is already above one frame (16 ms) today.

**Cost, expected.** The count backstop is one linear pass. The other `'untrusted'` checks already
run once #3746 merges, so the level adds that pass and nothing else. `'trusted'` runs almost nothing.
This is expected, not measured, so the build PR measures it (HARD RULE #19's method, applied to a
change that may slow things down):

- **What:** time per sheet for today's gates and for `checkCss` at each level, before and after;
  and a CLI render of one deck with 0, 5 and 20 installed packages.
- **On:** the 168 tracked sheets under `palettes/` and `lib/` (vendored sheets included), and a hostile set: the P5c scope oracle seeds,
  the budget sheets from #3746, `:is(` × 20,000, and a 1 MB filler sheet.
- **Where:** `test/benchmark/css-readers-bench.mjs`, which already times Segno's CSS readers (#15),
  with its baseline blessed in the build PR.
- **The bar:** no sheet slower than #3746's numbers by more than the bench's variance band. The
  Fabricate path on chart-family stays at or under its #3746 time (28.5 ms); getting it under one
  frame would need a debounce or a worker, which is a separate change.

## Decided with the owner

The owner answered all four in session `session_01DPMMjJEftCZaENkPdWms2n` on 2026-12-02 ("1. yes
2. yes 3. yes 4. yes"):

1. **`@property` is allowed at `'trusted'`**, and refused at `'untrusted'`. Shipped sheets use it.
2. **Two levels, `untrusted` and `trusted`.** The name `author` stays free for a later middle level.
3. **The count backstop counts `url(`, `@import` and `image-set(` only.** The other fetching
   functions are already refused by name, so counting them would only add false refusals.
4. **Imports keep today's behavior.** An imported package is refused only for off-device and script
   findings (and `theme-import`, `skeleton-remote`); scope and shared-name findings warn. The import
   gate filters `checkCss` findings by `check`, as it filters by rule now.

## Built

**Where.** `checkCss` is `lib/core/css-check.js`, pure and `fs`-free, so both browser cores hold it. The scope walk moved
verbatim from `lib/layout/gate.js` to `lib/core/css-scope.js` (plus a parameter for tokens the caller already made), so
the theme gate can call `checkCss` without the component manifest schema. `gateCss` and `gateThemeCss` call it;
`lib/packages/import-gate.js` is unchanged.

**How the build reads four points the design left open.**

- **The import gate filters by rule, as before.** Every rule it refuses belongs to the `fetch`, `script`, `badUrl` or
  `import` check, and no rule of `countBackstop`, `caps` or the reach checks is on its list, so filtering by rule is the
  owner's answer 4 exactly. Each finding now carries `check` beside `rule` for a later caller.
- **The four reach checks need a component.** `scope`, `sharedNames`, `dashedAtRules` and `otherAtRules` ask whether a
  sheet leaves `section.<component>`; with `component: null` (a theme) none of them runs and `scope` is `'off'`. `scope`
  says whether the `scope` check itself ran.
- **The work caps.** Two token caps hold at every level: 32 levels of `(`, `[` or a function, and 32 levels of `{`
  (rule `css-depth`). The scope walk's per-sheet budget and its nesting cap hold wherever the walk runs; at `'trusted'`
  it does not run, so there is no walk to bound.
- **The count check compares positions, not totals, and points at a line**: the first `url(`, `@import` or
  `image-set(` that the text spells and CSS does not read, or that CSS reads and the text does not spell (`<!--url(`).
  A compare of totals let one of each cancel out (the #3769 red team).
- **The bench** is a tier of `test/benchmark/engine-bench.mjs` (`cssCheckDatasets` in `test/benchmark/baseline.json`,
  gated on findings), not `css-readers-bench.mjs`, which compares frozen readers and keeps no baseline.

**Measured** on the build machine (Node 22, 4 cores), `main` and this build interleaved round by round, because one
arm run after the other read 3 to 15% apart on identical work:

| | `main` | this build |
|---|---|---|
| `gateCss` on chart-family.styles.css, the Fabricate path (bar: 28.5 ms); median of 6 rounds of 31 calls | 31 ms (26 to 34) | 25 ms (23 to 32) |
| `checkCss` `'trusted'` on the same sheet (bench median) | none | 6.9 ms |
| CLI render to `.html`, 0 / 5 / 20 installed packages (median of 7, `cli-packages-bench.mjs`) | 1885 / 2481 / 2509 ms | 2004 / 2312 / 2456 ms |

The 0-package arm runs no gate; loading the package gate differs by 0 to 4 ms between the trees, so its gap is the
machine. The build is faster because the comment mask and the escape decode, which each scanner made for itself, are
made once per sheet and shared: `gateCss` makes one `prepareCss` reading and hands it to `checkCss` and its three house
rules.

**Behavior** (`gate-differential.mjs` in this folder): over the 168 tracked sheets and 3,000 seeded hostile mutations,
`gateCss` and `gateThemeCss` return the same findings as `main`, in the same order and line for line, apart from the two new rules. At
`'trusted'` none of the 168 sheets is refused. At `'untrusted'` the count check refuses 17 of them, every one for a
comment or string that spells `url(` or `@import` (the "16 of 149" above, measured again); 8 are shipped themes, pinned
by name in test/unit/palette/theme-gate.test.js.
