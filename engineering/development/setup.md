# Development — setup, Node and npm scripts

## Quick reference

| What | Command |
| --- | --- |
| Inner-loop watch | `npm run test:watch` |
| Run one scope | `npm run test:<scope>` |
| Run one file | `node --test <file>` (the `<dir>` form errors — use a scope or `npm test`) |
| Lint | `npm run lint` (`lint:fix` to auto-fix) |
| Full check | `npm test && npm run test:integration` |
| Coverage | `npm run test:coverage` → `.scratch/coverage/index.html` |
| Force integration rebuild | `FEYBON_TEST_NO_CACHE=1 npm run test:integration` |
| Run the integration tier at push | `FEYBON_FULL_PUSH=1 git push` (else pre-push skips it; CI always runs it) |

Test scopes: `palette`, `mermaid`, `parsing`, `layouts`, `cli`. Integration
scopes: `galleries`, `parity`, `mermaid`, `screenshot`. Run via
`npm run test:<scope>` and `npm run test:integration:<scope>`.

## Node version policy

Three numbers, one purpose each:

- **`.nvmrc` = 22** — current active LTS, what `nvm use` puts devs on.
- **`engines.node` = `>=22.17.0`** — declared supported minimum. The `.17` is
  load-bearing; see the note below.
- **CI matrix = `[22, 24]`** — verifies the engines claim. The FULL unit suite
  runs on 22; on 24 a representative smoke subset (core/engine/parsing/contracts/
  transformers/export) confirms cross-version compat without paying 2× the whole
  suite. Widen the 24 subset if a Node-version-sensitive area grows.

Drop a version from the matrix iff you also bump `engines`. Bump `engines`
iff you drop a version from the matrix. The original cause of the
`node --test <dir>` outage that started this whole overhaul was
matrix=Node-18 while devs ran Node 22 — keep the three numbers aligned.

