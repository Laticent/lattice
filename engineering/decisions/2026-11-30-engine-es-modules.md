---
status: proposed
summary: How to convert the engine (lib/) from CommonJS to ES modules after 1.0. Measured on main ba0f525d — 657 .js files, 2,173 require() calls, 204 of them inside functions. Recommends two prep PRs, a codemod that flips all of lib/ in one PR, then the package contract, tools and tests. Names each hard case (shipped toString() functions, lazy requires, the Node 24 require(esm) race, "type": "module" vs the CJS bundles) and its fix. Builds nothing.
---

# Converting the engine to ES modules (2026-11-30)

**Asked.** `followups.d/3500-p1-engine-es-modules.md` (P1) asks for a design note before the engine leaves
CommonJS. The owner chose on 2026-11-23 to do the conversion **after the 1.0 release**, and asked for this
note on 2026-11-30 (command center event a893b134). The note changes no code: the Rename, Spec and Segno
desks are editing `lib/` before the freeze.

**Decided since (owner, 2026-11-30, option C "ES entry before 1.0").** Only the entry point becomes an ES
module before 1.0: `lib/engine/index.mjs` imports the CommonJS engine and re-exports it, and the package's
`"."` and `"./engine"` point at it. So most of §4's contract ships at 1.0, ahead of this line: the
`'module.exports'` export, the named imports, and the installed-package arms. Slice 5 shrinks to
`"type": "module"` and the `.cjs` CLI bundle. The Node 24 race at the package root (§2.6, §4) ships at 1.0
too, documented in `release-notes/1.0.0.md`. Measured while building it: **Jest cannot load the engine today,
in either module mode, and the entry changes nothing there.** The CommonJS engine already requires
ES-only libraries (`@laticent/markup` from `lib/core/slide-bar.js`), and Jest's loader has no `require(esm)`.
Only this conversion, with Jest in its ES-module mode, could change that. The entry is
[#3687](https://github.com/Laticent/lattice/pull/3687). It also raised the floor to `>=22.17.0` (owner, 2026-11-30):
Node 22.13 to 22.16 mishandle an ES module that imports both the package and a CommonJS file requiring it.
The measurements below on 22.13 stand as measured.

**Why convert at all.** The 12 workspace libraries are ES modules only from 1.0. The engine is the last
CommonJS layer, and it is half-converted: a CommonJS file that requires an `.mjs` sibling is the shape behind
the Node 24 load race (#3294), the docs dev server's CommonJS shim, and the generated CommonJS copies in
`lib/core`. It is not a breaking change for users: `import` keeps working, and `require` keeps working
through Node's `require(esm)` on our floor (`engines.node`, `>=22.13.0` when measured and `>=22.17.0` since
#3687). §4 shows this on Node 22.13.0 and 24.22.3.

**The answer in six lines.**

1. Two prep PRs that are valid while lib/ is still CommonJS: ship the `toString()` functions from their own
   build, and rewrite the lazy requires (§2.1, §2.2).
2. A committed codemod, tested and dry-run first, then **one PR that flips all of lib/** in an announced
   window, so the mixed state lasts hours, not weeks (§5, option C).
3. The package then declares `"type": "module"`. The CLI bundle becomes `dist/lattice.cjs`, so the flag
   cannot reinterpret it (§2.7, §4).
4. `require('@laticent/lattice')` keeps returning the same object, through `export { api as 'module.exports' }`.
   The installed-package test holds it on 22.13 and 24, along with the named imports #2620 asked for (§4).
5. Tools and then tests convert last, each in its own PR. Both keep working meanwhile through `require(esm)`.
6. The flip and the package contract each get the tier 2 adversarial trio, `identity:check` and the bench (§7).

## 1. Inventory, measured on main ba0f525d (2026-11-30)

The method: `git ls-files` counts, and an `acorn` parse of every lib/ `.js` file to tell top-level requires
from requires inside functions. Regex counts are higher (2,205), because they also match comments and strings.

**Files in lib/, by folder** (only the folders with code):

| Folder | `.js` | `.mjs` | | Folder | `.js` | `.mjs` |
|---|---:|---:|---|---|---:|---:|
| core | 262 | 98 | | forms | 13 | 0 |
| plugins | 144 | 141 | | palette | 13 | 2 |
| authoring | 32 | 8 | | engine | 13 | 0 |
| transformers | 32 | 1 | | cli | 9 | 2 |
| runtime | 31 | 3 | | fonts | 8 | 0 |
| export | 30 | 16 | | conformance | 7 | 0 |
| packages | 22 | 6 | | integrations, layout | 5 each | 0 |
| use-cases | 0 | 21 | | layouts | 16 | 0 |
| 10 more folders | 15 | 1 | | **total** | **657** | **299** |

No `.cjs` files. Four of the 657 `.js` files are already ES modules (browser-only code:
`lib/playground/index.js`, `lib/playground/split-lazy.js`, `lib/plugins/math/shared/katex-provider.js`, one
demo host slot). One of them, `lib/playground/index.js`, still makes 2 lazy relative `require()` calls in
sync code (lines 354 and 367). The counts below cover the 653 CommonJS files and leave those 2 out; the
flip converts them too.

| What | Count | Why it matters |
|---|---:|---|
| `require()` calls (parsed) | 2,173 in 453 files | the codemod's main work |
| … at top level | 1,969 | mechanical: `const x = require('y')` becomes `import` |
| … inside functions (lazy) | 204 in 64 files | §2.2; 146 sit in sync functions, 58 in async ones |
| … lazy, by target | 137 lib files · 46 packages · 16 Node built-ins · 5 computed | §2.2 |
| CommonJS requires of an `.mjs` | 159 calls in 94 files | the shape of the Node 24 race (§2.6) |
| `.mjs` files using `createRequire` | 4 | `cli/migrate-meta`, `core/css-comments`, `export/video`, `export/video-cli` |
| files using `__dirname` / `__filename` | 29 / 1 | §2.3 |
| files using `require.resolve` | 6 | §2.3 |
| JSON requires | 21 | §2.4 |
| dynamic `import()` in `.js` files | 10 in 6 files | already async; unchanged |
| files calling `.toString()` | 35 | some ship a function as source (§2.1) |
| generated `.js` files in lib/ | 44 | their generators must emit ES modules (§2.8) |
| open PRs that touch lib/ | 13 of 50 (REST API, 2026-11-30 13:04 UTC) | collision risk (§6) |

**Outside lib/:** `tools/` has 279 `.js`, 166 `.mjs` and 5 `.cjs` files. `test/` has 1,337 `.js`, 6 `.mjs` and
2 `.cjs` files; 833 of them require something under lib/, and 213 already use `import()`. The root
`lattice.js` makes 218 requires (one computed). Neither the root `package.json` nor `packages/lattice/package.json` sets `type`.

**Since the follow-up (2026-11-23):** `.js` 642 → 657, `.mjs` 270 → 299, require calls 2,130 → 2,173 parsed
(2,205 by regex). The follow-up's "61 lazy requires" matches this count of **files** (64), not calls (204).

**Bundles that read lib/.** 28 `tools/build-*` scripts set an esbuild `format`. Two emit CommonJS:
`tools/build-cli.js` (`dist/lattice.js`, 29 MB, and `dist/lattice-min.js`, 4.1 MB) and
`tools/build-segno-grammar.js` (the generated parsers). 26 emit IIFE or ESM for the browser.

## 2. The hard cases, and how each is handled

### 2.1 Functions shipped as `toString()` source

The CLI bundle and the Studio's player core ship some functions into a page as their source text.
esbuild **wraps each CommonJS module in its own closure** but **scope-hoists ES modules** into one scope, and
renames clashing names across the whole bundle. That is why `tools/lib/lastra-closure.js` exists: an ES build
of lastra renamed a player's `info` to `info2`, which changed the bytes of every `--player` file
(`2026-11-13-image-library.md`). Converting lib/ hoists **every** engine module the same way, so the same
renames would reach every shipped function.

**Fix (prep PR 1):** build each shipped function from its own small entry, at build time, into a string
module, so no name outside it can ever rename its locals. Then `lastra-closure` has no job left, and that PR
can remove it. The Calco reader that ships as `fn.toString()` and must not import (#3596's traps) follows the
same rule. **Gate:** `npm run identity:check` shows every player output byte-identical, before and after.

### 2.2 Lazy requires (204 calls in 64 files)

A lazy require loads a module only when a function first needs it, mostly to keep CLI start-up cheap
(jszip, jsdom and puppeteer are among the targets). `await import()` only works in an async function, and
146 of the 204 calls sit in sync functions, so converting all of them to `import()` would turn sync APIs async.

Rule per call, applied in prep PR 2 while lib/ is still CommonJS:

| Target | Rule | Why |
|---|---|---|
| a lib/ file (137) | a top-level static import, unless the bench shows a start-up cost | most lib/ files are cheap; one load path also removes race shapes |
| an npm package or the Node built-in (62) | keep lazy: `createRequire(import.meta.url)` after the flip | sync, the same semantics; the CLI bundle keeps packages external |
| inside an async function (58 of the 204) | `await import()` | already async |
| computed (5) | by hand | the codemod cannot know the target |

A `require` bound by `createRequire` is a local variable, so esbuild does not follow it. That is fine for
packages, which the CLI bundle keeps external anyway. It is **wrong for a lib/ file**, which would vanish
from the bundle. The codemod refuses a `createRequire` call whose argument is relative.

**Gate:** `npm run bench` before and after (HARD RULE #19), including CLI cold start. Any lazy load hoisted
for a measurable cost goes back to lazy.

### 2.3 `__dirname`, `__filename`, `require.resolve`

`__dirname` becomes `import.meta.dirname` and `__filename` becomes `import.meta.filename`. Both exist on 22.13.0
and 24.22.3 (verified). The codemod rewrites them.
`require.resolve` (6 files) becomes `import.meta.resolve` only after checking each one by hand: that function
resolves with the `import` conditions, not the `require` ones, and a package's `exports` can map the two
differently. Otherwise the file keeps `createRequire(import.meta.url).resolve`.

### 2.4 JSON requires (21)

`import data from './x.json' with { type: 'json' }` works on 22.13.0 and 24.22.3 with no warning (verified).
The browser bundlers already inline JSON. A JSON file that a hot path reads only sometimes stays lazy, with
`createRequire` (§2.2).

### 2.5 The browser bundles and the docs dev server's shim

The 26 browser bundles take ES input natively. The risk is bytes again: scope hoisting can rename names in
`dist/lattice-runtime.js` and its siblings, which are **exported bytes**. The flip PR runs `identity:check`
on them. If any byte moves, the PR carries dark and light renders of a demo deck to the owner for sign-off
(CLAUDE.md, "Export changes STOP"). Its code paths are otherwise unchanged.

`docs/src/plugins/vite-cjs-lib-dev.mjs` exists only because Vite's dev server serves lib/ CommonJS verbatim.
Once lib/ is ES modules, the flip PR deletes it.

### 2.6 The Node 24 `require(esm)` race (#3294, `followups.d/3294-p3`)

Node 24 throws `ERR_REQUIRE_ESM_RACE_CONDITION` when code `require`s an ES module that an `import` is still
loading. Today the hazard is every `.mjs` that CommonJS requires and an ES module imports (159 calls in 94
files). Reproduced here with a two-file probe: `import('./a.mjs')` followed by `require('./a.mjs')` throws on
24.22.3 and succeeds on 22.13.0.

- **Inside lib/, the flip removes the race:** every internal edge becomes an `import`, so nothing in lib/
  requires an ES module any more. This is why the mixed state should be short (§5).
- **At the package root, the flip creates a new, narrower case.** Today the root is CommonJS, so it cannot
  race. After the flip, a consumer on Node 24 that starts `import('@laticent/lattice')` and then calls
  `require('@laticent/lattice')` before the import settles will throw. The choice is in §4.
- **During the migration:** CommonJS tests and tools that both import and require lib/ can hit it. The test
  PRs convert those files first. `test/unit/core/css-tokens-load-race.test.js` is the pattern for a guard test.

**Segno D3** (owner chose C on 2026-11-30): the grammar build writes a **generated CommonJS copy** of the
package reader into `lib/core`. Before the flip that is right: it keeps the CommonJS readers off
`require(esm)`, and the dev shim accepts it. At the flip, the copy loses its reason. lib/ can import
`@laticent/segno` directly, which is D3's option A, so the package becomes the one source with no copy. The
flip PR switches the generator off for that copy and deletes it. If D3 has not landed by then, nothing is
lost.

### 2.7 `"type": "module"` and the CommonJS bundles

Setting `"type": "module"` in `packages/lattice/package.json` makes Node parse **every** `.js` file in the
package as an ES module, `dist/` included. `dist/lattice.js` (the `bin`) and `dist/lattice-min.js` are
CommonJS. The CLI bundle is renamed `dist/lattice.cjs` (and `lattice-min.cjs`), and both bins (`lattice`, `lat`) point there; users
type `lattice` either way. Each other `dist/*.js` named in `exports` (`./runtime`, `./runtime/min`) is a
browser bundle; the contract PR checks that none of them is CommonJS before the flag goes on.

In the repo, lib/ gets the flag from a `lib/package.json` holding `{ "type": "module" }`, added by the flip
PR. The root `package.json` keeps no `type` until tools and tests have converted.

### 2.8 Generated files (44)

Each generator that writes CommonJS into lib/ (`tools/build-segno-grammar.js` writes four
`*.generated.js` parsers, for example) switches to `format: 'esm'` in the flip PR and is rerun.
`build:check` already fails a stale generated file, so a missed generator shows up red.

### 2.9 Playwright's loader

`tools/build-segno-grammar.js` records that "a required ES module that imports anything fails under
Playwright's loader". The e2e specs reach lib/ through that loader. After the flip they `import` lib/, so the
case no longer applies, but the flip PR runs the e2e smoke tier to show it (`cd docs && npm run test:e2e:smoke`).

## 3. What stays CommonJS on purpose

- The CLI bundle's **output** format stays `cjs` (§2.7). Only its input changes.
- Tools and tests until their own PRs (§5). Both work against an ES-module lib/ through `require(esm)`.

## 4. The public contract

*Most of this section ships before 1.0 in the ES entry (see "Decided since" above); what is left for
the line is `"type": "module"` and the `.cjs` bundle.*

Today `exports["."]` and `exports["./engine"]` both name `./lib/engine/index.js`, a CommonJS file that ends
by assigning `module.exports = api` and then two more properties on it (`createEngine`, `stripDebugAttrs`). After the flip:

- `lib/engine/index.js` ends with `export default api`, a named export for each public name, and
  `export { api as 'module.exports' }`. Node returns that last export from `require()`. Measured on 22.13.0,
  22.23.5 and 24.22.3: `require()` of such a module returns the `api` object itself, with no warning, and
  `import api, { render } from …` also works. This settles `followups.d/2620-p3` (named exports) at no extra cost.
- `packages/lattice/package.json` gains `"type": "module"`. Both bins (`lattice`, `lat`) move to `dist/lattice.cjs`.
- **The installed-package test** (`test/integration/export/installed-package.test.js`) runs every arm on
  **both 22.13.0 and 24.x** (today it runs only on the Node that runs the test). Its arms after the change
  (the first two and the `lattice` bin exist today; the named imports and the `lat` bin are new):
  - `require('@laticent/lattice')` returns the engine object, `=== require('@laticent/lattice/engine')`, and
    prints nothing (today's arm, kept);
  - `import('@laticent/lattice')` returns the same object as its default;
  - `import { render, geometry, addThemes, hasTheme, languages, createEngine } from '@laticent/lattice'` works;
  - the `lattice` and `lat` bins render a deck.

**A choice: the root race on Node 24 (§2.6).**

| Option | Pros | Cons |
|---|---|---|
| **A. Accept and document it** (recommended) | one copy of the engine; nothing new to maintain; the pattern (an `import` and a `require` of one package in the same tick) is rare | a narrow Node 24 case that works today stops working; it needs a line in the README and the release notes |
| B. Add a `require` condition pointing at a bundled CommonJS build | no race | **two copies of the engine** in one process: a palette added through one is missing from the other (the dual-package hazard); a second build to ship |
| C. Keep the root entry CommonJS, re-exporting an ES lib/ | no new root race | the root requires an ES module, so it races the same way; it solves nothing |

## 5. Migration order and slicing

**The choice of shape.**

| Option | Pros | Cons |
|---|---|---|
| A. Big bang, by hand | no mixed state | about 650 files of hand edits; review cannot keep up; collides with every open lib/ PR |
| B. Folder by folder, bottom-up (about 10 PRs) | small diffs | weeks of a mixed lib/, the very state that causes the race, the dev shim and the generated copies; every PR still collides with in-flight work |
| **C. Prep by hand, flip by codemod, then the edges** (recommended) | hand work only where judgment is needed; the flip is a script anyone can rerun on their own branch; the mixed state lasts one PR | the flip PR is large (but mechanical and reproducible); it needs a quiet window |

**Codemod or hand?** A codemod for the 1,969 top-level requires, `module.exports`, `__dirname` and JSON. By
hand for the 204 lazy requires (prep PR 2), the 7 `require.resolve` calls (in 6 files) and the 5 computed requires. The
codemod is a committed tool with unit tests, idempotent, and it refuses every shape it does not know.

**Slices** (one PR each, HARD RULE #17; sizes are rough):

| # | Slice | Session | Size | What its gate checks |
|---|---|---|---|---|
| 1 | Ship the `toString()` functions from their own builds; retire `lastra-closure` | A | S–M, about 10 files | `identity:check`: player outputs byte-identical; unit + integration |
| 2 | Rewrite the 204 lazy requires per §2.2, still CommonJS | B | M, 64 files | `npm run bench` incl. CLI cold start within the band; unit + integration |
| 3 | The codemod: tool, unit tests, a dry-run report on main (no lib/ change) | A | M, the tool and tests | its tests have failing arms; the dry run lists every refused shape |
| 4 | **The flip**: run the codemod on lib/; `lib/package.json` type; generators to ESM; drop the dev shim and the D3 copy | A | L, about 660 files, mechanical | full unit + integration on 22 and 24; `identity:check` on every render and bundle; bench; e2e smoke; trio |
| 5 | The package contract: `"type": "module"`, `dist/lattice.cjs`, named exports, installed-package arms on 22.13 and 24, README and release notes, changeset | B | M | installed-package test both ways on both Node lines; trio |
| 6 | Tools to ESM (codemod) | A | M–L, about 280 files | `build:check`; every `npm run` script that reads lib/ |
| 7 | Tests to ESM (codemod; the files that both import and require lib/ first) | A | L, about 1,340 files, possibly split by tier | the same tests pass with the same counts; no retries (#33, #34) |

Waves: 1 ∥ 2, then 3, then 4, then 5 ∥ 6, then 7. That is 7 slices, 2 sessions, 7 PRs, at most 2 sessions at once.

## 6. Not colliding with in-flight work

13 of the 50 open PRs touch lib/ (2026-11-30 13:04 UTC). The prep PRs (1, 2) are ordinary small PRs. The flip (4) is the one
that collides with everything, so:

- It waits until the freeze desks' lib/ PRs have merged, and runs in a window the command center announces.
- It is reproducible. A branch that conflicts merges `main` in and reruns `npm run esm:codemod` on its own
  changed files. The codemod is idempotent, so the result is the same as if the branch had been written
  after the flip.
- `queue:precheck` decides each rebase, as always (#16).

## 7. Verification

- **The flip (4) and the contract (5):** the tier 2 adversarial trio, as the follow-up asks, because they
  change how every engine module loads (`engineering/orchestration.md` §The verification ladder).
- **No output moves:** `npm run identity:check` (`workflow/performance.md` §A refactor that must not move
  output) on every render and on the exported bundles. If an exported byte moves, the PR carries dark and
  light renders to the owner.
- **No speed lost:** `npm run bench` before and after, blessed (#19).
- **Both Node lines:** unit and integration on 22.13 and 24, and a guard test like
  `css-tokens-load-race.test.js` for the root case (§4, option A).
- **Done when** (from the follow-up): `"type": "module"` in `packages/lattice/package.json`, no CommonJS in lib/
  (`git ls-files lib | grep '\.js$' | xargs grep -l 'require('` lists only `createRequire` users), the
  installed-package test passes both ways, and the full unit and integration tiers pass. Evidence: the
  before/after counts in §1, rerun.

## 8. Risks

- The lazy-require audit (2) is the slice most likely to cost speed. The bench decides each call.
- The race at the package root (§4) is a behavior change on Node 24, however narrow.
- The test PR (7) is the largest. The codemod keeps it mechanical, but it may need splitting by tier.
- The counts move every day before the flip. The codemod's dry run (3) is the number that counts.
