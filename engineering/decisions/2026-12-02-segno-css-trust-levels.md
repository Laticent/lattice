---
status: proposed
summary: Segno's CSS checks become one `trust` option, 'untrusted' by default; Lattice's gates become callers
---

# Segno CSS trust levels: safe by default, one option to choose

**The decision (owner, 2026-12-02, command center events `11e259bc-69cb-4eeb-ae58-4712ba260d43` and
`d68bfd38-0379-45ca-b9dd-2728f466bddf`, "option B").** Segno's CSS reader gets one option, `trust`,
with two levels today: `'untrusted'` (the default) and `'trusted'`. Each level is a named set of
checks. A caller can still switch one check on or off, but the level is the normal choice. This
follows cmark, which is safe unless a caller passes `--unsafe`. The owner's words: "a safe parser is
a thing right? we want safety built in. if segno is to be a general purpose then it needs to have
features like this that can be enabled based on use case."

**Why now.** The P5c reader sweep (#3729, #3746) left two questions that were really one: should
the gates add a fail-safe `url(` count check, and should a Studio draft be allowed `@property`?
Each makes the gates stricter for hostile CSS and costs something for trusted CSS (the count check
refuses 16 of 149 shipped sheets, whose comments mention `url(`). A level answers both: the strict
check runs where the input is hostile, and never where it is ours.

This note is the design. The build is its own PR, after #3746 merges.

## The levels

| Check | `untrusted` (default) | `trusted` |
|---|---|---|
| Sink guard: `</style` neutralized (`sanitizeStyleText`) | always | always |
| Fetch: every `url()`, `image-set()`, `image()`, `src()` and address string reads as on-device (`#…`, `data:`) | refuse | off |
| Script: `expression()`, `-moz-binding`, `javascript:` / `vbscript:` | refuse | off |
| Bad url: a malformed `url(` that hides the next one | refuse | off |
| `@import`: only to a name the caller allows | refuse others | off |
| Count backstop: raw `url(` / `@import` / `image-set(` count (escapes decoded, comments included) must equal what the tokenizer reads | refuse on mismatch | off |
| Scope: every rule stays inside `section.<name>` (when the caller names a component) | refuse | off |
| Shared names: `@keyframes`, `@counter-style`, `@font-face` carry the `<name>-` prefix, outside the house namespaces | refuse | off |
| `@property`, `@font-palette-values`, `@position-try` | refuse | allow |
| `@page`, `@view-transition`, unknown block at-rules | refuse | allow |
| Work caps: 32 levels of `(`, the per-sheet work budget, the nesting cap | refuse past cap | refuse past cap |

Two rows hold at every level, on purpose:

- **The sink guard is not a check on the CSS; it guards the `<style>` element.** HARD RULE #22 puts
  every `<style>` write through `sanitizeStyleText`, whoever wrote the CSS. It stays a separate call at
  the sink, not an option of the reader, so no `trust` value can turn it off.
- **The work caps bound the reader itself.** A trusted sheet can still be large or deep by mistake,
  and a cap that fails closed costs nothing on real CSS (no shipped component sheet reaches the
  budget; the largest, chart-family.styles.css, is 168 KB).

**Room for a middle level.** `'author'` (a deck's own author, writing in the Studio for their own
decks) can come later without changing the API: it would keep the fetch and script checks and drop
scope and shared names. Nothing needs it today.

## The API, for a general-purpose caller

```js
const { checkCss } = require('<segno css entry>');

checkCss(css, {
  trust: 'untrusted',          // 'untrusted' (default) | 'trusted'
  component: 'kpi-strip',      // optional: turns on scope and shared names
  allowImports: (target) => …, // optional: the @import allowlist (themes)
  checks: { countBackstop: false }, // optional: switch one check off, or on
});
// → { ok: boolean, findings: [{ check, rule, level, line, message }] }
```

- **One entry, one result shape.** Each finding names its `check` (the row above), so a caller can
  filter or explain without knowing the rule ids.
- **`checks` overrides one row.** Turning a refusing check off at `'untrusted'` is allowed but loud:
  the result carries `relaxed: ['countBackstop']`, so a reviewer sees it.
- **No option means safe.** A caller that passes nothing gets `'untrusted'`.

## How Lattice's gates map onto it

| Today | Input | Becomes |
|---|---|---|
| `gateCss` (lib/layout/gate.js): Studio drafts, imported components, `lattice packages add` | hostile | `checkCss(css, { trust: 'untrusted', component })`, then Lattice's house rules on top (no hex, no margin, `--fs-*` sizes). Those are style rules, not trust checks, so they stay in `gateCss`. |
| `gateThemeCss` (lib/theme/gate.js): author themes, theme imports | hostile | `checkCss(css, { trust: 'untrusted', allowImports })`, no `component` (a theme is unscoped by design). The token contract and the non-root-rule advisory stay in the theme gate. |
| `lib/packages/import-gate.js` | hostile | the same `'untrusted'` call; it already refuses only css-scan's rule ids. |
| Shipped themes and components (`themes/`, `lib/components/`, `lib/plugins/`) | ours | `'trusted'`. No gate runs on them today; this names what they would pass if one did. |
| `sanitizeStyleText` | any | unchanged: the sink guard, called at every `<style>` write. |

## When the checks run, and what they cost

The owner asked whether this costs speed.

**When.** The checks run when CSS comes in, not on render:

- an import (the Studio's import gate, `lattice packages add`);
- a theme save;
- the Studio's component editor (Fabricate), which re-runs `gateCss` on every change to the draft's
  CSS. That is the one place that runs per keystroke, and it already does today.

Rendering never runs them: the engine composes shipped and already-accepted CSS. The sink guard runs
per `<style>` write, as it does now, at about 0.002 ms on the base sheet.

**Cost, expected.** The count backstop is one linear pass. Every other `'untrusted'` check already
runs today, so the level adds that pass and nothing else. `'trusted'` runs almost nothing. This is
expected, not measured, so the build PR measures it (HARD RULE #19):

- **What:** time per sheet for today's gates and for `checkCss` at each level, before and after.
- **On:** the 201 tracked sheets, plus a hostile set: the P5c scope oracle seeds, the budget sheets
  from #3746, `:is(` × 20,000, and a 1 MB filler sheet.
- **Where:** a scenario in `test/benchmark/engine-bench.mjs`, with its baseline blessed in the build
  PR. The bar: no shipped sheet slower than today by more than the bench's variance band, and the
  Fabricate path under one frame (16 ms) on the largest shipped component sheet.

## Open, for the owner

These are listed with a recommendation in the command center message that carries this note:

1. Is `@property` allowed at `'trusted'`? (Recommended: yes. Shipped components use it.)
2. Do the level names stay `untrusted` / `trusted`, with `author` reserved for later?
3. Does the count backstop count `url(`, `@import` and `image-set(` only, or every fetching function
   (`image(`, `src(`, `cross-fade(`)?