`engines` is **`>=22.17.0`**, not `>=22`. Three requirements set it, and the highest wins.
Since 2026-11-30 (owner's answer, command center) it is the package's entry: `@laticent/feybon`
resolves to the ES module `lib/engine/index.mjs`, which `require()` also loads, and Node 22.13 to
22.16 mishandle an ES module that imports both the package and a CommonJS file requiring it.
22.13 and 22.14 throw `ERR_REQUIRE_CYCLE_MODULE`; 22.15 and 22.16 hand the CommonJS file
`undefined`. 22.17.0 is the first release that gets it right (bisected on 22.12 to 22.23 and 24).
Every other CI leg runs the newest 22.x, so one step runs the floor itself: in the merge queue,
integration shard 2 switches to Node 22.17.0 and runs `test/integration/export/installed-package.test.js`
again (owner, 2026-11-30). `test/unit/tools/ci-node-floor.test.js` fails if that step's version and
`engines.node` disagree, so a raised floor moves both. The two older requirements sit below it.
jsdom, a runtime dependency since the 1.0 packaging work (the engine's server-side
transforms parse with it), supports Node 22 from **22.13.0** (`^20.19.0 || ^22.13.0 ||
>=24.0.0`). Below that sits the older reason, which set `.12`:
`lib/authoring/{lint,review,scorecard,fact-check}-core.js` `require()` the ESM
`lib/core/class-directive-scan.mjs` so the six authoring resolvers share one
reader, and `require()` of an ES module is unflagged only from 22.12.0
(`tools/export-marp.js` had been doing the same with `glossary-auto.mjs` under
the looser claim). The matrix pins `22`, which resolves to the newest 22.x; only the floor step
above runs the stated minimum. If a `require()` of an `.mjs` is ever removed
everywhere, the floor may drop back.

**Node 18 + 20 are deliberately unsupported.** Node 18 has been EOL since
April 2025; Node 20 entered maintenance in April 2026. `node:test` moved
fast across 18 → 22 (the glob syntax in `package.json` scripts requires
Node 21+; describe-level `concurrency: true` requires Node 20.10+).
Supporting them would mean freezing into a pre-Node-21 API forever. If
a consumer needs Node 18 or 20, they pin to Feybon 1.x.

## npm scripts

**The full, always-current catalog of every script, tool, and framework is
`dist/engineering/capabilities/`, listed by `dist/engineering/capabilities.md`** — generated from `package.json` + the
`tools/` headers by `npm install` (not committed) and gated by
`capabilities:check`, so it can't drift. `npm run` lists every script live. **Before building any tool or
harness, look there first** (we already have a benchmark, a parity harness,
scaffolders, …). This section calls out only the daily inner-loop:

| Script | Purpose |
| --- | --- |
| `test` | Full unit suite (the inner loop) |
| `test:watch` | Re-run the unit suite on file change |
| `test:<scope>` | Scoped unit subset (`palette`/`mermaid`/`parsing`/`components`/`cli`/`engine`/`layout`/…) |
| `test:integration` | The FULL integration tier (every suite) — what pre-push runs under `FEYBON_FULL_PUSH=1` |
| `test:integration:pr` | The render slice the merge queue gates on (PR CI stopped running it on 2026-11-21; a `code` PR runs it locally before the merge ask, `workflow/merging.md` §Merge queue — the facts): cross-path wiring (`parity/`) + export pipeline (`export/`) + per-layout semantic invariants (`invariants/`). CI runs the same globs as four time-balanced shards via `test:integration:shard` (see *CI* below) |
| `test:integration:nightly` | The render-regression slice that runs nightly on `main` (`integration-nightly.yml`): gallery/component/exemplar page-counts + mermaid + screenshot + the lint/engine equivalence checks (`lint-engine/`) + the type-set gate (`type-voices/`) |
| `bench` | tinybench render benchmark — the owned engine over time (`-- --export` adds the rasterize tier, `-- --json` dumps machine-readable) |
| `lint`, `lint:fix` | Biome check / Biome check --write (never `npx biome`) |
| `lint:coverage`, `lint:coverage:bless` | Gate / re-record what Biome actually checks — see *Lint (Biome)* below |
| `preview` | Fast visual-iteration loop (scope-detect, rebuild affected, pixel-diff) |
| `build`, `build:check` | Regenerate / freshness-gate the COMMITTED generated artifacts — see below |
| `build:check:all` | The same gate WITHOUT `--exclude-uncommitted`: every generator, dist/ bundles included |

Everything else — the `*:build` / `*:check` generators, `new:*` scaffolders,
gallery builds, release and docs-portal scripts — lives in `dist/engineering/capabilities/`.

### What `build:check` does and does not cover

`build:check` is `node tools/build.js --check --exclude-uncommitted`, so it checks the
COMMITTED generated artifacts and skips the built-not-committed ones (`dist/`, the
docs-site bundles) — with one exception, the `validates` steps below. (No counts here on
purpose: `node -e "const {STEPS}=require('./tools/build.js'); …"` gives the live ones.) That scope is deliberate and its reasoning is in `tools/build.js`: the
gate's question is "did you commit the regenerated artifacts you own?", and an artifact
that is never committed cannot be stale relative to a commit — a CI checkout has no `dist/`
at all, so those generators would fail on a missing file rather than a stale one.

**Generated indexes are `uncommitted` + `validates`.** The capability, decision and gotcha
indexes are built into `dist/engineering/` and never committed, because a committed index is
a file every PR adding an item rewrites. Their `--check` reads only their SOURCES — is every
tool and script described, is every note's front-matter valid, is any row over its cap — so
`build:check` still runs it. A new index follows the same contract: one file per item as
the source, output under `dist/`, `uncommitted: true, validates: true` in `STEPS`, and a
`--check` that never reads the output. `uncommitted-steps.test.js` holds the tags; the decision and
gotcha index tests run their `--check` with no output on disk.
`engineering/decisions/2026-10-09-generated-indexes-uncommitted.md`.

**Its closing line says which half it measured**, and that is a fix rather than a detail
(#2204). It used to read "all artifacts up to date" on every run, contradicting the opening
line that names the skipped half. A developer whose local `dist/` predated a
`design/skills/` edit read it, believed it, and then spent a detour reading the resulting
unit failures as a defect in their own diff.

**One class of `dist/` staleness IS caught, at no cost: a verbatim COPY.** 49 `dist/` files
are byte-copies of committed sources — the seven hand-written `design/skills/*.md` the agent
kit ships, the 17 embedded fonts (into each of two kits), the LICENSE files, the marp kit's
palette pair, its sample deck and its mermaid bundle. A copy is the only generated artifact
with a second, silently drifting original; everything else is derived, so a stale derivation
reproduces itself on the next build and has nothing to disagree with.
`checkVerbatimDistCopies` in the ownership guard compares them, skips cleanly when `dist/` is
absent, and fires only under `--check` because a plain `npm run build` is the repair.

**It is not the only thing watching them, and the gain is timing rather than coverage.**
`agent-kit-structure.test.js` and `marp-kit.test.js` already byte-pin 31 of the 49 in the
unit tier. What this arm adds is the other 18 (the embedded fonts and the agent kit's
LICENSE files, which nothing compared) and, more usefully, the ~95 seconds between a 13s
gate and a 108s suite — which, when you run the suite yourself, is the difference between being told your `dist/`
is behind and reading two unrelated unit failures as a defect in your own diff. On CI it is
close to decorative: the freshness job's `npm ci` runs `build:uncommitted` (the root `prepare` script) first, so the copies are
regenerated moments before they are compared, and what survives that is a BUILDER that
stopped copying verbatim rather than a stale tree.

**When `dist/` really is stale, the symptom is a red unit suite, not a red gate.** Several
unit tests read `dist/` (`agent-kit-structure.test.js` reads the built kit). If the suite
fails on a test your branch does not touch, run `npm run build` before reading further —
and `npm run build:check:all` is what asks the question directly.

### A step that hangs fails the build, named

Every step `tools/build.js` runs has a deadline: 600 s, about 7 times the slowest step measured on Ubuntu, macOS
and Windows runners (the ownership guard, 82 s on macOS). A step past it fails the build. The build prints the step's label and,
for a background step, what it printed so far. Then it kills that step, the processes under it and every other running
step, and exits 1. Every 60 s a `build: still running:` line names each step that has run longer than that, so a log cut
off by a CI job's cap still names the culprit. On a machine slower than any measured, raise the deadline with
`FEYBON_BUILD_STEP_DEADLINE_S=<seconds>` (`FEYBON_BUILD_HEARTBEAT_S` sets the heartbeat). The measurement is in the
comment above `STEP_DEADLINE_S`.

## Editor setup

`jsconfig.json` gives VS Code / JetBrains / Neovim project-wide
IntelliSense and JSDoc resolution. `checkJs` is intentionally OFF —
enabling it surfaces ~33 DOM-narrowing errors in `feybon-runtime.js`
that would require `/** @type {HTMLElement} */` casts throughout; the
cast noise costs more readability than the type signal returns.

Recommended VS Code extensions:
- `biomejs.biome` — inline lint feedback from `biome.jsonc`
- `marp-team.marp-vscode` — preview `.md` decks
