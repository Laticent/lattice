# Development environment

How the project is built, tested, linted, and shipped — every tool, every
script, every hook in one place. For *workflow* (branching, feature decks,
PR process, the two-renderer rule, the share-the-PDF rule), see
`workflow.md`. This file is the *tooling* counterpart.

Source-of-truth lives in the config files (`biome.jsonc`, `lefthook.yml`,
`.c8rc.json`, `.nvmrc`, `jsconfig.json`, `.github/workflows/ci.yml`,
`tools/affected-tests.js`). This doc explains the *why* and the *when*.

## Quick reference

| What | Command |
| --- | --- |
| Inner-loop watch | `npm run test:watch` |
| Run one scope | `npm run test:<scope>` |
| Run one file | `node --test <file>` (the `<dir>` form errors — use a scope or `npm test`) |
| Lint | `npm run lint` (`lint:fix` to auto-fix) |
| Full check | `npm test && npm run test:integration` |
| Coverage | `npm run test:coverage` → `.scratch/coverage/index.html` |
| Force integration rebuild | `LATTICE_TEST_NO_CACHE=1 npm run test:integration` |
| Run the integration tier at push | `LATTICE_FULL_PUSH=1 git push` (else pre-push skips it; CI always runs it) |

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
Since 2026-11-30 (owner's answer, command center) it is the package's entry: `@laticent/lattice`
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
a consumer needs Node 18 or 20, they pin to Lattice 1.x.

## npm scripts

**The full, always-current catalog of every script, tool, and framework is
`dist/engineering/capabilities.md`** — generated from `package.json` + the
`tools/` headers by `npm install` (not committed) and gated by
`capabilities:check`, so it can't drift. `npm run` lists every script live. **Before building any tool or
harness, look there first** (we already have a benchmark, a parity harness,
scaffolders, …). This section calls out only the daily inner-loop:

| Script | Purpose |
| --- | --- |
| `test` | Full unit suite (the inner loop) |
| `test:watch` | Re-run the unit suite on file change |
| `test:<scope>` | Scoped unit subset (`palette`/`mermaid`/`parsing`/`components`/`cli`/`engine`/`layout`/…) |
| `test:integration` | The FULL integration tier (every suite) — what pre-push runs under `LATTICE_FULL_PUSH=1` |
| `test:integration:pr` | The render slice the merge queue gates on (PR CI stopped running it on 2026-11-21; a `code` PR runs it locally before the merge ask, `workflow/merging.md` §Merge queue — the facts): cross-path wiring (`parity/`) + export pipeline (`export/`) + per-component semantic invariants (`invariants/`). CI runs the same globs as four time-balanced shards via `test:integration:shard` (see *CI* below) |
| `test:integration:nightly` | The render-regression slice that runs nightly on `main` (`integration-nightly.yml`): gallery/component/exemplar page-counts + mermaid + screenshot + the lint/engine equivalence checks (`lint-engine/`) + the type-set gate (`type-voices/`) |
| `bench` | tinybench render benchmark — the owned engine over time (`-- --export` adds the rasterize tier, `-- --json` dumps machine-readable) |
| `lint`, `lint:fix` | Biome check / Biome check --write (never `npx biome`) |
| `lint:coverage`, `lint:coverage:bless` | Gate / re-record what Biome actually checks — see *Lint (Biome)* below |
| `preview` | Fast visual-iteration loop (scope-detect, rebuild affected, pixel-diff) |
| `build`, `build:check` | Regenerate / freshness-gate the COMMITTED generated artifacts — see below |
| `build:check:all` | The same gate WITHOUT `--exclude-uncommitted`: every generator, dist/ bundles included |

Everything else — the `*:build` / `*:check` generators, `new:*` scaffolders,
gallery builds, release and docs-portal scripts — lives in `dist/engineering/capabilities.md`.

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
theme pair, its sample deck and its mermaid bundle. A copy is the only generated artifact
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

## Test layout

```
test/unit/palette/      palette, palette-resolution, contrast
test/unit/mermaid/      mermaid-var-map
test/unit/parsing/      source-parse, match-section, splitter,
                        slot-label-lift, markdown-it-plugins
test/unit/components/   component-manifest, journey, roadmap,
                        word-cloud, quadrant, radar
test/unit/cli/          cli
test/unit/conformance/  static (every conformance contract's static clauses, fixtures,
                        debt ledger; lib/conformance/)
test/integration/parity/      color-parity, deck-class/finish/logo-fm,   [PR]
                              speaker-notes, chart-family
test/integration/export/      export-formats, html-player, present-mode, [PR]
                              marp-kit-render (real marp-cli; kit + export
                              bundle; skips off-CI with no registry, FAILS
                              on CI)
test/integration/invariants/  component-invariants (semantic gate),     [PR]
                              slide-contrast (rendered-DOM WCAG AA over
                              three galleries; imports PROBE from
                              tools/check-slide-contrast.js)
test/integration/galleries/   emulator.gallery                      [nightly]
test/integration/components/  component- + bucket-galleries          [nightly]
test/integration/exemplars/   exemplar-render (46 decks)            [nightly]
test/integration/mermaid/     mermaid-smoke                         [nightly]
test/integration/screenshot/  screenshot, svg-scaling              [nightly]
test/integration/lint-engine/ lint-engine-equivalence: esm/lint.js  [nightly]
                              vs lib/authoring parity, and engine
                              isolation with a shared-parser control
test/integration/type-voices/ typography-sets: every palette theme × [nightly]
                              every `typography:` set, light and dark,
                              through tools/type-voice-audit.mjs
test/benchmark/               engine-bench.mjs (npm run bench) + *.test.js
                              scaling guards (npm run test:perf) — neither is
                              in npm test, and neither blocks CI
test/helpers/                 render.js, pdf.js, palette.js
test/fixtures/                small .md decks for integration
```

### Contrast: two tools, one probe

`tools/check-slide-contrast.js` scores the rendered DOM of a deck: fast, one scheme,
backdrops resolved by climbing the ancestor chain, reading each node's `linear-gradient`
layers at the glyphs' own position above its `background-color` (`gradientPaintsAt`; what it
does not evaluate is listed in its header, and `test/integration/invariants/contrast-probe-gradient.test.js`
compares each handled form with a real pixel). It is the one the invariants gate
imports, and its `PROBE` is the single source of truth for which runs exist, what ink
they carry, and which AA threshold applies.

`tools/check-player-contrast.js` reuses that same `PROBE` and changes three things it
structurally cannot do: it drives the real `--player` EXPORT rather than a plain render,
it scores BOTH scheme states (as exported, and after clicking `#lp-mode`), and it samples
each run's backdrop from a SCREENSHOT taken with the glyphs made transparent — so an
image, a gradient form the probe does not evaluate (radial, conic), a translucent overlay or a
z-ordered rail resolves correctly because it is simply there. That split is what makes its report actionable: an "as exported"
failure is in the PDF too (a deck or theme defect), while an "after the toggle" failure
exists only in the player (a scheme defect).

```bash
node tools/check-player-contrast.js examples/a11y.md            # a deck, exported first
node tools/check-player-contrast.js --json out.json exported.html
npm run contrast:player                                         # the 75 component galleries, 3 at a time, vs the baseline
node tools/player-contrast-select.js --since <sha>              # which galleries a diff could move (what the nightly runs)
npm run contrast:player:bless                                   # re-record the baseline
```

**Where each one runs, and why there.** The two static tools are ~0.3s for the whole repo
and read the SOURCE — `contrast-audit.js` a palette's own token matrix, `composed-contrast.js`
the surfaces a component composes, both through the engine's own token evaluator. Between them
they cover token and composition drift cheaply, and they should stay the first thing you reach
for. Their blind spot is everything the export PIPELINE does to correct CSS on the way out: a
`light-dark()` pair collapsed to one arm, a selector re-meant by the minifier and then removed
by the prune. In both cases (#1645, #1642) the source was right, a static reading of it would
have reported a PASS, and the shipped artifact was wrong.

That pipeline half is gated **per-PR**, cheaply, by the real-surface test in
`test/integration/export/html-player.test.js` — it drives ONE deck's player in Chromium, clicks
the toggle, and asserts a computed value lands where the deck's own dark render puts it. Drift
in a transform is a property of the transform, so one deck catches it.

The CORPUS sweep runs **nightly** (`integration-nightly.yml`), because that part genuinely
costs: about 16s to export a deck's player and 8s to audit it, and the player needs the browser
render, the dynamic-component bake and the CSS prune all three times over. **The corpus is the 75
component galleries** (owner ruling 2026-10-16; it was 280 `examples/` decks and 2 h 02 min in
CI). `--concurrency N|auto` audits several decks at once, one browser per worker: 75 galleries
measured 15 min on 4 cores. On weekdays the nightly audits only the galleries a diff since the
last green run of this arm could have moved (`tools/player-contrast-select.js`, which defaults to
"every gallery" for any path it does not recognize); on Sunday it audits all of them. The
selector's rules, what it cannot see (a component's CSS leaking into another gallery; themes no
gallery is on) and the measured saving are in
`engineering/decisions/2026-10-16-player-contrast-galleries.md`. On Sunday (and on a manual dispatch) a second step audits a 41-deck sample of `examples/` for other themes and composed finish and register mixes (`player-contrast-select.js --examples`, about 8 min on 4 cores). The sweep compares against
`test/oracle/player-contrast.json` — blessed **on `main`**, because ratios move with every theme
and contrast change and a baseline blessed on a branch is stale before that branch merges — and
fails only on a finding that is **new** or has got **worse**; the known sub-AA runs are tracked in
#1745, and a nightly that re-lists them is one people learn to skim. A sweep over a subset scores
only the decks it opened: a baseline row for a deck it did not open is neither fixed nor dropped,
and a bless rewrites only the decks it opened. Re-bless with `npm run contrast:player:bless` once
a fix lands. The muted-chrome tier (header/footer/pagination) is WCAG-exempt by palette contract
and is reported in its own bucket, never as a failure.

`[PR]` suites gate every merge-queue entry via `test:integration:pr` (and run locally before a `code` PR's merge ask; PR CI stopped running them on 2026-11-21) (CI runs the same globs as `test:integration:shard`); `[nightly]` suites
run on `main` via `integration-nightly.yml` (`test:integration:nightly`). The
split keeps shared-kernel wiring, the export pipeline, and the computed-style
correctness gate blocking, and moves the slow fresh-render regression suites off
the PR critical path — their stale-committed-artifact half is already backstopped
at pre-commit, so a next-morning catch on `main` is cheap to revert. Rationale:
`engineering/decisions/2026-06-27-integration-nightly-split.md`.

**The Export-to-Marp suites run a pinned marp-cli, and no test reaches the network.**
`marp-kit-render` renders BOTH Marp hand-off artifacts — `dist/marp-kit` and a freshly exported
Export-to-Marp bundle — through real marp-cli, and four more files (`marp-admission`,
`marp-video-link`, `marp-bundle-author-script`, `marp-bundle-shell-grammar`) render bundles with it.
marp-cli is deliberately not a dependency (HARD RULE #1: Marp is an export target, not a render
path): an exact pin with a lockfile lives in its own folder, `test/fixtures/marp-cli/`, and
`test/helpers/marp-cli.js` runs its binary. The pin is the FLOOR of the Marp range Lattice
supports (`MARP_SUPPORT`, `lib/export/marp-bundle.js`): marp-cli and, through an npm override,
marp-core at the oldest versions the bundle and the kit say they work with, so a floor that moves
without the pin fails every Marp suite. CI installs the pin in its own
step before any test (`Install the pinned marp-cli`, cached on the lockfile); locally, run
`npm ci --prefix test/fixtures/marp-cli --ignore-scripts` once. Before #3045 the suites fetched the
range with `npx` inside the test, and a slow registry cancelled them 22 times in 30 days.
`LATTICE_MARP_CLI=range` brings that route back on purpose, for a run that wants the newest
release in the range (`MARP_SUPPORT.cli.range`), the range's other end; it needs the network, so it
runs off the per-PR path: the integration nightly's "Export-to-Marp on the newest
marp-cli in the range" arm runs the Marp files that way every night and files the rolling issue
when a new release breaks the bundle.

**The build runs marp-core, and nothing else does.** `@marp-team/marp-core` is a devDependency, pinned exactly (4.4.0), for
one build step: `tools/build-marp-vscode-css.js` packs the engine and every palette the way Marp for VS Code's preview packs a
registered theme, so the kit and an Export-to-Marp bundle can link that CSS and register directive-only stubs instead
(`engineering/decisions/2026-11-10-marp-vscode-theme-stubs.md`). It is the preview's own code, run once at build time instead
of on every keystroke. Nothing in `lib/` requires it, so HARD RULE #1 holds: Marp stays an export target. The parity test
`test/integration/export/marp-vscode-css-parity.test.js` renders with it too, and skips when it is not installed.
Four more devDependencies are aliases of older marp-core releases (`marp-core-4.0.1` … `marp-core-4.4.0`), each with its marpit
pinned by `overrides`: the pairs Marp for VS Code 3.x bundles, whose own CSS differs (`VSCODE_CORES`; the decision note's
"Every Marp for VS Code in the range"). Bump them only together with that table; `test/unit/tools/marp-vscode-cores.test.js`
fails on a mismatch. The same `overrides` give the root marp-core and every alias the repo's own katex (`"katex": "$katex"`):
marp-core 4.x asks for katex 0.16 or 0.17, which `npm audit` flags (GHSA-238p-pmpm-9mq7), and the build only packs CSS with
it. The test checks that each alias runs the root's katex, and its rule-for-rule snapshot of what each modeled Marp writes
ahead of a theme proves the swap changes nothing the build packs (the four `dist/lattice-vscode*` files were byte-identical
across it, 2026-11-23). marp-core stays on 4.4.0, the release Marp for VS Code 3.6.1 and marp-cli 4.5.1 run; 5.x was only a
pre-release (npm's `next` tag) on that date. One consequence to know: marp-core 4.x ships its own KaTeX stylesheet with
KaTeX 0.16/0.17's class names, so math rendered through these marp-cores with `math: 'katex'` would come out mis-styled
against 0.18's markup. Nothing in the repo does that: the build calls `renderStyle` only, the parity test renders with
marp-core's default MathJax, and real Marp renders run the separate `test/fixtures/marp-cli` install.

**The regex census runs a pinned recheck, in its own folder, and the gate does not need it.**
`checkRegexCensus` (`tools/check-ownership.js`, via `build:check`) holds every regex literal in
`lib/**` to a complexity verdict in `tools/regex-census.json`, and each file's count of patterns
that are not linear to the table's `backlog` (HARD RULE #32; the why is
`engineering/decisions/2026-11-06-flaky-tests.md` §Backtracking). The gate only parses: it never runs
recheck, so CI installs nothing for it. A new or changed literal fails it until the writer decides
it, and the writer is the one place recheck runs: `npm ci --prefix tools/recheck --omit=optional
--ignore-scripts` once (about 12 MB; the native binaries are optional and unused), then
`npm run regex:census -- --write`. It refuses to raise a file's backlog; `--check '/…/'` prints
recheck's verdict and attack string for one pattern, and `--verify` re-decides every entry. A drained
pattern's test proves it with `test/helpers/regex-trace.js` (`assertLinearRegexes(fn)`: every regex
the call ran is `safe` in the table, no clock) and `test/helpers/regex-differential.js` (a seeded fuzz
of the old pattern against the new one).

marp-cli runs with `CHROME_NO_SANDBOX=1` because it turns the Chromium sandbox off for root and
inside a container but NOT for a plain non-root VM — which is exactly what a GitHub runner is, so
without it every render dies with "No usable sandbox!". `--browser-args` is not a marp-cli option
and never was.

**The skip is local-only.** Without the pinned install it skips *off* CI with a printed reason
(the install command) — hard-failing a laptop that has not installed it just teaches people to
ignore the suite — and **throws on CI**. A gate that self-skips in CI is not a gate:
`# skipped 14` in a several-hundred-line TAP stream is not a signal anyone reads, and the job
goes green covering nothing.

The suite prints the marp-cli version it ran and repeats it in every failure message, so a red
gate on the range route can be triaged as "marp-cli moved" versus "we broke it." Renders are kept
in `.scratch/marp-render/` (gitignored, reaped by `npm run clean:scratch`) and CI uploads them as
an artifact on failure, because the defects this guards are the kind you see on page one of the
PDF.

The CI visual-correctness gate is the **per-component semantic-invariant suite**
(`test/integration/invariants/component-invariants.test.js`): it renders each
component's example through `lib/engine` into a real headless-Chrome DOM and
asserts on *meaning* — required slots resolve, no overflow, heading contrast ≥
WCAG AA — which is deterministic and machine-independent. It runs in the
`integration` tier, so the required `ci` check covers it. (The old marp-vs-engine
`engine-parity` pixel gate was retired with marp in P4 — the owned engine is
canonical. `npm run regress` survives as a LOCAL golden spot-check.)

**A `regress` drift on a clean checkout is not a regression until `--control` says so.**
The nightly blesses the goldens on a GitHub runner. A sandbox render differs from them
by about 0.1–0.3% of a page with no source change, because the PDF's photo layer is
Skia raster and Skia rasterizes through CPU-dispatched code. It is not the Chrome
version: measured 2026-11-27, Chrome 157 (CI's pinned build) and 158 wrote
byte-identical PDFs here. `regress` prints the host's Chrome and CPU on every run.
`--control` re-renders each drifting golden at the commit its nightly bless rendered
from (the sha in the bless commit's subject), on this machine, and compares the two
fresh renders with floor 0: any pixel past the anti-aliasing fuzz counts. Same machine, so
an unchanged source renders identically (measured on three real controls, decks and
galleries: no pixel past the fuzz). The verdicts:

- **Cross-machine band**: the two renders match. The run passes, but only when a nightly
  bless wrote the golden and `package.json` / `package-lock.json` are unchanged since its
  source, compared with the working tree.
- **Source drift**: the render path changed since that bless. On `main` the nightly will
  bless it; on a branch, look at it.
- **Unavailable**: never a pass. It means one of these:
  - a render setting is in the environment: any `LATTICE_*` variable but `LATTICE_ACTOR`
    (lattice.js reads about a dozen, from `LATTICE_PDF_*` to `LATTICE_MERMAID_SINGLE`), or
    `NODE_TEST_CONTEXT`, which `node --test` sets;
  - packages are installed in your store (`~/.lattice/packages`; a `LATTICE_HOME` store is
    already refused above as an environment setting): an installed component whose name a
    deck uses as a class is embedded in both renders;
  - an untracked `lattice-plugins.json` sits at the repo root, where the tree, which has no
    `.git` of its own, finds it by walking up;
  - a gitignored build this checkout's render loads is stale or missing: run `npm run build`.
    The check runs `--check` on every one, about 20 s: the Segno grammar, the 19 workspace
    libraries (`docs/src/lib/*/dist`), `dist/lattice.css` and the default bundle, the dagre
    and callout-placer bundles, and the PDF writer (`dist/lattice-pdf-compose-min.js`);
  - the golden has local changes, or was never committed;
  - the clone is shallow and lacks the source commit, or its cut-off list cannot be read
    (run `git fetch --unshallow --filter=blob:none`);
  - git failed;
  - the old tree would not build, its own render builds failed or came out incomplete, or it
    would not render.

What the control tree carries and what it borrows. It is the source commit's files plus a
`node_modules` folder of its own (`buildBaseTree({ ownWorkspaces: true })`, in
`tools/lib/base-tree.mjs`), laid out as `tools/render-identity.mjs` lays out its reference tree:

- Each `@laticent/*` workspace links to the tree's own copy, under the name the tree's
  package.json gives it (`tools/lib/workspace-links.js`).
- Every third-party package, and `docs/node_modules`, links to this checkout's install.
- The gate then builds the tree's render builds one by one and `--check`s them.

So:

- A workspace change since the source shows up as source drift, like any other source.
- An old tree finds its own packages, even ones a later rename removed.
- A dependency change cannot show, so a "band" verdict then does not pass.
- A golden that no nightly bless wrote (a hand bless, a revert of a bless) has a guessed
  source, so its "band" does not pass either.
- Galleries are darkened by the rendered tree's own `injectDark`
  (`tools/lib/golden-render.mjs` `injectDarkFor`), so a change to how a gallery turns dark
  shows up as drift. golden-diff renders its base the same way, but its base tree still
  borrows this checkout's workspace packages, so a change to how `@laticent/segno` reads a
  class record can still look the same on both sides there.
- Gaps that remain:
  - An installed `node_modules` that differs from the committed lockfile (a local
    `npm install`, a stale install after a pull) cannot be seen. Run `npm ci` before
    trusting a "band".
  - The control renders HEAD again, a minute or more after the drift row's own render. Do
    not edit the checkout while it runs.
  - Two runs at once share `.scratch/regression` and each deck's `.regr-*` files. They can
    only fail each other, never pass, but run one at a time.
  - The npm plugin cache (`~/.lattice/npm-plugins`) is not refused. Today it cannot reach a
    render, because no `lattice-plugins.json` is tracked and an untracked one is refused.

Cost: about 50 s to build each distinct commit's tree (shared with `golden-diff`,
`tools/lib/base-tree.mjs`), plus two renders per drifting golden, one at a time. So point
it at a few goldens with `--only examples/<name>`, not the whole corpus. To find which
merged PR moved a golden, use `tools/golden-bisect.mjs`.

Each test file wraps its body in `describe('<file-basename>', () => {…})`
so TAP output groups by file. Source of truth: `package.json` scripts
plus the directory layout.

## Lint (Biome)

**Linter on. Formatter intentionally OFF.** The codebase has hand-tuned
compact style — palette arrays kept in columns, inline `{}[key]` lookup
tables — that the default formatter would explode. The lint rules catch
real bugs without restyling intentional code. (When Biome was first
adopted, the linter found 7 real correctness issues and 30+ style
issues; the formatter would have rewritten ~43 of 49 files.)

Run via `npm run lint` (read-only) or `npm run lint:fix` (`check --write`,
includes the unsafe auto-fixes). Source of truth: `biome.jsonc` — `.jsonc`
because every exclusion carries a written reason naming its class (#1223).

**The reasons are a convention; the coverage they claim is a gate.**
`npm run lint:coverage` (`tools/check-lint-coverage.js`, also a `build:check`
preflight) asks what Biome *actually* checks, in three arms: a committed baseline
of the tracked files it does not process (`test/lint-coverage/baseline.json`),
Biome's own scanned-vs-checked tallies, and a violation-carrying probe written
into every checked directory *and language*. The accidental routes out of lint
all fail it — a `.gitignore` line, a deleted *positive* include, an `overrides[]`
that silences a path or an extension without moving the file count, a
`biome-ignore-all` comment. The deliberate ones it does **not** catch are
enumerated under RESIDUALS in the tool's own header; don't claim more than that. Record a deliberate
exclusion with `npm run lint:coverage:bless`, which leaves the diff as the
record; then say which class it is in the PR. An earlier gate that read the
*spelling* of `!` entries was removed before merge — it missed nine measured
bypasses and false-positived on a correct edit. Rationale and residuals:
`engineering/decisions/2026-07-28-lint-coverage-effect-gate.md`.

## Hooks (lefthook)

`npm install` wires the hooks automatically via the `prepare` script
(`tools/prepare.js`, which then builds the uncommitted `dist/` artifacts). It is a
Node script, not a shell one-liner, because npm runs scripts through cmd.exe on
Windows. Keep every build step it reaches spawnable there: call a tool's JS entry
with `process.execPath` (`require.resolve('typescript/bin/tsc')`) or its API
(`require('esbuild')`), never `node_modules/.bin/<tool>`, whose extensionless shim
Windows cannot spawn; hand `import()` a `pathToFileURL(…).href`, never a bare path,
which Windows reads as a `d:` URL scheme; and split a child's output on `/\r?\n/`. Configuration in `lefthook.yml`.

**pre-commit** (parallel, ~0.5s for scoped edits, ~5s for cross-cutting):
- `lint` — Biome on staged JS/JSON only
- `affected-tests` — `tools/affected-tests.js` maps staged paths to
  scoped scripts; runs only what's affected. See *Affected tests* below.
- `lint-deck` — `tools/lint-deck.js --strict` on staged decks.
- `regex-census-recheck` — only when `tools/regex-census.json` is staged:
  `node tools/regex-census.js --staged` re-decides, with recheck, each `safe` verdict the
  staged table adds or changes against `HEAD` (the one verdict that lowers a backlog), and fails on any recheck answers
  differently (HARD RULE #32; `build:check` trusts the verdicts it is shown). About
  1 s per changed safe verdict; local only, no CI step re-runs it. Needs `npm ci --prefix tools/recheck --omit=optional --ignore-scripts`.

**pre-push** (serial, fail-fast cheap-first):
- `lint` — full tree
- `lint-deck` — repo-wide strict author-facing footgun sweep
- `build-check` — the CI/stale-artifact gate (regen + byte-diff of `dist/`)
- `dead-code` — knip held at 0 unused files, exports and packages and 0 undeclared imports, in `.js`
  files (~5 s; `engineering/quality-assessment.md` §Running it)
- `docs-typecheck` — `tsc --noEmit` over the docs workspace (~36-40s), skipped
  when a push touches no `docs/` files. It is here because a docs TYPE error is
  invisible to every other local gate — biome does not typecheck, and vitest
  strips types via esbuild without checking them — so it used to surface only as
  a red required check in CI's `docs-build`. **Known gap:** `docs/src` imports
  root `lib/` directly, so a root-lib change can break docs types without
  tripping this guard; CI's `docs` paths-filter (which also lists `lib/` and
  `themes/`) still covers that. Widening the guard to match would put ~36s on
  nearly every engine push.
- **No full unit suite.** `npm test` took 390s here (measured 2026-10-06) on
  every push, and CI's `unit` job runs the same suite on every PR, whatever it
  touches, and again in the merge queue. Pre-commit's `affected-tests` keeps the fast local signal;
  run `npm test` yourself before you call work done.
- `integration-tests` — full cross-renderer parity + PDF page-count tier.
  Skipped when a push touches no render-relevant files (the job mirrors CI's
  `code` paths-filter in `.github/workflows/ci.yml`; keep the two in sync).

**commit-msg** (~0.01s):
- `format` — `tools/check-commit-msg.sh` validates `area(scope): summary`.
  Pass-through for git's machine-generated messages
  (`Merge…`, `Revert…`, `fixup!`, `squash!`, `amend!`).

Bypass with `git commit --no-verify` only as a genuine last resort.

## Affected tests

`tools/affected-tests.js` is the brain of the pre-commit speedup. Given a
list of staged files, it picks the minimal set of npm scripts that cover
them.

```
lib/<X>.js              → SCRIPT_FOR_LIB[X]      (e.g. palette.js → test:palette)
test/unit/<scope>/*     → test:<scope>
themes/*.css            → test:palette
lib/conformance/*       → test:conformance
lib/components/*        → test:components + test:conformance   (the component contract reads every folder)
test/conformance/*      → test:conformance   (fixtures, debt ledger, card-row corpus)
docs/, examples/, *.md  → skip — no tests needed
lattice.js,    → full unit suite        (safe fallback;
lattice-runtime.js,                                renderers touch everything)
lattice.css,
package.json, etc.
test/helpers/*          → full unit suite        (shared infra)
unknown lib/<X>.js      → full unit suite        (safe fallback)
```

When a staged file isn't recognized, the script falls back to the full
suite. Better to be slow than miss a regression. The full suite always
runs in CI, on every PR and in the merge queue.

## Coverage (c8)

Configured in `.c8rc.json`. Reports HTML to `.scratch/coverage/` (the
`.scratch/` tree is `.gitignored`) and a text-summary to the console.

**Coverage is NOT a CI gate** — it's a diagnostic for "what's untested
in the area I'm changing?" Baseline today: ~41% statements / ~80%
branches / ~77% functions. Statement number is low because
`lattice.js` and `lattice-runtime.js` are exercised by
integration tests, not unit tests.

**c8's glob and minimatch are pinned by `overrides`.** c8 (11 and 12 alike) reaches them through
test-exclude 8, which asks for glob ^13 and minimatch ^10, versions `npm audit` flags
(GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249). The fix `npm audit` suggests is a downgrade to c8 9.
So `package.json` `overrides.test-exclude` pins glob 14.0.6 and minimatch 11.0.9 instead. test-exclude
calls only `glob`, `glob.sync` and `minimatch`, which both majors export, and it matched the same 642
files under both trees; a full unit coverage run gave identical totals (2026-11-23). Drop the entry
once a c8 release takes a fixed test-exclude, and bump the exact pins by hand until then.

**dompurify is held to one copy, `^3.5.1`, by `overrides.dompurify`.** The engine (`lib/`) sits at the
repository root, so `require('dompurify')` there loads the ROOT `node_modules/dompurify`, never the
copy under `packages/lattice/node_modules`. When `packages/lattice/package.json` raises its range
past what Mermaid (a dev dependency) already holds at the root, npm and Dependabot both NEST the new
copy under the workspace and leave the root, which the engine and every bundle load, on the old one
(#3791, 3.4.17 → 3.5.1). The override keeps a single copy at the root. Raise it together with the
workspace range, then check `require.resolve('dompurify', {paths: ['lib/export']})` and rebuild
(`npm run build`, which also regenerates the speech-projection bundle).

## CI

`.github/workflows/ci.yml` is path-gated and browser-lean. **A pull request builds on a signal, not on
every push** (since 2026-11-29, #3656): on `opened` or `reopened` when not a draft, on
`ready_for_review`, and once per `ci:run` label, which the run removes as it starts. Push at
checkpoints freely: a push to a ready PR runs nothing, and its `ci` check **fails** with "head not
built" (GitHub counts a skipped required check as passing, so it must fail, not skip). Add `ci:run`
once per completed plan item, and mark the PR ready when the first batch is done
(`engineering/workflow.md` §Iterating on an open PR). Pushes to the bot branches (`dependabot/`,
`release/`, `chore/backlog-sync`, `chore/golden-bless`) still build. The `concurrency` group lets a newer
signal cancel an older build on the same ref; an unsignalled run has a group of its own and cancels
nothing.

- **`changes`** — classifies the diff (`dorny/paths-filter`). `code` is
  true when any changed file is under the filter's path list (`lib/`,
  `tools/`, `test/`, `themes/`, `examples/`, `exemplars/`, `package.json`,
  … — the list in `ci.yml` is canonical); decks under those roots count as
  code. **A prose- or docs-only change runs lint and unit only** —
  `integration` is skipped.
- **`lint`** — ALWAYS runs, single Node, browser-free
  (`PUPPETEER_SKIP_DOWNLOAD=1`). `npm run lint` + `npm run lint:deck:all`.
- **`unit`** — ALWAYS runs, on every PR, because unit tests read prose and
  config too (the US-English audit walks every `.md`). Node 22, browser-free. `npm run build`,
  then `npm run build:check:all`, then the full suite. **Node 24 is its own job,
  `unit-node24`** (since 2026-11-29, #3656): in the merge queue only, and only when the group
  changes a dependency or CI path; it runs `build:check:all` and an engine + export subset. The
  full suite runs on 24 nightly on `main` (`unit-node24-nightly.yml`). The committed-artifact
  freshness gate (`build:check`) lives in `lint`. **Node 22 runs as two legs** since 2026-11-10,
  `unit (node 22, shard K/N)` (four legs on a pull request, two in the merge queue since 2026-11-29, #3656): as one job it took 14.4 min at the median and 16.9 at most against its
  20-minute cap, and a slow runner was cancelled at 20 with every test passing. Each leg runs
  `npm run test:unit:shard` with `SHARD=K/N`, which `tools/shard-tests.js` deals from
  `test/unit/shard-weights.json` exactly as the integration legs below; unset, it runs every file,
  the same set as `npm test` (a test in `test/unit/tools/shard-tests.test.js` holds the two globs to one
  file list, so no test can sit where CI skips it). It runs with `--idle-timeout 720 --file-timeout 6,120,180`. The leg fails, naming each test file still running and
  how long it has run, when one test file has run past its own limit (max(120 s, 6x its weight), or 180 s with no
  weight), or as a backstop when `node --test` prints nothing, or its output cannot be delivered, for 12 minutes. A hung
  file used to hold the leg silent until the 20-minute cap, naming nothing (run 47700526578, which ejected #3897):
  `node --test` reports files in order, so one hung file holds back every result after it, and its own
  `--test-timeout` cannot fire in a frozen process. 720 s is about twice the longest silence in 12 green legs
  (357 s, shard 1/2, 2026-12-05/06), so a slow runner (1.75x, ~625 s) still clears it; on its own it beats the cap
  only for a hang in roughly the first 4.5 min of the step. The per-file limit is what covers the rest: a file's real
  life in a full local run of both shards (2026-12-06) was at most 2.8x its weight above 30 s, 8.4x a 1.9 s weight,
  and 19 s for an unweighted file, so 6x with a 120 s floor holds on a slower runner, and a quick file such as
  `deck-authoring` (weight 0.4 s) is named about 2 min into a hang (its 120 s, plus up to 5 s to notice), anywhere
  in the step that leaves 2 min before the cap. An unweighted file (286 of 1,131 on 2026-12-06) gets 180 s, about 9x
  the longest one measured; re-blessing the weights gives each its own limit. Not covered: the three heaviest files
  (`check-ownership` 1,316 s, `prose-binding` 850 s, `lint-core` 831 s) have limits near or past the whole step, so
  only the silence check, or the cap, stops a hang in them. A file that legitimately grows past its limit fails the
  same way; the message says to suspect a stale weight and re-bless. Re-bless the weights the same way. Only the files `node --test` itself runs are
  judged: its direct children whose last argument is a file of the shard's plan, never a subprocess a test spawns.
  An age `ps` cannot read, or one older than the runner, counts as unknown and is never a kill: Ubuntu 24.04's
  procps-ng 4.0.4 wraps the age of a process born mid-scan to `441077234-00:18:40` (run 48079610029, which killed a
  leg over this file's own fixture). Each leg pays
  the ~3.3 min of install, build and `build:check:all` again: about 3.3 more runner-minutes a run, for
  legs that finish in about 9 min.
- **`integration`** — code changes only, `needs: changes` (it runs beside
  `unit`, not after it), single Node (22), **sharded across four runners**:
  check runs `integration (node 22, shard K/4)`, `fail-fast: false`.
  The only tier that renders, so the only one that downloads Chromium —
  **cached** via `actions/cache` on `~/.cache/puppeteer` (keyed on the
  lockfile). Installs `poppler-utils` (for `pdfinfo`), runs
  `npm run test:integration:shard` with `SHARD=K/4`. `tools/shard-tests.js` deals the
  slice's files out slowest-first into the lightest leg, from per-file seconds committed
  in `test/integration/shard-weights.json` (node's own `--test-shard` splits by file
  COUNT, which gave legs of 9:43 / 5:42 / 7:05 / 3:51, the slowest 1.49x the mean). A
  leg still finishes no sooner than its slowest file (export-formats and html-player,
  about 5.5 min each), which is why the palette sweep is one file per deck
  (`test/integration/invariants/palette-sweep.suite.js`). Run one leg locally with
  `SHARD=2/4 npm run test:integration:shard`; unset, it runs every file. A new test gets
  the median weight until the weights are re-blessed: time each file alone **with the
  render cache off**, as CI runs it (`CI=true LATTICE_TEST_NO_CACHE=1 node --test <file>`;
  `code-package-door` test 7 fails that way in a sandbox whose browser gets the OS
  sandbox, and its time still counts), write `file<TAB>seconds` lines, then `node tools/shard-tests.js --weights
  test/integration/shard-weights.json --bless TIMES.tsv`. Re-bless when the legs drift
  past ~1.2x of their mean. **Install what CI has before you time**, or a file whose
  tests skip here times at 0.2 s and its leg is overloaded in CI: the pinned marp-cli
  (`npm ci --prefix test/fixtures/marp-cli --ignore-scripts`, six `marp-*` files) and a
  .NET SDK (`apt-get install -y dotnet-sdk-8.0`, `office-conformance`). Check the
  timing log for `# skipped` lines above 0 before you bless; the 2026-11-17 re-bless
  caught seven files that way. A warm cache times a rendering file at a few seconds:
  `frame-identity-agrees` was blessed at 2.2 s (257 s cold), and on 2026-12-11 the leg it
  landed in hit its 25-minute cap in the merge queue. `test/unit/tools/integration-shard-weights.test.js`
  refuses a bless that puts any file over 100 s cold below half its cold time. The `ci` gate still sees one
  `needs.integration.result` for all four legs, and any red leg makes it `failure`.
- **`player-webkit`** — re-runs `test/integration/export/player-no-js.test.js` (the
  exported player with JavaScript off) in Playwright's WebKit, because iOS Quick Look
  opens exports with scripts off and Quick Look is WebKit. Runs only when `lib/export/**`
  or that test changes (the `player` filter; the merge queue reads its own diff), beside
  `integration`, and blocks. ~3.5 min: WebKit and its libraries install in ~50 s. Uses
  the docs workspace's pinned `@playwright/test`, so there is no second Playwright. Run
  it locally with `LATTICE_PLAYWRIGHT=$PWD/docs/node_modules/playwright node --test
  test/integration/export/player-no-js.test.js` after `npx playwright install --with-deps
  webkit` in `docs/`.
- **`ci`** — the single gate job (`if: always()`). **Set this as the only
  required status check** in branch protection: it passes when lint
  succeeds and the test tiers passed or were skipped, so the conditional
  jobs never leave a PR stuck on a pending required check. A skip counts
  only when the path filter made it: the gate fails unless `changes`
  succeeded, and in the merge queue it fails a `cancelled` tier, which
  there means a timeout rather than a superseded run
  (`engineering/gotchas/ci.md`).

Integration runs once because the emulator/Puppeteer pipeline
doesn't vary with Node version; matrix-testing the slow tier is paranoia,
not insurance. Only `integration` needs Chromium — `lint` and `unit` skip
the download (~150 MB) since neither renders.

**Every job carries a `timeout-minutes`.** GitHub's default is six hours and before
this only `studio-smoke` had a cap. `npm ci` on node 24 wedges: **four times in the
26 hours to 2026-09-02T14:21Z** — 75m58s, 42m23s (that one on #2028's merge-queue
run), 29m11s and 11m04s — every one of them `unit (node 24)`, every one ending
*cancelled* rather than finishing, against 16–19s for node 22 in those same runs. Six
hours is the exposure an uncancelled wedge would reach, not a bill the repo has paid.
Caps: `changes` 5 · `lint` 10 · `unit` 15 · `integration` 25 per leg (raised 25 -> 45 on
2026-10-05, cut to 25 with the four-way shard on 2026-10-09; `ci.yml` has both) · `golden-diff` 25 ·
`docs-build` 20 · `studio-smoke` 15 · `player-webkit` 12 · `ci` 5 (`docs-test`, added 2026-11-12, is 20). `studio-smoke` was raised to
20 on 2026-10-22 (#2822).

**When a job nears its cap, cut its time; do not raise the cap** (owner, 2026-11-12). By
2026-11-12 `studio-smoke` (19m34s passing) and `docs-build` (14.5-16 min, one run canceled at
20m07s) were both there. The cuts were: `studio-smoke` stopped recording a trace and a video per
test (`E2E_RECORD=off`; a third of its time); the docs Vitest suite moved out of `docs-build` into
its own required job, `docs-test`, beside it (owner's call, D1 A), on 4 workers instead of 3; both jobs dropped a root build step that repeated the one `npm ci` already runs
(the root `prepare` script builds the built-not-committed half); and the route-budget base build
runs `build:uncommitted` instead of the full build (the committed half is in the checkout, and
`lint`'s `build:check` holds it to its generators): the base measurement 70 s against 150 s. The
horizontal-overflow guard opens its four widths at once (106 s to 62 s, the same 40 states), and the
docs tests that slept on the real clock (lessons, caption-rhythm, reveal, deictic, live-controller:
185 s) run on a fake one. live-controller's harness shows the pattern for a test that mixes timers with
real async work: it counts in-flight WebCrypto calls and setImmediate tasks and moves the fake clock only
when none is pending, because a fake clock that outruns real work reorders events under load (a first
attempt without that wait failed 3 of 10 loaded runs). Running the route-budget base build in the background beside Vitest was tried and
reverted: free on a 4-core sandbox (+12 s), it slowed CI's Vitest from 8m41s to 11m36s, because
the runner's 4 vCPUs do not behave like 4 idle cores.

**A cap is a ceiling, not a detector — and it does not catch every wedge.** 15m on
`unit` catches three of those four; the 11m04s one finishes underneath it and still
holds a runner. The wedge itself is unfixed and untracked.

**Read the ratios, not the round number, and read the method with them.** The caps were
set at ~3x off an initial *two-run* reading; the 100-run pull in the `ci.yml` comment
block was a post-hoc check of that guess, which held everywhere except `studio-smoke`.
Cap-over-worst-observed spans **1.1x to 27x**. `studio-smoke` is the thinnest: its worst
run took 829s and *passed*, 501s of which was `npx playwright install --with-deps
chromium` — a browser download plus an apt system-dependency install, both unbounded
external fetches, against a median of 22s and a p90 of 35s over 176 samples. That left
71 seconds of headroom, not nine minutes. `golden-diff` is input-dependent rather than
slow-but-stable (p50 91s, p90 511s), since it rasterizes only the goldens a PR moved.
Three things the table's `n` column hides and the comment block spells out: skipped jobs
are dropped, cancelled jobs are counted at their truncated duration (which flatters every
percentile), and the window is ~13 hours. If a job outgrows its cap, raise the number and
say what the new measured duration is — don't delete the line.

## Platform suites (macOS, Windows and Android)

The per-PR CI is Linux only, so anything that depends on the operating system has no real-surface evidence there (HARD RULE #23). A
**platform suite** is a check that runs on a GitHub-hosted macOS or Windows runner (free on this public repo), chosen by the work.
One suite runs on Linux: `android-chrome-chooser` boots an Android emulator on `ubuntu-24.04`, the image that exposes KVM, and
drives Chrome on it through adb (`docs/scripts/android/`). Like every suite it runs on dispatch only
(about 6 Linux minutes a run, free here). `tools/check-ownership.js` admits `ubuntu-24.04` only for a suite whose `run`
is under `docs/scripts/android/`; a Linux check that needs no emulator belongs in `ci.yml`. A failure before its probe runs (no
AVD, no boot, no Chrome) writes the `no-session` mark, so triage reads it as infra and the nightly re-runs it once before alerting.
The registry is `.github/platform-suites.json`, the workflow is `.github/workflows/platform-suites.yml`, and the selection rule is
`tools/platform-suites-plan.js`. **Report-only**: the check is not required, and a red suite shows red.

- **When it runs: on dispatch only, since 2026-11-27.** The owner took the suites off the merge path and paused the nightly
  (the iOS Simulator and Windows suites were too flaky to run unattended), so `platform-suites.yml` has no `pull_request` and no
  `schedule` trigger; its header says how to undo that. Dispatch with `gh workflow run platform-suites.yml -f suites=export-confine`,
  or empty for all. A suite is **never a card-grade requirement**: `npm run evidence` lists the suites a diff reaches as an
  `optional` row, and without a green dispatched run a claim about a real macOS, Windows or iOS device stays UNVERIFIED (#23).
  The planner's pull-request rule is kept for that row and for the undo: a PR selects the suites whose `paths` match its diff
  (and all of them if the registry, planner or workflow changed), except a suite marked `"on_pull_request": false`. The iOS
  Simulator suites carry it (2026-10-29, `decisions/2026-10-29-ci-job-tiers.md`): 30-minute macOS jobs, often red on the
  simulator, gating nothing.
- **Add one:** an entry in the registry with `name`, `os`, `paths`, `run`, a `why` that names the OS-dependent behavior Linux cannot
  show, and `on_pull_request: false` if it should stay off pull requests if their trigger is ever re-added; then `npm run build:check` (`checkPlatformSuites`
  rejects a malformed entry, a `run` naming a deleted file, and an iOS Simulator suite that says `on_pull_request: true`).
  An iOS Simulator suite, one whose `run` calls `docs/scripts/ios-safari/run.sh`, is off pull requests by its command,
  with or without the flag, so a new one cannot land on PRs by forgetting it.
- **Use it as evidence:** link the run in the PR body under the claim it backs. The decision and its reasoning:
  `engineering/decisions/2026-10-18-platform-suites.md`.
- **Iterate on one with the warm harness** instead of dispatching again per round. A dispatch pays about 17 minutes
  before its first test on an iOS suite (queue wait, install, build, docs build); the harness pays that once. Open the PR,
  then dispatch `platform-suites.yml` on your branch with `harness=<PR number>` (and `harness_os=windows-2025` for
  Windows). When it replies **harness ready** on the PR, post commands as PR comments:
  `/harness suite <name> [KEY=value ...]`, `/harness sh` with a `bash` fenced block, `/harness rerun`,
  `/harness watch on|off`, `/harness status`, `/harness stop`; add `--no-build` to skip a rebuild. Each push to the branch
  is synced before the next job (a change to the iOS probes, `followups.d/` or `changelog.d/` alone skips the rebuild;
  anything else rebuilds), and with watch on (the default) a push re-runs the last job by itself, once. Results come back
  as PR comments. Only comments by the person who dispatched the run are executed, and never one that was edited: post a fresh comment instead of fixing a typo in place (the harness replies when it refuses an edited command). A suite's own inline variables (e.g.
  `DEVICES=iPhone` in its `run`) cannot be overridden; write the command out with `/harness sh`. It stops 90 minutes
  after it started (a running job is killed then), after 15 idle minutes, or on `/harness stop` once the current job ends;
  one harness runs at a time per OS (one macOS and one Windows may run together). When both serve the same PR, each runs every command and each reply starts with its OS; add `--on=macos-26` or `--on=windows-2025` to the first line to send a command to one. A second dispatch for the same OS waits, and a third replaces the waiting second without a word, so after dispatching, wait on the run's status (`tools/wait-for.sh`), not only on the ready comment. A reply names the commit it ran on, and the build's commit too when they differ (after `--no-build`); a job that moves HEAD or edits a tracked file is reported and undone before the next one. Logs and `platform-suite-artifacts/` upload
  as `harness-<os>` when it ends. Evidence for the card is still a real suite run: once the harness has it green, link that
  harness run (its reply comment and artifact) or dispatch the suite once more. Contract and threat model:
  `engineering/decisions/2026-11-17-platform-harness.md`; the loop is `tools/platform-harness.js`.
- **Not worth a suite:** the Windows git-hook rules (`tools/prepare.js` under cmd.exe). Every Windows leg's `npm ci` already runs
  `prepare`, and it passed on `windows-latest` (run 39197530212); running the hooks themselves would run the whole unit suite there.
- **Alert:** a scheduled or manual run that fails or is cancelled (a timeout reads as cancelled) opens, or comments on, a GitHub issue titled "Nightly platform suites failed" (the
  `alert` job in the workflow: failed jobs and the run link; a person closes it). Pull requests do not alert, since their check shows red.
  **No test ran is not a finding** (since 2026-11-04, D1 and D2 on #3034). `alert` sorts the failed jobs with
  `tools/platform-suites-triage.js`: a job GitHub gave no runner (no steps), and an iOS job whose `run.sh` wrote `no-session`,
  ran no test. When every failure is one of those, the first attempt files nothing and
  `.github/workflows/platform-suites-supervisor.yml` re-runs the failed jobs once; a failure on that re-run is filed. Any real
  failure is filed at once and never re-run. The hand-off is an `alert-held` artifact: the supervisor acts only on a held
  run, and files the alert itself whenever it does not start the re-run, so a held failure is never left unfiled. Dispatch with
  `simulate=no-session` to exercise the path: every iOS suite reports "no probe ran" without starting a simulator, and the
  alert is written to the run's summary instead of the issue.
- **One docs build:** the iOS suites that serve the docs site carry `"docs_site": true`. The workflow's `docs-site` job builds it
  once on Linux, and each of those jobs downloads it into `docs/dist/`, where `run.sh` finds `.prebuilt` and skips its own build
  (65–94 s a job). Run by hand, `run.sh` still builds it.
- **Runner images are pinned:** every `runs-on` and every registry `os` names an image (`ubuntu-24.04`, `macos-26`,
  `windows-2025`), never `-latest`; `checkRunnerPins` in `tools/check-ownership.js` fails the build on one. A `-latest` label moves
  when GitHub says so, and Dependabot does not bump runner labels, so moving to a newer image is its own PR
  (`followups.d/3034-p7-review-runner-image-pins.md`).
- **Windows:** `build-windows` runs the full `npm run build` on `windows-2025` and `export-confine-windows` runs the CLI confinement
  checks after it. Getting there took four fixes (repo-relative paths with `/`, Biome through node, batched file lists, Biome's
  backslash paths and JSON), all in `tools/check-ownership.js` and `tools/check-lint-coverage.js`. `dead-code-windows` runs the
  `dead-code` pre-push check there (knip through node, since Windows cannot spawn the `.bin` shim) and plants an unused file
  to prove it fails. `docs-scrollbars-windows` serves the docs site built on Linux (`E2E_PREBUILT=1`; the site does not
  build on Windows yet, `followups.d/3345-p3-docs-build-on-windows.md`) and runs `scrollbar-width.spec.ts` and
  `wheel-sideways.spec.ts` in Chromium and Firefox against Windows' classic scrollbars. It prints the measured bar widths to the
  log and writes them to the `platform-suite-docs-scrollbars-windows-windows-2025` artifact. Its Firefox test launches a HEADED
  Firefox on an UNSIZED page (`viewport: null`): Playwright's headless Firefox reports `scrollbar-width: none` for every element,
  and a sized page runs in Firefox's Responsive Design Mode, which draws overlay bars 0px wide whatever the prefs say (#3345). `wait-for.sh` is a macOS suite that
  installs coreutils first (a stock runner has perl, no `timeout`, `gtimeout` or `flock`).
- **Office files in Apple's importer:** `office-quicklook` (`tools/office-quicklook.mjs`, dispatch and nightly only) exports a deck
  as an editable PowerPoint and renders every slide through `qlmanage` on macOS, the same Office importer iPhone Preview uses (it
  ignores embedded fonts and drew grouped icon shapes as specks: `decisions/2026-11-01-icon-font.md` § 3.6). It also renders rewritten
  variants of the same file (icons ungrouped, icons in their own group), so one run compares ways of writing a slide. The PNGs land in
  the run's `platform-suite-office-quicklook-macos-26` artifact.
- **iOS Safari:** `ios-safari-studio-ipad` and `ios-safari-studio-iphone` (`docs/scripts/ios-safari/run.sh`, one device per job through
  `DEVICES`) are the one place CI reaches real Mobile Safari. Each builds and serves the docs, boots a fresh iPad or iPhone iOS Simulator, writes the remote-automation defaults inside it, reboots it,,
  launches Safari, and drives it through `safaridriver` (plain WebDriver over `fetch` in `run.mjs`; Playwright cannot drive iOS).
  The page-side check is `studio-probe.js`, the same assertions as `studio-preview-inert-payloads.spec.ts` plus a detector control
  that must fire. `ios-safari-photo-ipad` and `ios-safari-photo-iphone` run the same recipe with `PROBE=photo`: `photo-probe.js` checks that the photo verdict's
  Coach finding and editor warning agree word for word, that the Coach's fix lands without the preview leaving the slide, and
  that a finding leaves with its slide (engineering/decisions/2026-10-26-photo-contrast-coach.md). The two were one suite
  until it ran out of its 30 minutes on a slow runner (#2961); split, each runs only when its own code changes. Every iOS suite that runs both devices except `ios-safari-font-cache` (one job with a 40-minute limit, by design) now runs
  one device per job through `DEVICES` (studio, undo and player-charts first, then photo, jpeg, photo-memory and chat-storage on 2026-11-20, after 6 of their nightly jobs were cancelled at the 30-minute
  limit, 5 of them with no test failed), so a slow second boot cannot cost the first device's result. Each iOS
  suite's `paths` name its own probe plus the shared `run.sh` and `run.mjs` (and `show-editor.js` for the suites that load it), so a probe edit runs one suite, not all of them.
  On the iPhone, the Studio suite also runs `icon-grid-probe.js` (#2578): Menu → Search / commands → Insert an icon…, a pick
  from the source pane (the span lands at the caret) and one from the Preview pane (copied, with a toast), each pick a real
  WebDriver touch tap because the clipboard write needs a user gesture; `PROBE=icon-grid node scripts/ios-safari/probe.selftest.mjs`
  runs it on Playwright's WebKit first.
  The Studio probes reach the editor through one helper, `show-editor.js` (`latticeShowDeckEditor`, sent ahead of each probe):
  on a phone it taps the Markdown source pane every 2 s until the editor shows, because a tap before the Studio hydrates does
  nothing, and it never taps a button inside the inert pre-paint skeleton, whose look-alike buttons do nothing. Each probe used
  to tap once and wait 15 s, which timed out on and off on the simulator (#2911). The photo probe's first wait asks only that
  the Studio has rendered (a phone mounts the editor when its pane is shown); the undo probe sends WebKit's undo or redo
  command only once `queryCommandEnabled` says there is a step to take, as Edit → Undo is enabled for a person, since a
  command sent before the typed step reached WebKit's undo stack raised nothing; and `run.sh`'s last in-place session
  attempt relaunches Safari first, because a timed-out session leaves Safari paired with it and the next is refused. Where the Coach is a sheet over the editor, the probe closes
  it the way a person does: the phone's back button, or the sheet's own close button at iPad Safari's width (a synthetic
  Escape, the old way, was sometimes never honored in the iPad simulator; it is now the last resort). It needs Xcode 26: Xcode 27 replaced Simulator.app and safaridriver then finds no iOS session host. Screenshots
  and the result JSON upload as the run's `platform-suite-…` artifact. `node docs/scripts/ios-safari/probe.selftest.mjs` runs the same
  probe on Playwright WebKit against a local `preview:e2e`, to prove a probe change before spending a macOS job on it. With `HOLD=<regex>` it never answers matching requests (the service worker blocked), the failing arm for a stall report: `HOLD='/_astro/image-size-memo\.' ONLY=panes-probe.js SHAPES=iPad-Safari-width` must fail with the panes probe's `render gate image chunks`. A simulator
  runs on the Mac's hardware, so it is not a physical device.
  `ios-safari-jpeg-ipad` and `ios-safari-jpeg-iphone` run the same recipe with `PROBE=jpeg`: `jpeg-probe.js` encodes a slide-sized synthetic photograph and four
  committed screenshots with the shared JPEG encoder (`@laticent/lastra` `createJpegEncoder`) and with Safari's own `toBlob`, on a blank page
  (no docs build). It fails when Safari's bytes for the reference picture differ from Node's or our luma falls under
  38 dB; the step summary records both encoders' sizes and Safari's color sampling, which Linux cannot show.
  `ios-safari-photo-memory-ipad` and `ios-safari-photo-memory-iphone` run it with `PROBE=photo-memory` (no docs build): `photo-memory.mjs` writes ten 12MP photos with
  `sips` and shows them in ten small frames, first by their own addresses, then through the Studio's preview-sized copies
  (`preview-image-scale.ts`, #2998). Each arm runs on a site of its own (`127.0.0.1`, then `[::1]`), because WebKit picks a content
  process per site and a port is not part of the site. `vmmap --summary` reads each simulator WebKit process's physical footprint
  (`ps` RSS does not see a decoded photo), and an arm counts each process's growth only, because a plain sum nets out memory
  another process frees during the arm. The suite fails when the originals cost under 60 MB or the copies more than 60% of them;
  CI has read 86 to 117 MB against 17 to 34 MB. It was part of `ios-safari-studio` until it took that job to 27.6 of its 30
  minutes.
  `ios-safari-present-memory` runs it with `PROBE=present-memory` (#3148, D1 on that PR), on the iPhone alone:
  `present-memory.mjs` packs a `.lattice` with eighteen phone-photo-sized PNGs (24 MB; the owner's deck was 33 MB of `data:`
  text and reloaded the tab on a real iPhone), `present-memory-probe.js` hands it to the Studio's own "Import deck…" input,
  the page reloads so the deck comes back from the browser's store, and Present opens and steps six slides, each timed until
  the next slide's heading shows and the photo it points at decodes. The footprint is read as `ios-safari-photo-memory-*` reads it, before
  Present, after it opens and after the steps. A step whose photo does not decode, a reload, or more than
  `PRESENT_MEMORY_CAP_MB` (300) fails it; the times are reported and never judged (HARD RULE #32: the first run read a
  1,965 ms step that a 2 s limit would have passed by 35 ms). The production site runs as a second arm
  (`PRESENT_BASELINE_URL`, time-boxed to 6 minutes) that is reported and never judged: the before until #3148 deployed,
  the live site after it. The first run
  (2026-11-12) read 795 MB on `main` and 124 MB on #3148, with no reload on either.
  `ios-safari-present-landscape-ipad` and `-iphone` run it with `PROBE=present-landscape` (#3304), one device per job:
  an iPad Pro 13-inch and an iPhone, turned sideways. The deck is the same photos at `size: 4k`, each slide with a spoken note. Present opens upright, then
  `run.mjs` turns the simulator through Simulator.app (Device > Rotate Left, then Command-Left; `simctl` has no rotate
  verb). It fails when the page is not sideways, or the slide is not laid out on the canvas `lib/core/screen-canvas.mjs`
  picks for the host width the page measures, when the layout never holds after the turn, or the slide spans under 45%
  of the screen's width. It also fails when the 4K deck is not on HD (in the Playwright self-test Present's chrome left
  the 13-inch iPad's slide host 1,099 CSS px), on the present-memory failures, and, on the iPhone, when the caption on
  screen does not wrap to two lines, does not play over the slide in a band sized to the sentence, or Play and Pause
  change the slide's size. It also logs, never judges, Present's layout through the turn: in Playwright's WebKit the
  slide host was a box under 100 px (34 to 100 px) for up to about 0.9 s, until the orientation `change` event started
  the rotation hold; real Mobile Safari showed no such box on either device, going straight from the upright width to
  the sideways one with the hold on. First iOS run (2026-11-22, run 45043454498): the 13-inch iPad's slide host was
  1,077 CSS px (2,154 device px, HD) and Present added 97 MB; the iPhone's was 544 CSS px (HD), Present added 126 MB, and
  a three-line caption fit its band exactly (69 px). Self-test:
  `PROBE=present-landscape node docs/scripts/ios-safari/probe.selftest.mjs` (`NO_TURN=1` is its failing arm for the turn).
  `ios-safari-codec-support` runs it with `PROBE=codec-support` (no docs build, a blank page, the iPhone alone): the iOS arm
  of the narration codec bake-off. `codec-probe.js` decodes every file in `codec-fixtures/` (a 2 s Kokoro sentence as WAV,
  and the same in Opus/Ogg, Opus/WebM, Opus/MP4, Opus/CAF, AAC/MP4, AAC/ADTS, LAME MP3 with and without a gapless tag,
  FLAC and Vorbis) with `decodeAudioData` at 48 kHz, reports each one's added length, reads WebCodecs' `AudioEncoder` and
  `AudioDecoder` support, and round-trips the source through `AudioEncoder` and `AudioDecoder` (Opus 24 and 32 kbps,
  AAC 64). `codecs.mjs` fails it only on what the streaming design needs: Opus decodes from Ogg or WebM, with under 20 ms
  of lead-in, and round-trips through WebCodecs. Linux WebKit decodes with GStreamer, not Apple's stack, so only this
  run answers for an iPhone. `PROBE=codec-support node docs/scripts/ios-safari/probe.selftest.mjs` runs it in
  Playwright's Chromium, WebKit and Firefox.
  `ios-safari-present-narration` runs it with `PROBE=present-narration`, on the iPhone alone: the owner's iPhone reloaded
  the tab when Present played a 4K deck with narration and Guide on, and not with narration off (2026-11-17).
  `present-narration.mjs` builds a 30-slide `size: 4k` deck with an `@say{…}` note on every slide (about ten minutes of narration);
  `present-narration-probe.js` imports it, then, AFTER boot, installs a stand-in cloud voice: a selection, a stored key, and the
  speech call answered inside the page with silent WAV of the sentence's length. `NARRATION_VOICE=openrouter-gemini` (the
  default, the owner's: the reload happens with Gemini 3.1 Flash TTS through OpenRouter and not with Kokoro) is asked for
  `pcm` and answers headerless PCM, which the page wraps as a WAV `Blob` (`wavLike`); `openrouter`
  (Kokoro, WAV) and `gemini` (Gemini's own API, JSON with base64 WAV inside) cover the other cloud paths. After boot
  because boot checks a stored key with OpenRouter, and from the simulator that real call would reject a stand-in; no key
  is spent (HARD RULE #24). Present opens with Guide on; the probe presses Play (a WebDriver element click, then a touch tap, a mouse
  click and last a script click: on the simulator no WebDriver press reaches the page, run 44017516008 logged no events
  for any of them, so only the script click starts Present, and iOS then keeps audio SUSPENDED because it was no user
  gesture). So the probe walks the deck with Next every `NARRATION_STEP_S` (10), as a presenter would: each slide's
  narration is still requested, fetched and cached, which is the memory under test, though walking interrupts each
  reading so little is decoded. Voice on until Present reaches slide `NARRATION_TARGET_SLIDE` (15), judged on that work and
  never on how far a fixed time got it (`NARRATION_PLAY_S`, 600, is only a ceiling for a hung arm); a voice-off arm runs only when
  `NARRATION_SILENT_S` is set (reported, never judged); every 30 s it reads the slide, the audio state, the narration audio the page has
  decoded (a `decodeAudioData` wrapper; a `FinalizationRegistry` subtracts what the page lets go, but on the simulator it
  has never fired, so the number reads as all audio decoded), and the footprint.
  It fails when the voice arm stops before slide 15 or asks for under four sentences a slide, the page reloads, no audio was decoded or the decoded audio passes
  `NARRATION_AUDIO_CAP_MB` (40), the footprint reader reads under 50 MB before Present (it is not reading Safari), or the
  footprint grows past `NARRATION_MEMORY_CAP_MB` (300). `PROBE=present-narration node
  docs/scripts/ios-safari/probe.selftest.mjs` runs the steps in Playwright's WebKit at iPhone size (the voice arm walks to slide 15, with 300 s only a ceiling), walking the deck the same way. The first before/after pair
  (44025172449 without the 24 MB audio-cache cap, 44024954648 with it) peaked at +157 MB and +175 MB, but both runs likely held under 24 MB of clips,
  so the cap probably never fired in either; `docs/e2e/voice-cache-budget.spec.ts` is what shows the cap bounding the
  cache, in real engines with real Blobs. The owner's iPhone reload was Guide on a 4K deck (#3304), which the simulator
  cannot show because its audio never plays, so Guide never moves.
  `PROBE=present-memory [BASELINE_URL=<url>] node docs/scripts/ios-safari/probe.selftest.mjs` runs the same steps in
  Playwright's WebKit at iPhone size, without the footprint, so it proves the probe's steps, not the finding.
  `ios-safari-player-charts-ipad` and `ios-safari-player-charts-iphone` run it with `PROBE=player-charts` (#3259): chart
  detail cards in an EXPORTED HTML player, the only check that reaches them in Safari. `run.sh` exports
  `examples/chart-detail-reveal.md` and the checker's hostile deck (`player-charts-hostile.md`, an author `style` that once
  covered the whole player) with the real CLI and serves the two files; no docs build. `player-charts.mjs` holds the sequence
  and its checks, and `player-charts-probe.js` the page side: a WebDriver touch on a funnel band pins its card, which must sit in
  the top layer, inside the visible viewport and never under the finger, take touches, close on a second tap and on a tap
  elsewhere, and never turn the slide; in the hostile deck nothing the author styled may cover the player. A touch log records
  where each tap landed and which mark it hit, so a tap that missed and a card that did not open read differently.
  `PROBE=player-charts node docs/scripts/ios-safari/probe.selftest.mjs` runs the same sequence in Playwright's WebKit with its
  touchscreen, at iPad and iPhone size.
  `PROBE=gallery-memory` (#3441) opens and closes the Add slide gallery `GALLERY_CYCLES` times (default 6) with MR-3's
  steps (`docs/e2e/gallery-preview-metamorphic.spec.ts`): a stepped walk on the first open, so the preview pool reaches its
  high-water mark, then a flick and a close each cycle. `gallery-memory-probe.js` counts every preview document the page
  makes and every rewrite of a frame that already held one, and `run.mjs` reads the simulator's WebKit footprint after
  each close. The verdict is `gallery-memory.mjs` `galleryChecks`: after the first close, no rewrite and at most `SLACK`
  new documents. Memory is reported, never judged. Each tier in `GALLERY_TIERS` (default `lite,full`) is pinned with
  `?tier=`. It runs on the 13-inch iPad, an iPhone and Mac Safari at 1440×900, because the leak needs about a dozen tiles
  on screen and a phone shows three. `GALLERY_BASELINE_URL` adds reported arms on another site. It has no registry suite:
  run it on the warm harness, e.g. `PROBE=gallery-memory DEVICES=iPad,Mac bash docs/scripts/ios-safari/run.sh`.
  `PROBE=gallery-memory node docs/scripts/ios-safari/probe.selftest.mjs` runs the same steps in Playwright's WebKit at
  desktop, iPad and iPhone size. Its failing arm: rebuild with `main`'s `preview-pool.tsx` (before #3441) and run it again.
  LITE then rewrites 2, 3 and 6 kept frames in 3 reopens at 1440, 1180 and 1032 px, while the iPhone stays green
  with or without the fix.
  It also opens and closes the gallery three times at the TOP (`latticeGalleryShows`, MR-8's shape) and fails when a
  tile on screen still shows no slide 20 s after a reopen (check (e)). That is a real-device READING, not the gate: the
  blank-tile race needs the pool's pass to land while the phone sheet still slides, and Playwright's WebKit at full speed
  does not lose it, so (e) stays green locally with the fix taken out. MR-8 in `gallery-preview-metamorphic.spec.ts`
  holds the fix (red 3 of 3 without it).
  `ios-safari-font-cache` runs it with `PROBE=font-cache` (#3087, D2 A): does Safari read the Studio's warmed fonts
  (`studio-warm.ts`, 31 faces, about 2.7 MB) from its HTTP cache? `run.sh` serves the built site with
  `font-cache-server.mjs` instead of `preview:e2e`: GitHub Pages' `max-age=600` on every file, a 404 for `sw.js` (the
  worker would re-fetch the frame's requests itself and answer from Cache Storage, a separate question), and a log of every
  font request it answers. It serves two ports, one per arm, because a cache is keyed by origin and a simulator's Safari
  cache cannot be cleared between arms, and the arms differ in one thing: the warm port sends `max-age=600` on the font
  files, the control port `no-store`. On both, `font-cache-probe.js` waits until all 31 faces have been served, adds an
  emoji, a code block and `finish: sketch`, and counts every font request after the edit: none on the warm arm, some on
  the control arm, which proves the probe can see a miss. (A first cut told the frame's loads from the warm-up's fetches
  by `Sec-Fetch-Dest`; in Mobile Safari 26.5 neither arm saw a request marked `font`, so it proved nothing.)
  `run.mjs` seeds the Studio settings on the server's blank page (`/__probe/blank`), which fetches no font, and the probe
  fails the run if any face reached the server between the runner's first visit to the origin and the Studio's start. It
  used to seed on the landing page, whose slide previews fetch 8 faces at the iPad's 1032 px: on the warm port the Studio
  then read those from the cache, so the server saw 23 of 31 and the iPad's warm arm timed out (#3095). Counting them
  instead would let the warm arm pass on faces the Studio never warmed.
  `PROBE=font-cache node docs/scripts/ios-safari/probe.selftest.mjs`, with the server running, does the same on
  Playwright WebKit with a persistent profile: an ephemeral WebKit context keeps no disk cache across preview documents.
  It seeds on the same blank page first, as `run.mjs` does.
  `ios-safari-chat-storage-ipad` and `ios-safari-chat-storage-iphone` run it with `PROBE=chat-storage` (#3138), on dispatch only (`on_pull_request: false`; every suite is dispatch-only since 2026-11-27):
  `chat-storage-probe.js` plants two chat threads the way a build before #3138 saved them (`lattice-studio-chat-<deckId>`,
  one on the open deck, one on a deck never opened), `run.mjs` reloads the page for real, and the probe then waits up to a
  minute for the idle migration to empty localStorage of them and checks both arrive whole in IndexedDB
  (`lattice-studio-chats`). Last, it fills localStorage until Safari refuses, with Latin-1 and then non-Latin-1 text, and
  fails unless the allowance is within 3% of `local-quota.ts`' 5,242,272 characters and the non-Latin-1 one about half of it,
  the arithmetic the fill warning rests on. `PROBE=chat-storage node docs/scripts/ios-safari/probe.selftest.mjs` proves it on
  Playwright WebKit; against a build without the migration it fails on the move.
  `ios-safari-focus-sync` runs it with `PROBE=focus-sync` on an iPad Pro 13-inch alone (a phone is never wide enough for the
  Playground's two-pane layout, which starts above 820 px): `run.mjs` makes real WebDriver taps on editor lines (an element
  click; the harness found nothing else was needed) while `focus-sync-probe.js` keeps the page busy, and the suite fails when a tap
  moves the editor 2 px or more or leaves its slide uncentered. Two measured traps: a pane taller than the slide's offset cannot
  center slide 2 (it would need a negative scroll), so `lsTarget` waits until the preview's geometry has held still for 600 ms,
  then picks the first later slide whose line is on screen and which the preview can center (`lsCenterable`), and the tap loop
  picks again, with a log line, if the pane grows after that (in dispatch 43796904267 the iPad's frame was 1077 px at the
  taps, and slide 2 counts as centerable only at 891 px or less, so the pick was made before the frame reached its height and
  slide 2 failed every tap: `RESIZE_TO=1032x1376 VIEWPORT=1032x1000` on the selftest reproduces it); and a burner that never rests (work 150 ms every 100 ms) stalls iOS taps (`touchstart` arrives,
  `touchend` never does), so it works 150 ms and rests 75 ms (`FOCUS_SYNC_BURN_MS`, default 150). `node
  docs/scripts/ios-safari/focus-sync.selftest.mjs` runs the same loop on Playwright WebKit (`VIEWPORT=1032x1376` for the iPad
  Pro shape): on the code before `2937-p2` 37 of 40 taps move the editor, on the fix 0 of 40; without the burner both pass, and
  resting as long as it works catches only 1 to 5 of 40.
  **Start failures.** safaridriver sometimes cannot reach a fresh simulator ("The host application never became ready", "timed
  out while connecting to a Safari instance", "Booting Simulator.app"), and can die after such a timeout. Every iOS failure in
  `main`'s first three nightlies (2026-10-26 to 10-28) was one of these, on either device, before any probe code ran. `run.mjs`
  tries the session `SESSION_ATTEMPTS` times, 20 s apart, then exits **3** (no session, so no probe ran); it exits 3 at once
  when nothing answers on :4444. On exit 3, a boot failure, or a safaridriver that will not answer `/status`, `run.sh` gives the
  device one second start: a reboot, a fresh Safari and a fresh safaridriver. The first start makes 2 session attempts and the
  second 3. The second start runs only if another cycle of this device, plus every device still to come at the same cost,
  ends by `SUITE_DEADLINE` (1560 s of the script: the job's 30 minutes less about 3 before the Suite step and a minute's
  margin), so a restart never gets the job cancelled and its later devices lost. The Studio suite (a docs build, then an
  iPhone that took 12 minutes on one runner) usually has no room for the iPad's; jpeg and focus-sync do. A device refused
  its second start still gets the third session attempt `main` always made, in place. A probe failure (exit 1) is never
  retried. When every device that failed did so before any probe ran, `run.sh` exits 3 and writes
  `platform-suite-artifacts/no-session`, which hands the job to the supervisor above.
  **Every session request is bounded.** `run.mjs` gives each `POST /session` 150 s (`SESSION_TIMEOUT_MS`): safaridriver gives up
  on a simulator by itself after about 100–117 s, but on 2026-11-15 the attempt after such a timeout got no reply for 305 s,
  until Node's own headers timeout. A request past the bound exits 3. Between attempts `run.mjs` relaunches the simulator's
  Safari (2 s, then 18 s; `test/unit/tools/ios-safari-session.test.js` drives both against a fake safaridriver): a timed-out
  session leaves Safari paired with it, so the next attempt was refused ("already paired",
  2026-11-10) or hung (2026-11-15). The first attempt's own timeout is the simulator's: it hit 5 of the 11 nightlies from
  2026-11-05 to 11-15, on either device, after the same boot and launch steps as the runs it spared, so it stays bounded
  and retried rather than fixed here.

## Integration test cache

`test/helpers/render.js` hashes all renderer inputs and reuses
`.scratch/test-cache/emu-<hash>.pdf` when the hash matches.
Cold cache: 30s. Warm: 0.17s (170× speedup for re-runs against unchanged
inputs).

**Hash inputs** (any change invalidates):
- source `.md` content
- `lattice.js`
- `lattice.css` + every `themes/*.css`
- every `lib/*.js`
- `lib/plugins/mermaid/vendor/mermaid.min.js` (the Mermaid plugin's own copy, which the CLI bake draws with)
- `package-lock.json` (catches dependency upgrades)
- palette argument
- Node version

**Cache OFF when:**
- `CI=true` — CI must verify the real build, not the cache
- `LATTICE_TEST_NO_CACHE=1` — debug opt-out if cache seems stale

**Eviction:** `npm run clean:scratch` (14-day GC). Returned PDF paths
are owned by the cache; callers MUST NOT `unlinkSync` them.

## Waiting for a slow job

**Never hand-roll a wait.** Every wait goes through `tools/wait-for.sh`, and
**one job gets one waiter**.

The shape to never write again is the obvious one:

```bash
# WRONG — unbounded, anonymous, and it outlives everything.
until grep -q "done" build.log; do sleep 5; done   # in a background Bash call
```

It has no deadline and no identity, and both gaps have been paid for. One
session left **fifteen** of these resident — six of them waiting on the same
integration run, still polling after five hours. They multiply because a
condition that never matches produces no notification, so the next turn assumes
the wait was never started and spawns another with slightly different wording.

Idling costs nothing measurable (about 16 seconds of CPU over five hours). The
expense is the **late fire**: a waiter that finally matches hours later wakes the
session with an expired prompt cache, so the whole conversation re-enters at full
input price rather than the roughly 10% cache-read price — once per duplicate.
That is why the helper's deadline is capped under the cache TTL.

Two modes. Prefer the first:

```bash
# Run the job AND wait, as ONE background task. Its exit is the notification,
# so there is no second shell polling for it.
tools/wait-for.sh --job integration -- npm run test:integration

# Only when the job is already running elsewhere: poll a predicate, bounded.
tools/wait-for.sh --job docs-server --timeout 120 --until 'grep -q ready /tmp/astro.log'
```

Run it through the harness's `run_in_background` when you want to keep working;
the helper is what guarantees it ends. What it gives you:

- **A deadline on every wait.** Default 1800s, ceiling 3600s. Overrunning and
  taking the TERM exits 124; a job that ignores it and gets SIGKILLed exits 137,
  reported separately because a 137 is just as often an OOM as a timeout.
- **One waiter per job.** A second wait on a live job exits 2 and names the
  holder rather than adding a duplicate. `--force` replaces it and **stops the
  waiter it replaces** — otherwise both run to their own deadlines and both fire.
- **A signal stops it.** TERM or INT ends the wait promptly, kills the job, and
  releases the lock (exit 143 on TERM, 130 on INT). A wait you cannot cancel is
  the same defect as a wait that never ends.
- **One line of output, at the end.** In run mode the command's own output goes
  to `.scratch/waits/<job>.log`, and the tail is echoed on any failure.

The lock is **`flock`** — the kernel's, not ours. This is the fourth version of
it and the first correct one: `mkdir`, then an atomic hard link, then a reclaim
path guarded by pid liveness and age. Review defeated all three, six different
ways, always the same failure — two live waiters on one job. Each needed
compare-and-swap semantics that a create plus a separate remove cannot provide,
and every fix opened a new hole.

`flock -n` is atomic, and the kernel releases the lock when the holder dies —
SIGKILL, OOM, a reaped container, anything. So the whole class stops existing
rather than being handled: no stale-lock detection, no zombie check, no
pid-reuse hazard, no age backstop, no reclaim race, and no unlink on release, so
a lock cannot be deleted out from under whoever replaced it. The file's contents
are now purely informational — who to name in a refusal, who to signal on
`--force`. Every correctness decision belongs to the kernel.

Two practical notes. The lock lives under `.git/lattice-waits/`, **not**
`.scratch/` — that directory is documented as throwaway, and a `rm -rf .scratch`
or `git clean -fdx` during a live wait would let a second waiter create a fresh
inode and take the lock while the first still runs. Logs stay in `.scratch`,
where disposable things belong.

**On a box without `flock(1)`, it falls back to perl.** `flock(1)` is util-linux
and macOS does not ship it — but macOS *does* have the `flock(2)` syscall, and
perl's `flock` builtin is a thin wrapper over it, with perl present by default
there. So the fallback is the same kernel primitive reached another way, not a
weaker imitation: it refuses while held and is released by the kernel on
SIGKILL, both measured. The subtlety is that perl locks the open file
*description* bash holds on fd 9 (`>&=` duplicates the description, not just the
number), so the lock outlives the perl process and lasts as long as the waiter.
`WAIT_FOR_LOCK_IMPL` pins the choice, and the suite drives **both** paths — a
second code path nothing exercises is how this tool kept breaking.

**The deadline needs GNU `timeout(1)`, and macOS ships none** — so the perl lock
fallback alone does not make this run there. `gtimeout` (from `brew install
coreutils`) is used when the GNU one is absent, and if neither exists the wait
fails with exit 69 naming the dependency. Unguarded this lied twice: run mode
reported `failed with exit 127`, blaming your command for the tool's missing
dependency, and poll mode burned the whole deadline before blaming your
predicate.

**macOS itself remains UNVERIFIED** (HARD RULE #23): what is tested is the
mechanism the macOS path would use, on Linux. Nothing in reach can close that —
every runner the per-PR CI uses is Linux, and a Linux transcript
is not evidence about a Mac. It takes someone running the four checks on a real
Mac: `--job x -- true` exits 0; a second waiter on a live job exits 2; a
SIGKILLed holder frees the job; and without coreutils it exits 69 naming
gtimeout. If neither mechanism is present, the wait fails loudly with exit 69
rather than being folded into "already being waited on" — which is what a naive
non-zero check did, reporting a phantom holder forever.

One sharp edge worth knowing, since it cost a measured bug: **a flock lives on
an open file descriptor, and children inherit descriptors.** The job this tool
runs must therefore be started with `9>&-` to close the lock fd, or it keeps the
lock held after the waiter itself is killed — reintroducing precisely the stale
lock flock was adopted to delete.

**A second PreToolUse hook warns before a needless catch-up.**
`.claude/hooks/warn-needless-catchup.sh` fires when a Bash command is about to
rebase onto, merge, or pull `main`, or run a bare `git pull` on a branch that tracks
`origin/main`. It runs `tools/queue-precheck.sh --no-fetch` in the shell's starting
directory (the payload's `cwd`; a `cd` inside the command is not followed). If the branch merges cleanly with `main` on GitHub's terms, it says the
catch-up is not needed (HARD RULE #16).

- **It never blocks.**
- **It stays quiet** on a real conflict, on a branch already level with `main`, and
  on cleanup against the branch's own merge base.
- **It matches coarsely.** It reads only the payload's `command` field, segment by
  segment, so a command that only mentions such a rebase (in a commit message, say)
  can draw the warning too. It cannot see GitHub's "Update branch" button, so the
message names it. `engineering/decisions/2026-10-06-conflict-reduction.md` §2 records
why this warns instead of blocking.

**A hook nudges you if you forget.** `.claude/hooks/warn-unbounded-wait.sh` runs
on every Bash call, spots the loop shape above, and prints a one-line pointer at
this section. It **warns and never blocks** — the same call this repo made for
`check-commit-msg.sh` (a message may legitimately quote British text, and HARD
RULE #14 bars `--no-verify` as the escape) and for #29's deck policy, stated
outright as "we warn, we coach." A blocking matcher tuned on one example is a
permanent tax on every future session; a false positive here costs one ignorable
line.

It reads the raw payload rather than parsing out the command field, because it
runs on **every** Bash call and the numbers decide it: 1.8ms for the match
against 36ms to start node for an accurate parse. Twenty times the cost on every
call is not worth the precision, for a warning. Note what this means: a repo
gate could never have done this job at all — `check-ownership.js` walks the
filesystem, and these waits are tool calls that never become files.

**It also says nothing where the helper cannot run.** The nudge names one fix,
and `tools/wait-for.sh` refuses with exit 69 unless the box has both a
`timeout(1)` and `flock(1)`-or-perl — so on a stock macOS, which ships neither
`timeout` nor `flock(1)`, the coaching would point at a wall. The check is the
last thing the hook does and only on a match, so the fast path above is
unchanged. Both dependency classes are tested one at a time, against the real
hook with a controlled `PATH`, alongside a positive control that fires with
`gtimeout` + perl present — a Mac that has run `brew install coreutils`.

**A waiter waits.** Do not attach an action to a condition — a background shell
that runs `build:check` when some file appears will happily run it three hours
later against a tree that has moved on. Run the job, or wait for it; not both.


## Context cost — what a turn actually bills

Measured on a real session's own transcript (`~/.claude/projects/**/*.jsonl` records a
`usage` block per assistant message), not estimated.

**The charge tracks what ENTERS the conversation, not how long the session runs.**
Correlating the budget counter against real usage across 23 turns, the charge came to
roughly `0.7 x (new tokens + output tokens)`. The cached prefix — 150,087 tokens by turn
23, re-sent on every single turn — added almost nothing. Cache reads are close to free.
New context is not, and output bills at about the same weight as new context.

Two consequences, and they are the whole of the discipline:

1. **Every token you pull into context is paid once, at roughly full weight.** A read is
   not amortized away by caching. It is a purchase.
2. **A verbose tool is a purchase you did not choose.** `npm test` used to print 657,806
   tokens of TAP to report 256 lines' worth of facts.

### The numbers worth knowing

| | tokens | note |
|---|---:|---|
| Session baseline, before any work | 86,790 | tool schemas ~36,700 · `CLAUDE.md` ~13,400 · harness prompt ~7,400 · skill/agent/MCP listings ~5,900. Read off one session's `prompt_snapshot`; the parts sum to ~85% of the measured total, so treat them as a breakdown rather than an audit. |
| Subagent baseline | 30,074 | 35% of the main thread — it gets ~3k of tool schemas, not ~36,700. `CLAUDE.md` is 44% of it, so the router is paid again per agent. |
| `npm test`, TAP (the old default) | 657,806 | 70,172 lines of TAP bookkeeping; the other 256 are mostly runtime debug dumps, and only 8 are the counters that say whether it passed |
| `npm test`, dot reporter | 1,182 | 1,371 with one seeded failure — diff, stack and exit 1 intact |
| `npm run lint:deck -- examples/*.md` | 72,422 | 190 files — use `--json`, or one file |
| `npm run build` | 1,848 | |
| `npm run build:check` | 544 | |
| `npm run lint` | 34 | |
| `engineering/workflow.md`, whole | 29,507 | its §Pre-merge card alone is 1,204 |

### What to do about it

- **Read sections, not files.** `grep -n '^## ' <doc>` then `sed -n 'A,Bp'`. Ten documents
  reachable from `CLAUDE.md`'s routing table are 14k tokens or more — the largest being
  `dist/engineering/decisions.md` (the generated decision index, ~36k), `engineering/workflow.md` (29.5k) and
  `lib/base/base.docs.md` (21.6k), and that last is a HARD RULE #6 mandated read carrying no
  "don't open it whole" guidance anywhere. Don't work from a list of names; measure, or just
  open the section.
- **Delegate any read over ~10k tokens.** A subagent's context never enters yours — only
  its report does. Measured: a probe agent captured a 2.4 MB test log across 20 tool calls
  for 55,951 subagent tokens and handed back ~1,200. In-thread that is 657,806 tokens, and
  they stay for the rest of the session.
- **Batch independent tool calls into one message.** Each turn re-bills its own overhead;
  two greps in one message cost one turn's worth, not two.
- **Let `microcompact` run.** It drops stale tool results in place and is on by default.
  `DISABLE_MICROCOMPACT` turns it off, which you do not want. Full auto-compaction is a
  context-WINDOW tool rather than a budget one: under this billing the re-reads it saves
  were nearly free, while the summary it writes is not.
- **`/context`** prints the live breakdown when you want to know where a session went.
- **Cap thinking on routine turns — but expect little.** Thinking is output and bills
  like output. `MAX_THINKING_TOKENS` sets a ceiling, and it is a lever a human pulls for
  a session, never a default anyone inherits. Measured over 69 turns, thinking is **37% of
  output and about 6% of the bill** — new context outweighs output 4.5x, so deleting
  thinking entirely saves around a fifteenth of a session. A cap at 4,096 saves 0.14% of
  the bill; a cap at 512 saves 2.7% and truncates the nine turns that were reasoning
  hardest, because thinking concentrates rather than spreads (a third of turns emit none at
  all, and the `checker` subagent in that sample ran at 64.8% against roughly 32% for the
  two that were not reviewing). `effort` is the better instrument and already the policy
  (HARD RULE #27): it is per-agent, which one repo-wide number cannot be. Numbers, method
  and the priced options:
  `engineering/decisions/2026-09-22-thinking-is-a-third-of-output.md`.
- **Do not leave a big session idle past the prompt-cache TTL.** When the prefix expires,
  the next turn re-enters at full input price instead of the cached rate. It is the same
  reason `tools/wait-for.sh` bounds every wait under an hour (§Waiting for a slow job).

### Cold start

A fresh session's first job is to learn where things stand, and reading the process docs for it is
the costliest way to do that. Print the state instead: `npm run cc:boot` for the command center,
`npm run pickup -- <branch>` for a worker (#4058). `node tools/cold-start-eval.mjs` measures both
ways. `reading` gives each role's reading set; `transcript <jsonl>` gives the process docs a real
transcript read and its first action; `planted` checks that boot still catches a card on an old head,
a "tested" claim with no artifact and an expired approval.

Measured on 2026-12-12. Each figure names its commit; the eval transcripts are summarized, with
their `transcript` output, in a comment on #4062.

| | today's docs | boot path |
|---|---:|---:|
| command center's reading set (`reading`) | 61,342 at 49359d7 | 1,769 at this PR's head (role card + `cc:boot`) |
| worker's reading set | 17,505 at 49359d7 | 1,198 (`pickup` on #4013, 2026-12-11) |
| fresh agent as command center: API calls to its answer | 18 | 7 |
| its process-doc tokens read | 25,368 | 1,376, plus 471 of boot output |
| its context when it answered | 120,389 | 78,921 |
| planted claims caught | 3 of 3 | 3 of 3 |

The two agents got the same task and the same planted snapshot. One worked from a copy of main at
49359d7; the other from #4062 at 17a6181 with the test, the fixture and the eval tool removed. Both ran as
subagents, about 30k of which is the subagent's own baseline. The run from today's docs also followed
the one-command-center rule (another live session held the tag, so it stayed read-only). The boot path
missed it, so `cc:boot` now prints a ROLE line and puts that rule first. This PR's own role-card row
grows the same reading set to 61,482.

### Re-measuring

Counts come from `gpt-tokenizer/encoding/o200k_base`, already a dependency — the router
budget gate uses it:

```bash
node -e 'const{encode}=require("gpt-tokenizer/encoding/o200k_base");const fs=require("fs");
  console.log(encode(fs.readFileSync(process.argv[1],"utf8")).length)' <file>
```

For a command, capture stdout and stderr together and count the capture. Every figure here
moves with the tree, so quote the commit when you publish one.

**For a command**, capture stdout and stderr together and count the capture only AFTER the
command has exited. A figure read off a half-written capture is how #2298 published 477
where the real number was 1,182.

**For thinking**, none of the above works: the transcript stores a `thinking` block's
encrypted `signature` and an EMPTY `thinking` string, so there is no text to tokenize.
Measure the residual — billed `output_tokens` minus the output you CAN see — and read the
first three lines of the output before anything under them. Five traps are commented where
each bites; every one produced a plausible wrong number first, and three of them pointed the
same way, making the lever look cheaper than it is
(`engineering/decisions/2026-09-22-thinking-is-a-third-of-output.md` §2). Keep the file
inside the repo, or Node cannot resolve `gpt-tokenizer` — it resolves from the script's
directory, not the cwd.

```js
// node .scratch/thinking-share.cjs ~/.claude/projects/**/*.jsonl
const fs = require('node:fs');
const { encode } = require('gpt-tokenizer/encoding/o200k_base');
const tok = (t) => (t ? encode(t).length : 0);
const turns = [];
for (const file of process.argv.slice(2)) {
  const byId = new Map(); // TRAP 2: one API message is written as SEVERAL records, one
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) { // content block each,
    if (!line.trim()) continue;                                   // each repeating the
    let d; try { d = JSON.parse(line); } catch { continue; }       // WHOLE message usage.
    if (d.type !== 'assistant' || !d.message?.usage || !d.message.id) continue;
    if (!byId.has(d.message.id)) byId.set(d.message.id, { out: 0, vis: 0, think: 0, sig: 0 });
    const t = byId.get(d.message.id);
    // TRAP 3: a mid-stream record carries a PARTIAL output_tokens. Take the max, never the
    // first — the main thread writes the final count on every record and the subagent
    // transcripts do not, so reading the first understated two of them 2.4x and 17x.
    t.out = Math.max(t.out, d.message.usage.output_tokens ?? 0);
    for (const b of d.message.content ?? []) {
      if (b.type === 'text') t.vis += tok(b.text);
      else if (b.type === 'tool_use') t.vis += tok(JSON.stringify(b.input));
      // TRAP 1: b.thinking is ALWAYS ''. Tokenizing it answers "thinking is 0% of output",
      // which is a lever looking free rather than a lever being free.
      else if (b.type === 'thinking') { t.think += 1; t.sig += b.signature?.length ?? 0; }
    }
  }
  turns.push(...byId.values());
}
// TRAP 5: some turns record an output_tokens BELOW their own visible content — a 347-token
// tool call billed as 3. Taking the max does not repair those; they are not measurements.
const usable = turns.filter((t) => t.out - t.vis >= 0);
const noT = usable.filter((t) => !t.think);
const withT = usable.filter((t) => t.think);
const sum = (rs, f) => rs.reduce((a, t) => a + f(t), 0);
// TRAP 4: o200k counts ~70.5% of what the meter counts for the same content, so the gap is
// PROPORTIONAL, not constant. Subtracting the calibration's MEAN residual under-corrects
// large turns and over-corrects small ones — and thinking turns skew large. Fit instead.
const n = noT.length, mx = sum(noT, (t) => t.out) / n, my = sum(noT, (t) => t.vis) / n;
const cov = sum(noT, (t) => (t.out - mx) * (t.vis - my));
const b = cov / sum(noT, (t) => (t.out - mx) ** 2);
const A = my - b * mx;
const r0 = cov / (Math.sqrt(sum(noT, (t) => (t.out - mx) ** 2)) * Math.sqrt(sum(noT, (t) => (t.vis - my) ** 2)));
const est = (t) => Math.max(0, t.out - (t.vis - A) / b);
console.log(`calibration: visible = ${b.toFixed(4)} x out ${A.toFixed(1)}, r=${r0.toFixed(4)}, n=${n}`);
// THE SELF-CHECK. Over turns that did no thinking, the estimator must find ~nothing. This
// is the line that catches TRAP 4; the cross-check below does not (it is scale-invariant).
console.log(`leakage on calibration turns: ${Math.round(sum(noT, est))} (must be small)`);
console.log(`dropped ${turns.length - usable.length} of ${turns.length} turns as unusable`);
console.log(`thinking ${Math.round(sum(withT, est))} of ${sum(usable, (t) => t.out)} output tokens`);
// CROSS-CHECK: the signature is an encryption of the thinking, measured independently of
// output_tokens. It validates the SHAPE — that the residual tracks thinking and not turn
// size — and cannot set the level.
const p = withT.filter((t) => t.think === 1 && t.sig > 0);
const sx = sum(p, (t) => t.sig) / p.length, sy = sum(p, est) / p.length;
const rr = sum(p, (t) => (t.sig - sx) * (est(t) - sy)) /
  (Math.sqrt(sum(p, (t) => (t.sig - sx) ** 2)) * Math.sqrt(sum(p, (t) => (est(t) - sy) ** 2)));
console.log(`cross-check r = ${rr.toFixed(3)} over ${p.length} turns`);
```

## Editor setup

`jsconfig.json` gives VS Code / JetBrains / Neovim project-wide
IntelliSense and JSDoc resolution. `checkJs` is intentionally OFF —
enabling it surfaces ~33 DOM-narrowing errors in `lattice-runtime.js`
that would require `/** @type {HTMLElement} */` casts throughout; the
cast noise costs more readability than the type signal returns.

Recommended VS Code extensions:
- `biomejs.biome` — inline lint feedback from `biome.jsonc`
- `marp-team.marp-vscode` — preview `.md` decks

## Previewing the docs site (Astro) + screenshots

The docs site under `docs/` (Astro + Starlight) hosts the landing page, the
**Studio**, the **Playground**, and the component pages. **You can build, run, AND screenshot it in the cloud sandbox** — this
is the visual-verification path for any web-UI change. `npm run look -- <url>` captures it
(`engineering/visual-review.md` §Start here, which covers decks and PDFs too). Don't claim a web-UI change is
unverifiable here; run the site and look.

> Reviewing something *large* — every gallery, a whole-bucket audit, a
> responsive pass over many routes? Don't do it serially. Fan out parallel
> reviewer agents (one per deck/bucket/breakpoint), each running the tools
> below on its slice. See `engineering/visual-review.md`.

### The loop

```bash
# 1. ONE-TIME per sandbox: docs/ is a SEPARATE npm package, NOT a root
#    workspace, so the root `npm install` does not cover it.
cd docs && npm install

# 2. Serve with `npm run dev` — it runs the two sync steps (portal +
#    playground) THEN `astro dev`, and npm puts node_modules/.bin on PATH so
#    `astro` resolves. (Running `astro` BARE in a plain shell still fails — it
#    is not global; and the manual bin path SKIPS the sync steps, so the
#    preview can serve a stale bundle after a lib/ rebuild.) The site serves
#    at the ROOT base — pages live at http://127.0.0.1:4321/… (the old
#    /lattice project-page base is retired; see astro.config.mjs).
cd docs && npm run dev > /tmp/astro.log 2>&1 &
#   wait until /tmp/astro.log prints "ready". In the cloud sandbox a plain `&`
#   server can get reaped — prefer the harness's run_in_background to keep it up.
#   Under an AI agent, astro 7 detects the agent and DAEMONIZES itself: the log
#   ends at "Dev server running at …" (never "ready"), `npx astro dev logs`
#   shows the server output, and `npx astro dev stop` stops it. Set
#   ASTRO_DEV_BACKGROUND=1 to keep it in the foreground instead.
#   The Studio paints from the dev server: `src/plugins/vite-public-esm-dev.mjs`
#   lets the site's runtime `import()` of the engine staged under public/
#   through, which Vite otherwise refuses with a 500. The first load after a
#   cold dep cache reloads the page once while Vite optimizes dependencies.

# 3. Screenshot any route, then VIEW the PNG with the Read tool (renders
#    inline) or SendUserFile.
cd ..   # back to repo root (look uses the docs workspace's Playwright, tools/lib/capture-env.js)
npm run look -- http://127.0.0.1:4321/studio/      # 1440/820/390 × light/dark
node tools/screenshot.js http://127.0.0.1:4321/studio/ \
  .scratch/shots/studio.png --width 1440 --height 900   # one width, one file
```

Both run the design kit's capture script (`design/kit/src/review-screen/scripts/capture.mjs`) on
Playwright's Chromium, or `CHROME_PATH`. `npm run look` takes every width and mode at once and
passes capture's flags through; `tools/screenshot.js` writes one file at one width. Shared flags:
`--width`/`--height` (screenshot.js) or `--widths`/`--height` (look), `--full` (the whole page),
`--wait <css>` (wait for a selector — useful for the Studio's hydrated panels), `--delay <ms>`,
`--storage k=v`. Write PNGs under `.scratch/` (gitignored, 14-day GC).

### Routes

| Route | URL |
| --- | --- |
| Landing | `http://127.0.0.1:4321/` |
| Studio | `…/studio/` |
| Gift link landing (key in the fragment; build one with `lib/core/gift-link.mjs`) | `…/gift/#v1.…` |
| Playground | `…/playground/` |
| Components index | `…/components/` |
| Libraries hub / a demo / its Learn page | `…/libraries/` · `…/libraries/suono/` · `…/libraries/suono/learn/` |
| Plugins hub / a demo / its Learn page | `…/plugins/` · `…/plugins/math/` · `…/plugins/math/learn/` |

**The catalog (libraries + plugins).** Each library and author-facing plugin is one Markdown
file in `docs/src/content/catalog/<libraries|plugins>/<slug>.md`: its front matter feeds the
hub card and the demo's hero, its body is the Learn page, in a fixed teaching order
(`REQUIRED_SECTIONS` in `docs/src/lib/catalog.mjs`, held by `catalog.test.ts`). A plugin's
demo is generated from the file's `examples` (one slide each, through the live `Specimen`);
a library's demo is its own hand-built page under `docs/src/pages/libraries/<slug>/`, which
carries `<DemoBar>` and repeats the file's `promise` (the test checks it). A plugin's mark is not in the
catalog: it is the plugin manifest's `icon` (`lib/plugins/<name>/<name>.manifest.json`), drawn by
`lib/plugins/plugin-icon.mjs`; a library's mark is the `mark:` image its catalog file names. Adding one: write
the file, add the entry to `librariesNav` / `pluginsNav` in `nav.mjs` (same order — the nav
test checks), and, for a library, build its demo page.

The whole site chrome is ONE shared component — `docs/src/components/site/SiteHeader.astro`
(brand · nav · ⌘K command palette · theme controls), rendered by
every standalone route AND the Starlight docs zone (`Header.astro`). Nav links are the
single source of truth in `docs/src/lib/nav.mjs` (`appsNav` and `contentNav` inline;
`catalogNav` = the Libraries and Plugins hub links) — add a new top-level entry there. The interactive bits live in the
`NavActions.tsx` island (search/command palette via `CommandMenu.tsx`, the mobile Sheet).
The universal search is the ⌘K command palette: it navigates anywhere, switches theme,
and full-text-searches the docs via Starlight's Pagefind index (built site only — in
`npm run dev` the palette still navigates/themes, just without doc-text results).

### React StrictMode on the island roots

The Studio and Playground island roots hydrate through thin wrapper components —
`StudioIsland.tsx` / `PlaygroundIsland.tsx` — that mount the real shell inside
`<StrictMode>`. StrictMode must be an *ancestor* of the component whose effects
you want double-invoked, so wrapping at the island entry (not inside the shell's
own `return`) is what makes the shell's own top-level effects double-mount in dev.
That double-mount is the only automatic net for a missing-cleanup leak — an effect
that adds a listener / timer / subscription with no cleanup return — which no lint
rule catches (Biome's `useExhaustiveDependencies` checks the deps array, not the
cleanup). It's dev-only (StrictMode compiles to a pass-through in production
builds), so it ships on the island for free. When you add a new imperative island,
wrap it the same way and re-run the console probe — watch for errors thrown during
the mount → unmount → remount cycle, the tell for a cleanup gap.

### Screenshot matrix for the pane split (Playground + Studio)

The editor|preview split (`docs/src/components/ui/split.tsx`, decision
`2026-07-02-resizable-editor-preview-panes.md`) adds *stateful* layouts, so a
visual pass over either surface covers: default split, editor collapsed,
preview collapsed (in Studio: including the collapsed preview rail sitting
beside the closed Inspector rail — the dual-rail adjacency is a named review
state), at 1440/820/390, light + dark. **Pin or clear the storage keys**
(`lattice-docs-split-playground` / `lattice-docs-split-studio`, plus their
`-collapsed` sessionStorage twins) before every shot — a stray persisted ratio
shifts every pixel.

### Traps (full entries in `gotchas.md`)

- **`docs/` is a separate package** → its own `npm install`; the root
  install / SessionStart hook does not cover it.
- **Running `astro` BARE → `sh: astro: not found`** (it isn't global) → use
  `npm run dev` (npm adds `node_modules/.bin` to PATH and runs the sync steps
  first); the bare-binary path skips the sync and can serve a stale bundle.
- **`pkill -f astro` self-kills** the shell whose command line contains
  "astro" → stop the server by PID or by port (`fuser -k 4321/tcp`) instead.
- **A service worker from a prior `astro preview` can shadow `astro dev`**
  (same origin) → dev builds self-unregister on load; one reload clears it.

### What the docs site tells crawlers and agents

`docs/src/lib/discovery.mjs` is the one list of which pages are indexable, and it builds
`/robots.txt` and `/llms.txt`. The sitemap filters with the same list. Every route that writes
its own `<head>` includes `docs/src/components/site/PageMeta.astro` for its canonical link and
Open Graph card. A new `noindex` page goes in `NOINDEX_PREFIXES` too: `docs/scripts/check-discovery.mjs`
runs after `astro build` and fails when a page and the list disagree, or when a page is missing
its canonical link. The sitemap's `lastmod` is each page's last content commit
(`docs/src/lib/lastmod.mjs`); a shallow checkout omits it. `docs/scripts/md-twins.mjs` writes a
plain-Markdown copy of every article page at its path plus `.md` (a component page's copy is its
`.docs.md`), points each copy's site links at the other pages' copies, and fails the build on a
copy that leaks markup or still links an HTML page that has a copy.

**A published page never just disappears.** Search engines and bookmarks keep asking for a page
after it is gone, and get a 404: Search Console counted 14 on 2026-11-29, all retired layouts and
renamed libraries. `docs/src/lib/published-routes.txt` lists every indexable page the site has
published, and `check-discovery.mjs` fails the build when one is neither built nor forwarded.
- **You add a page:** the build fails until you run `npm run routes:record` in `docs/` after
  `npm run build`, then commit the ledger. It inserts each new route in sorted order.
- **You rename, retire or fold a page or a component:** add its old path to `MOVED_ROUTES` in
  `docs/src/lib/discovery.mjs`, pointing at the page that covers it now. Astro writes a redirect
  stub there. The build also fails when a redirect points at a page that was not built, or when a
  page source still builds a page at an old path: Astro would quietly serve the stub instead of
  the page. Never delete a ledger line to make the check pass.

**A component page carries its agent contract in plain HTML.** `robots.txt` keeps the `.md`
copies out of search, and a search-backed agent runs no script, so the page's static HTML is all
it reads. The capacity, density and venue budgets, each slot's written form and each variant's
slot change come from `agentContractFacts()` in `tools/build-component-docs.js`, the function that
writes them into `<name>.docs.md`. `check-discovery.mjs` fails the build when a component page's
visible text is missing any of them (`docs/scripts/component-contract.mjs`).

**A sentence that defines a directive names it without comment syntax too.** Indexers and AI tools
that strip HTML comments delete `<!-- @meta{NAME} -->` even from inline code, so a defining
sentence also writes the record as `@meta{NAME}`. The authoring guide, getting started and
the LFM spec intro do; `docs/scripts/directive-plain-words.test.mjs` strips their comments and fails
when a defining sentence loses the name. The agent kits have the same exposure (#3736).

**The agent pack lives at `/agents/`.** `docs/scripts/sync-portal.mjs` copies `dist/agent-kit/`
(built by `tools/build-agent-kit.mjs`) there verbatim, and `/llms.txt` sends agents to
`/agents/start.md` first, then `/agents/layouts.md`. `/llms-full.txt` joins the authoring contract into one
file for a tool that reads one URL (`docs/scripts/llms-full.mjs`, after `md-twins.mjs`); its parts
are `LLMS_FULL_PARTS` in `discovery.mjs`, with relative links made absolute outside code, and `check-discovery.mjs` fails a dead link or a part that is missing,
out of order or truncated, or a file over 200 KB. The same tree is mirrored to the `dist-kits` branch, so edit the kit's
generator, never the copies. The kit build fails on a link that leaves the kit, on Marp wording
outside `render/lattice-export-to-marp.md`, and on a `start.md` over 990 o200k tokens
(`START_TOKEN_MAX`: the owner's 1,500 on Claude's count, at the measured 1.51× ratio); `tools/agent-pack-eval.mjs`
(nightly) has a model write decks from `start.md` alone. Why: `engineering/decisions/2026-11-17-agent-pack.md`.
The design kit has its own on-demand eval, `tools/design-kit-eval.mjs`: does a model pick the right skill, and does
loading it raise a score that code checks (`2026-12-02-design-kit.md` §Measured: the skills on real models).
Every kit file that teaches the slide record also names it in plain words, so a reader that strips
HTML comments (a Markdown preview, a chat upload, a RAG loader) still sees `@meta{NAME}`:
`withPlainRecord` in the generator adds one line where a file names it only inside comments, as a
YAML comment in an example deck's front matter (a preview drops that, so each example deck also ships a
byte-identical `.txt` twin that a preview shows as written), and `test/unit/tools/agent-kit-plain-record.test.js`
fails a kit file, a `design/skills/` source or `AGENTS.md` that loses it (#3736).
The link-preview card is `docs/public/og/lattice.png`, drawn by `node tools/make-og-card.js`
(committed, like the PWA icons; re-run it after changing the lockup, the promise or the showcase
slides it uses).

`docs/scripts/csp.mjs` runs after every other step that rewrites HTML and gives every page a
strict, hash-based Content-Security-Policy, except the few it names in each build's output. **An inline script on
such a page is fine** (it is hashed at build); a script built at run time, an inline event handler
(`onerror=`), or a fetch to another origin is blocked, and `docs/e2e/site-csp.spec.ts` fails on it.
Slide previews are covered: the preview frames load their agents from a same-origin file
(`lib/core/frame-agents.mjs`), and the two sandboxes load through a same-origin shell
(`lib/packages/sandbox-shell.mjs`). The pages still without a policy, and how each closes:
`followups.d/3277-p1-csp-remaining-pages.md`. Why: `engineering/decisions/2026-11-17-site-discovery.md`.

### The docs site is an installable PWA (offline cache)

The site ships a web-app manifest (`docs/public/site.webmanifest`, icons
generated by `tools/make-pwa-icons.js`) and a **runtime-caching service
worker** (`docs/public/sw.js`): visited pages work offline (network-first
HTML, stale-while-revalidate assets, network-first for the Studio's component
catalog and modifier vocabulary so the add-slide gallery never searches the
previous deploy's catalog, PDFs/PPTX/zips never cached), unvisited
navigations fall back to `/offline/` (`docs/public/offline/index.html`). The head tags +
registration live in ONE component — `docs/src/components/site/PwaHead.astro` —
included by `<ResourceHints>` (standalone routes) and the `ThemeProvider`
override (Starlight docs zone). The worker registers on **production builds
only** and self-unregisters in dev; Playwright blocks it globally except
`e2e/pwa.spec.ts`. Rationale + strategy table:
`engineering/decisions/2026-07-02-docs-pwa.md`; the dev-shadowing trap:
`gotchas.md` § Docs site.

**The installed app is the Studio**: the manifest launches `/studio/` under
the name "Lattice Studio" (scope stays site-wide so docs open inside the app
window), tapping the icon focuses a running Studio rather than opening a
second copy, and the icon carries New deck / Docs shortcuts.
Install is offered in-app (Workspace → General → Install the app;
`install-app.ts` + the `beforeinstallprompt` capture in `PwaHead.astro`).
Identity rationale: `engineering/decisions/2026-07-03-pwa-studio-identity.md`.

### Docs-site quality gates (responsive + web-perf)

The docs gates split by **gate species**: a deterministic check (layout width,
a property of the code) stays per-PR; the runner-coupled web-perf budget moved
to a nightly relative-regression watch (see
`engineering/decisions/2026-06-15-docs-perf-gating-policy.md`). All runnable
locally from `docs/`:

- **`npm run check:overflow`** (`docs/scripts/check-overflow.mjs`) — per-PR
  (runs in `ci.yml` `docs-build`, advisory via `continue-on-error`). A horizontal-overflow
  guard: loads every converted surface at **390 / 700 / 820 / 1440**
  (mobile / tablet-floor / tablet / desktop), exercises the interaction states (drawer/pane
  switches, overlay opens), and fails if any page is wider than its viewport (a
  pannable page breaks on touch). Needs a built `dist/` + `CHROME_PATH`.
  It measures **three different things**, and a case opts into the last two by name —
  reach for the right one, because they do not substitute for each other:

  | Measurement | Case key | Catches |
  | --- | --- | --- |
  | page `scrollWidth > clientWidth` | (always) | the page pans on touch |
  | element `scrollWidth > clientWidth` | `noSelfOverflow` | a row that fits the page but not itself, so the controls at its end are off-screen (#1381) |
  | child rects vs. the parent's **padding box** | `noChildSpill` | a box shrunk past its own non-shrinking children, which now paint outside it (#1417) |

  The third exists because the first two are blind to it. A flex item with `min-width: 0`
  may shrink below the intrinsic width of its `shrink-0` children; nothing about that grows
  any ancestor's `scrollWidth`, and `scrollWidth` on the offender itself under-reports too
  (an `overflow: visible` box omits its end padding, so 11px of real spill read as 1px).
  Any element engineered to *absorb* a row's pressure — the Studio deck pill is the
  canonical one — needs `noChildSpill`, precisely because keeping `scrollWidth` quiet is its
  job. A selector matching nothing is reported as a MISS under every one of the three, never
  as silence.
- **`npm run perf`** (= `perf:collect` to `.perf/local` + a report) — measures
  the current site, median-of-3 desktop (`lighthouserc.cjs`) + median-of-5 mobile
  (`lighthouserc.mobile.cjs`), and prints the numbers. **Report-only locally**
  (no base to diff against). The actual gate is the nightly:
  `.github/workflows/perf-nightly.yml` builds + measures `main@HEAD` vs the
  ~24h-ago commit back-to-back on one runner and diffs the medians
  (`scripts/perf-regression.mjs`) — a **relative** budget, not absolute
  thresholds (which rotted + flapped — issue #327). On a regression it opens a
  `[perf-nightly]` tracking issue. Tolerances live in `perf-regression.mjs`.
  **Speed numbers from before and after 2026-11-22 do not compare.** That day lhci
  0.15 → 0.16 (Lighthouse 12.6 → 13.6) landed through #3201 (`fe71a9956`), and Lighthouse 13
  measures the same build differently: TBT is 30–110% higher on the script-heavy pages
  (`/playground/`, `/studio/`, mobile `/`) and LCP is lower where the largest paint is text
  (`/components/` mobile 4.6 s → 1.4 s). Accessibility, SEO, CLS and the report files did not
  change. Best practices rose 3 points on one row (mobile `/studio/`) because Lighthouse 13
  dropped its `font-size` audit. A night's verdict is still sound, since both arms run the
  head's lhci; a trend line across the date is not. The table is in
  `decisions/2026-11-22-lighthouse-13-measurement-shift.md`.
- **BYTES are NOT gated by that nightly — they are gated per-PR.**
  `docs/scripts/check-route-budget.mjs` reads gzipped `/_astro/*.js` and the HTML
  document off the built `dist/`, compares them to `docs/route-budget.json`, and
  BLOCKS the merge (it runs at the end of the docs `build`, which `docs-build` runs
  in CI). It covers all five routes the nightly measures. The nightly used to carry a
  `script-size` metric too; it summed Lighthouse *network* records, so it measured what
  happened to load during a visit rather than what the build produced, and it filed
  false regressions nightly for weeks — deleted 2026-09-05
  (`decisions/2026-09-02-alarm-channel-saturation.md`). Read the split as: the nightly
  watches what only a browser can see (LCP, CLS, TBT, score), the ledger watches bytes.
  Do not add a bytes metric back to `perf-regression.mjs`; add a route to the ledger.
  **Each route has a soft target and a ceiling.** Past the ceiling the build fails.
  A PR may add up to 2KB of eager JS per route over `main` while the route stays at or
  under soft; every byte above soft is declared in the PR's own
  `docs/route-budget.d/<slug>.md` (`studio: +N` plus why). CI measures the growth by
  building the base (`docs/scripts/measure-route-base.sh`, about a minute); a local
  `check:route-budget` reports it as not checked. Numbers move only through
  `npm run route-budget:rebaseline` in its own PR, and raising one needs the owner's OK
  (`decisions/2026-09-29-route-budget-soft-hard.md`). `--metric` and `--route` narrow a reset
  to the metrics and routes the OK covers, so an OK for one route moves no other route that
  also sits above its soft target.

These live in `docs/package.json` (a separate package), so they are **not** in
the root capability index that `tools/build-capabilities.js` generates.

### Studio e2e suite (Playwright) — and running it in the sandbox

The Studio's real-browser e2e suite (`docs/e2e/*.spec.ts`, driven by
`docs/playwright.config.ts`) is **nightly, off the per-PR gate**
(`studio-e2e-nightly.yml`) — deliberately, per
`engineering/decisions/2026-06-28-experience-gating-playwright.md`. The two
sandbox specs, `code-packages.spec.ts` and `web-images.spec.ts`, also run in that workflow's own
`security` job, on Chromium, Gecko and WebKit with no retries: the whole suite overran its
45-minute step on most nights, and a leak must not wait on a suite that never reaches it. `player-host-parity.spec.ts` has its own
`player-parity` job for the same reason (Chromium only, about 2 minutes of tests).
`filo-live.spec.ts` runs in Firefox only in the `firefox-webrtc` job, inside Playwright's
container image (`mcr.microsoft.com/playwright:v<pin>-noble`): on the bare GitHub runner Firefox
finds no network address for WebRTC, and the spec skips Firefox on CI unless
`FILO_FIREFOX_WEBRTC` is set (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md). Bump the image tag with the Playwright pin. That
asymmetry is a footgun: a change to shared Studio chrome can pass every
PR-gating tier (unit/build/lint) while silently breaking specs that only the
nightly runs (the #780 drift; `2026-07-06-e2e-chrome-selector-contract.md`). So
**run the real specs when you touch Studio chrome** — the sandbox can, contrary
to the old assumption:

```
cd docs
npm ci                       # docs is a SEPARATE package; root install misses it
npm run build:e2e            # astro build (+ portal/playground sync) → dist/
npm run preview:e2e &        # astro preview on :4321 (playwright reuses it locally)
npm run test:e2e             # full suite, all three projects
npm run test:e2e:smoke       # the @smoke chrome subset only (desktop, ~20s)
npm run test:e2e -- e2e/inspector.spec.ts --project=desktop   # one spec
npx playwright test --project=desktop --grep @perf             # preview render-path perf
```

**Every project runs in the sandbox, WebKit and Firefox included.** Only Chromium is baked into
the image, so the suite's `globalSetup` (`docs/scripts/e2e-ensure-browsers.mjs`) installs WebKit
and Firefox the first time a selected project needs one: about 30 seconds, once per sandbox.
If the install fails, the run fails with the command to fix it. **A missing browser is never a
reason a test did not run**, and "WebKit is not installed here" is not a result to report: run
the suite, and the browser installs itself. To run a spec on CI's runners instead, start the
nightly by hand on your branch with its `spec` input (Actions → Studio E2E nightly → Run
workflow, or `workflow_dispatch` with `spec: e2e/<name>.spec.ts`). It runs only those specs,
across every project, and files nothing on the rolling issue (only a scheduled or unfiltered
run on `main` does).

**The nightly's twelve `e2e` legs (eight until 2026-12-04, owner's pick) are dealt by measured time, not by Playwright's `--shard`.**
`--shard=K/N` cuts the test list into equal counts in project order, so every WebKit and Gecko
test landed in the last legs (2026-11-16: legs 7 and 8 at 38.7 and 43.9 min against the
45-minute step, leg 1 at 22.1). Each leg sets `E2E_SHARD=K/12` instead, and
`playwright.config.ts` gives every project the spec files it runs in that leg
(`docs/e2e/shard-plan.mjs`). The unit is one (project, spec file) pair. A pair with a weight in
`docs/e2e/shard-weights.json` (seconds) is dealt longest-first by `tools/shard-tests.js`'s
`plan()`, the balancer the unit and integration legs use, **one project at a time, into the
legs' running totals** (`plan()`'s `seed`), lightest project first. Dealing per project keeps
each big engine even: on the committed weights desktop, gecko, webkit-tablet and webkit-phone
each sit within 0.1 min per leg, and a small project with one big pair (compose-default's 6-minute
`lessons`) lands early, with the big engines' many small pairs filling around it. It matters
because an engine's speed moves from night to night: on 2026-11-17 webkit-tablet ran about 30%
over its weights, and one plan over all pairs had put 1.7 min of webkit-tablet in one leg and 6.4
in another. Replays of five nights' measured seconds read 1.01-1.03x the mean, but treat that as
optimistic: **heavy specs that share a leg slow each other** (about +55% on 2026-11-17), so a
plan's own run measures worse than a replay predicts. A pair with no weight goes to the leg a
hash of its name picks, so a new spec spreads out rather than piling into one leg. Every pair
lands in exactly one leg: check with `E2E_SHARD=K/12 npx playwright test --list` for each K, whose
union is the unsharded `--list` with no duplicates. Unset, nothing changes, so a laptop and the
per-PR jobs run as before.

**Re-bless the weights** when the legs drift past about 1.5x their mean. Download
`studio-e2e-text-1` to `-12` from three or more recent **scheduled** runs (a dispatch can run a
subset, and its pairs would read as cheap), unzip each into `r<run id>-<K>/`, then run
`node scripts/e2e-shard-bless.mjs <dir>` from `docs/`. It prints each run's measured legs and the
plan the new weights would give (test seconds over 2 workers), and `--write` rewrites the weights.

**`@perf` — the preview render-path measurement** (`e2e/studio-preview-perf.spec.ts`). Reports
raw per-render RENDER / FRAME / TOTAL for the two interactions that drive a preview render —
slide NAVIGATION and TYPING — at 4× CPU, over both a prose deck and 40 gallery slides, because
the cost axis is **content, not slide count**. It prints numbers rather than asserting
thresholds (a wall-clock assertion would be a flaky gate), and it is in **no project's grep**, so
it never runs on the PR path — invoke it deliberately with the command above. Use it for any
claim about preview cost: `scripts/frame-bench.mjs` drives an edit by focusing `.cm-content` and
typing, which does **nothing** in the shipped default posture where the editor is off-screen, so
it silently reports no warm samples at all. This spec reuses `studio-fixture`, which already
handles that (`gotoStudio` seeds `posture: 'craft'`; `getByLabel('Deck source')` fails loudly on a
hidden element; `setEditorContent` uses `insertText` so a multi-line deck's `---` separators
survive the editor's markdown auto-continuation). It also asserts that typing produced renders,
because a caret outside the shown slide records **zero** samples on a preview that renders only
the shown slide — which reads as "free" rather than as a broken harness.

**`@a11y` — the WCAG rule set over the website** (`e2e/axe-site.spec.ts`). axe-core over 12
routes at **all three widths** in **both color modes**, plus the site menu open. Routed to
`desktop`/`tablet`/`mobile`, so it DOES run on the nightly path — and the two extra axes are
load-bearing rather than thorough-for-its-own-sake: every `scrollable-region-focusable` finding
on this site exists only at 390px, and three defects lived behind a closed menu. It reuses the
repo's own `axe-core` (no `@axe-core/playwright`) and promotes axe's `equalRatio` *incomplete*
to a failure, because an exact 1:1 — ink identical to its ground, i.e. an invisible label — is
filed as `incomplete`, not as a violation. Budget zero, two adjudicated exceptions, and a
self-check that plants defects and requires them to be caught. Run one width with
`npx playwright test axe-site --project=mobile`. Rationale and the still-open list:
`engineering/decisions/2026-08-19-website-accessibility-gate.md`.

**The Live panel against fixtures** (`e2e/live-panel.spec.ts`, harness in `e2e/live-panel-harness/`).
The Studio mounts `LivePanel` only inside a live session, which needs a relay and a second browser.
The panel is pure over `LiveView` + `LiveActions` (`live-model.ts`), so the harness mounts the REAL
component with a fixture view and records every action it calls; the spec bundles it with the site's
own Tailwind plugin and the palette tokens at test time (never committed, HARD RULE #2), so what it
renders is what the Studio renders. It covers what a person sees and can do in the panel, at 1440
and 390 px, and on real WebKit at iPhone 15 Pro size (`@webkit-phone`): the call row (join, mute, leave), the leave and end confirmations (they act once), the
person menu staying on screen, the narrowest docked column, and an axe scan of the panel and the
person menu in both color modes. Run it with `npx playwright test e2e/live-panel.spec.ts` from
`docs/`; it needs no relay and no WebRTC, and runs in seconds. The transport (knock, admit, edit
sync, regency, real calls) is covered by `tools/live-session-check.mjs` today, on demand, and later
by two-browser specs against a local relay (nightly only). Two things the axe helper does on
purpose, both measured: a scan with a Radix menu open drops only `aria-hidden-focus` (the menu marks
the page behind it `aria-hidden` and traps focus, and `assertFocusTrapped` proves the trap in the
same test), and the scan reads the resting state with the pointer moved away, because a hovered row
has its own lower contrast, which is a recorded follow-up (filed in followups.d/ with this PR).

**Note the distinct-tool boundary.** `tools/check-shadcn-bridge-contrast.js` grades the token
MATH of the shadcn bridge and `tools/contrast-audit.js` grades the theme token pairs; neither can
see which CSS rule wins. The 1:1 nav label that motivated the `@a11y` gate passed both. Token
gates and a rendered-DOM scan are complements, not alternatives.

The pinned Chromium (build 1194 ↔ `@playwright/test` 1.56.1) belongs at
`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. Some sandbox images ship a different build
there instead (seen 2026-10-27 and again 2026-11-06: only 1243). The suite's `globalSetup`
(`docs/scripts/e2e-ensure-browsers.mjs`) now installs the pinned build beside it when it is
missing (about 20 s), with the docs package's own CLI; it used to refuse and stop the run with
"fix PLAYWRIGHT_BROWSERS_PATH", so every project failed before its first test. By hand, for a
tool outside the suite, use the same CLI, never a bare `npx playwright`, which can fetch another
version: `cd docs && node node_modules/playwright/cli.js install chromium`. `CHROME_PATH` is the
*Puppeteer* cache and is irrelevant to Playwright.

**The `@visual` snapshot bless DOES run here** (corrected 2026-09-01). This
section used to say it "genuinely can't run here (runner-specific AA)" and
stayed "nightly/UNVERIFIED locally per HARD RULE #23". The stated *cause* was
right; the conclusion did not follow. #1426 measured it: CI's own rendered PNGs,
range-fetched out of the nightly's 3.6 GB artifact and diffed against the
sandbox's renders of the same commit, differ by 2,627 px (desktop), 1,078
(tablet) and 765 (mobile) — ratios 0.0011–0.0023, **4–9x inside** the
`maxDiffPixelRatio: 0.01` the config already carries, and confined to a single
text run's subpixel fringing rather than spread across the image.

So the sandbox and CI do **not** render identically, and a baseline blessed here
still passes there. The margin is what makes a sandbox bless valid, not
identity — and the margin scales with how much small text the shot contains, so
a Studio change that puts much more small type on screen eats into it. Watch it
rather than assuming it.

**What that margin is for the CURRENT baselines is still unmeasured, and the
reason is worth knowing** (2026-09-02). #1426's 0.0011-0.0023 were measured on the
images #2028 replaced, so they do not carry over. Two halves, one of them now a
number:

- **Sandbox vs. the committed baseline: exactly zero.** Re-rendered here and
  compared at `maxDiffPixels: 0` **and `threshold: 0`** — no per-pixel tolerance at
  all — all three viewports are pixel-identical. So these baselines are sandbox
  renders, and the whole `maxDiffPixelRatio: 0.01` is available to absorb the
  sandbox-to-CI divergence rather than partly spent before CI sees them.
- **CI vs. the committed baseline: not obtainable from a green run.** A PASSING
  `toHaveScreenshot` writes no actual, expected or diff PNG, and the nightly
  uploads only `playwright-report/**` + `test-results/**` — whose traces carry
  lossy JPEG screencast frames, not the lossless comparison image. #1426's
  range-fetch worked because there were actuals to fetch; on green baselines there
  are none. Getting the number needs a run deliberately instrumented to FAIL
  (tolerance pinned to 0, so the comparator reports the true pixel count), and every
  route to one costs something outside the change. **`studio-e2e-nightly.yml`** is the
  only CI workflow that runs these specs, and its issue step has no event guard, so a
  `workflow_dispatch` posts to the rolling issue #1705 like a scheduled failure would.
  **`ci.yml` cannot be used as-is**: its one Playwright step is `test:e2e:smoke`
  (`--project=desktop --grep @smoke`), and `@visual` is neither `@smoke` nor
  desktop-only — so reaching it there takes a job edit, not just a push, and the
  instrumented run reds a live PR either way. Neither is a thing to fire off in
  passing — ask first.

**The shot's subject is a fixture, not the seeded deck** (2026-09-02). It used
to be `DECKS[0]`, whose editor pane fills a third of the frame — so the welcome
deck's copy was baked into all three PNGs, and one line of that copy is the live
catalog count (then `61 components / 14 themes`), held current by
`test/unit/playground/welcome-deck-counts.test.js`. Adding a component therefore
turned three baselines red in a PR that never touched the Studio, and the only
available answer was a re-bless — the one thing this section tells you not to do
casually. `docs/e2e/visual-fixture.ts` now supplies a seven-slide deck carrying
no number the repo tracks. **Editing that file means re-blessing**, which is the
point: the re-bless is now a deliberate act, not a side effect. The spec asserts
the fixture's slide count against the slide rail before shooting — seed the deck
without JSON-encoding the source and the store silently boots the one-slide
blank starter, which is a starter deck photographed as a baseline.

**The PDF-export journeys DO run here** (corrected 2026-08-10). This section used
to say they need a Google-Fonts CDN the sandbox blocks; `journeys/author-export`
and `journeys/chart-export` were driven green repeatedly against the real Share
sheet during #1552, download artifact and all. Don't skip them on the old advice.

**A DEPLOYED page IS reachable from here — through a loopback reverse proxy.** The
sandbox gives *Node* an agent proxy (`HTTPS_PROXY`) and Chromium does not inherit it,
so `page.goto('https://…')` on any external host fails while `fetch()` in the same
repo succeeds. The failure mode varies by session — measured as `ERR_CONNECTION_RESET`
here, and as an `SSL_CONNECT net_error -101` on the tunnelled handshake (with no
certificate error anywhere in the net log, while `openssl` through the identical proxy
completed TLS 1.3 with `Verification: OK`) during #1776. The conclusion is the same
either way, and it is NOT "the deployed preview cannot be checked": put Node in the
middle. It fetches, Chromium only ever speaks to `127.0.0.1`, and what renders is the
real deployed bytes rather than a local rebuild of them — which is the whole point,
since a local build is exactly the thing a deployed-preview check is not allowed to
substitute (HARD RULE #23).

```js
// Run from docs/ (playwright lives there). Verified against a real deployed page.
import http from 'node:http';
import { chromium } from 'playwright';
const origin = new URL(process.argv[2]).origin;
const server = http.createServer(async (req, res) => {
  const up = await fetch(new URL(req.url, origin), { redirect: 'follow' });
  res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/octet-stream' });
  res.end(Buffer.from(await up.arrayBuffer()));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
```

Same-origin subresources ride along (the handler rewrites nothing — it forwards the
path). CROSS-origin ones do not, so a page that pulls a font or script from another
host renders without it; widen the handler to proxy those origins too before reading
anything into a missing asset. PR #1776's body claims the deployed Cloudflare preview
was UNVERIFIED because "Chromium cannot reach any external host through the agent
proxy" — that is false and this is what it should have said; the correction is on that
PR as comment 5387941880.

**WebKit and Firefox install themselves.** Only Chromium is baked in
(`/opt/pw-browsers`, and not always the pinned build: see above). The `@webkit-phone`, `@webkit-tablet` and `gecko` projects
need WebKit or Firefox, and the suite's `globalSetup` installs whichever is missing after the
site build and before the first test (UI mode selects every project, so it installs both) (`npx playwright install-deps` then `install`, into `PLAYWRIGHT_BROWSERS_PATH`; it
never touches the Chromium pin). To install by hand, for a tool outside the suite:

```
npx playwright install-deps webkit firefox   # as root; the binaries will not launch without these
npx playwright install webkit firefox        # about 30 s together, measured 2026-10-15
```

Once installed they persist for the life of the sandbox. A `browserType.launch: Executable
doesn't exist` error from outside the suite means install it, not skip it.

**Fixed sleeps are gated.** Every `page.waitForTimeout(...)` call under `docs/e2e/**` —
whatever its argument — must carry an entry in `SANCTIONED_E2E_SLEEPS`
(`tools/check-ownership.js`, via `build:check`) saying why it is not a poll. A fixed wait on a nightly suite is a bet
that a loaded box finishes inside a guessed interval, and losing it looks exactly like
a real failure (#1526). The gate fails three ways: an **unlisted** sleep, a **stale**
entry whose sleep is gone, and a **drifted count**.

That third one is the reason it exists rather than a grep. The census **parses** the
suite (TypeScript compiler API) instead of matching text, because two hand-rolled
attempts got it wrong in ways that mattered: a `\d+`-only regex never saw
`waitForTimeout(SETTLE_STEP_MS)` in `studio-header-fit`, and a hand-written
comment/string blanker read the three backticks inside the regex literal
``/^\s*(```|~~~)/`` in `studio-preview-perf` as a template literal and swallowed four
real sleeps with the build green.

Counts are of *waits*, not of `waitForTimeout(` matches: a sleep that is the **entire
body** of a named function counts once per reference to that name. `back-gesture`'s
`settle` is one declaration called 23 times, so a text census recorded that file as
"14" (the figure #1526 carries, from before #1564 folded its raw sleeps into the helper —
not re-derivable from the current tree) while it held 24 fixed waits — adding a 24th `settle(page)` call now fails the
build. A function that merely *contains* a sleep among other work is not a helper and
counts once.

Before adding one, do what #1526 asks: **name the signal it waits for.** If there is
one, poll it bounded. If there is not — because the expected outcome is "nothing
changes" — keep the sleep, and note that a `MutationObserver` (record, dwell, then
assert the trace stayed empty) is usually stronger than sampling once at the end.
Entries seeded as `UNJUDGED` are inherited, not blessed: they record only that the
sleep exists.

**`page.mouse.*` is a real pointer drag — but never a *touch* drag.** Playwright's
`page.mouse.down/move/up` makes Chromium synthesize the full `pointerdown`/`pointermove`/
`pointerup` sequence, so a mouse-driven spec **genuinely** exercises an `onPointerDown`
handler + its `document` pointer listeners (a drag/reposition test is real, not theater —
`docs/e2e/diagnostics-overlay.spec.ts`). BUT the `mobile` project in `playwright.config.ts`
sets only `viewport` — **no `hasTouch`/`isMobile`** — so `page.mouse` there is *still* a
pointer drag; re-tagging a drag spec `@mobile`/`@crosswidth` buys **zero** touch coverage,
and near a clamp edge it just adds flake. If you actually need touch, opt in per-spec with
`test.use({ hasTouch: true })` + `page.touchscreen` / `locator.tap()` — and even then, real
iOS Safari touch (pointer-capture / `touch-action` / momentum) can't be reached headless, so
it stays **UNVERIFIED** per HARD RULE #23.

**Changing shared Studio chrome — the selector-drift checklist.** Many specs
target controls by accessible name (`getByRole('button', { name: 'Deck scope' })`,
`getByRole('status')`), an implicit contract centralized in
`docs/e2e/studio-fixture.ts` (the `CHROME` map + `openInspector` and the other
helpers). Before merging any change to a control's **accessible name, role,
presence, or location**:

1. Update the `CHROME` map (and helpers) in `studio-fixture.ts` — route the
   selector through it so a rename is a one-file fix, not an N-spec sweep.
2. `grep -rn "<old accessible name>" docs/e2e` — repoint or retire **every** hit
   (sweep the class, not the one line a reviewer flagged).
3. Watch for **role collisions** — a new `role="status"` / `role="dialog"` can
   make an existing `getByRole` ambiguous. Toasts are not on screen in e2e at
   all: read them from the notice log (`engineering/testing.md`).
4. Update **both** tiers — unit **and** e2e — and run `npm run test:e2e:smoke`
   (or the touched specs). State in the PR whether the e2e suite was actually run.

The `@smoke`-tagged subset is the chrome sanity net: 155 tests on the desktop
project, about 8 minutes on 4 cores with 2 workers, plus the site build. **On CI
it records no trace and no video** (`E2E_RECORD=off`, set only on that job):
recording was about a third of its time (11.9 min recorded, 8.2 min not, same
155 passing) and the job was hitting its 20-minute cap. A smoke failure still
uploads its screenshot and error context; for the trace, re-run the failed spec
locally, where recording is on by default (`npx playwright test <spec>
--project=desktop`), or read it from the nightly, which records everything.
It runs on every docs-touching PR via the **`studio-smoke`** job in
`ci.yml` — but **advisory**: it sits outside the required `ci` gate (like
`golden-diff`), so a red reports fast but doesn't block merge or jam the queue.
Promotion to merge-**blocking** (move `studio-smoke` into `ci`'s `needs`) waits
on an observed nightly green streak per the experience-gating doc's §3 — tracked
in #800. The full suite still runs in the nightly.

**Two things about that streak, before you go counting it.** The nightly workflow
was **schema-invalid** from #1500 until 2026-08-10 — `runs-on` was dropped in a
comment rewrite, so every run was a zero-job startup failure and the cron never
fired. Any streak starts from that fix, not from the workflow's creation date. And
the deterministic `e2e` job now exits **0 by design when specs fail** (the shape
`perf`/`preview-e2e`/`integration` all use, so the artifact and issue steps always
run), which means a green Actions list does **not** mean a green suite. Read the
streak off the rolling `[studio-e2e]` issue's history instead. Both are recorded in
`engineering/decisions/2026-08-10-nightly-invalid-and-silent.md`.

---

## Cross-cutting rules

These are the "when you do X, also do Y" patterns easy to forget.

### Adding or restyling a component layout — check portrait
A new layout (or a CSS change to an existing one) is **landscape-tuned by
default**: every `--fs-*`/spacing token scales off `--_sec-1cqi` = 1% of slide
*width*, so a portrait canvas (`size: portrait` / `story` / `mobile`) yields
smaller type and a different aspect than HD. The `orientation` manifest field is
a *support contract*, not a switch: omitting it (or `["landscape","portrait"]`)
claims the layout works in **both**, and `lint:deck` warns when a deck's `@size`
orientation isn't in that list — in either direction. So when you add or restyle
a "both" layout, actually render it at a portrait `@size` and add the
orientation-aware CSS that makes the claim true (the engine supplies
`--canvas-scale` / `--stat-emphasis` + `data-orientation`; the per-component
reflow is yours). If it is genuinely landscape-only (e.g. a side-by-side diff),
declare `"orientation": ["landscape"]` so the lint tells authors instead of
letting it break silently. See
`engineering/decisions/2026-06-16-orientation-in-the-form-model.md`.

### Editing a component manifest (`<name>.manifest.json`)
The prose/content fields (`sample`, `variants`, `variantDocs`,
`stressSample`) feed TWO generated decks, regenerated by DIFFERENT
commands:
1. the **per-component** gallery `<name>.gallery.md` — regenerated by
   `npm run build` (via `docs:components`) and gated by `build:check` +
   pre-commit (`docs:components:check`).
2. the **per-bucket survey** gallery `<bucket>.gallery.md` — embeds each
   member's `sample`; regenerated ONLY by `npm run build:bucket-galleries`.
   It is deliberately NOT part of `npm run build` (re-rendering the 18
   bucket PDFs is slow), so it lives in CI's `test:integration`.

So a `sample` edit refreshes the per-component gallery but silently
staled the bucket survey until CI catches it. After editing a manifest
`sample`, run BOTH `npm run build` AND
`npm run build:bucket-galleries --only <bucket>`, and commit both. See
gotchas.md → "Editing a manifest `sample` staled the bucket survey."

### Adding a new `lib/<name>.js`
1. Add an entry to `SCRIPT_FOR_LIB` in `tools/affected-tests.js` (else
   pre-commit falls back to the full suite for every edit to that file).
2. Add a unit test at `test/unit/<scope>/<name>.test.js`.
3. If it's a renderer transform, it ships against `lib/engine`; add a
   `lattice-runtime.js` sibling only if it's actually needed for the vscode
   preview, and document either way (per the two-renderer rule in
   `workflow.md`, opt-in since 2026-07-09).

### Editing deck-lint rules
The footgun checks (card-style inline-title, ordered-list bold, split/number
bodyless items, big-number hero-as-heading, bookend-under-finish contrast,
unknown `_class`, …) live in **one place**:
`lib/authoring/lint-core.js` — a pure, `fs`-free, dependency-free module. Three
consumers share it, so edit the rule THERE, never duplicate it:
1. `lib/authoring/lint.js` — the Node binding (`npm run lint:deck`); builds the
   name/modifier vocab from the live manifests and delegates.
2. `lib/components/index.js`'s `validate()` — re-imports the detectors + layout
   sets from lint-core.
3. The **Studio** docs-site editor (`docs/src/pages/studio.astro` +
   `docs/src/components/studio/`) — runs the *same*
   lint-core client-side, with the vocab precomputed at docs-build time. Astro's
   `vite.build.commonjsOptions` applies the CJS→ESM transform so the browser
   imports the CommonJS core.

Tests: `test/unit/components/lint-core.test.js` (the pure API) +
`lint-deck.test.js` (the Node binding). Both routed via `SCRIPT_FOR_LIB`.

**Giving a rule a MACHINE fix, not just prose.** A finding's `fix` string is
guidance for a human to follow by hand; `autofixable` is what turns it into a
one-click button in the editor and makes `applyAllFixes` (Fix all / `--fix`) act
on it. Two ways to earn it:

- **A line rewrite** — add an arm to `fixReplacement(finding, line)` returning
  the replacement text, the way `autofixNestedTitle` and `autofixGanttDelimiter`
  do. Use this when the fix reshapes the line.
- **A token swap** — wrap the finding in `withTokenSuggestion(finding,
  candidates)`. It runs the bounded `nearestRegion` "did you mean" over the
  candidate list and, when exactly one is close enough, attaches
  `autofixable: true`, `didYouMean`, and a structured `replace: { from, to }`
  that `fixReplacement` applies with `replaceToken` (whole token, never a
  substring). This is what every `unknown-<register>` validator uses, so a typo'd
  `finish:` / `drawing:` / `_class:` value is one click rather than a list to read.
  Nothing close enough → the finding is returned untouched and keeps its prose.

The suggestion rides on `didYouMean`, NOT folded into `message`: the message is
what every surface prints and asserts, and the suggestion belongs on the button
(`Fix: use “kpi”`), where it says what pressing it will do.
`docs/src/lib/editor-diagnostics.js` prints the prose `fix` **only** when
there is no button — printing both is what #1658 reported as the tool knowing the
answer and making you type it anyway.

### Adding a front-matter key or register

Every key a deck's front matter may carry is **one row** of `lib/core/deck-settings.js`. That
row is what `lint:deck` reads to tell a key from a typo (`unknown-key`) and, for a key with a
fixed value list, a value from a typo (`unknown-<key>`). The Studio offers keys and values from it
and shows it on hover. The front-matter reference page prints it, and
`tools/build-front-matter-schema.js` turns it into `dist/schemas/front-matter.schema.json`. So a
new key is: the reader, the row (with `vocab:` naming the lint-vocab field its resolver fills, or
`values:` when no resolver exports a list), and, if LFM should carry it, `spec: '4.2'` on the row
(the settings registry, LFM 1.0 §4.2, is generated from it) and a shared case in `spec/conformance/lfm/`. A plugin's register needs no row: the plugin manifest's
`contributes.registers` is the row.

`test/unit/conformance/static.test.js` runs the **deck-setting contract**
(`lib/conformance/kinds/deck-setting.contract.js`) over every row and every key a reader names. It
fails on a key that is read but has no row, a row nothing reads, a value list lint disagrees with,
a spec row or case that is missing, or a row the schema cannot express. The live matrix is
`dist/engineering/conformance.md`.

### Adding or changing a component: what the contract checks

`test/unit/conformance/static.test.js` also runs the **component contract**
(`lib/conformance/kinds/component.contract.js`) over every folder under `lib/components/`. It fails on:
a manifest with no stylesheet (or the reverse); a stylesheet in a shared `_` folder that
`tools/build-css.js` never names; a variant with no gallery slide, or one `lint:deck` calls an unknown
class; a `variantAxes` member that is not a variant; a `capacity` that is out of order or an
`escalateTo` that names nothing real; a new physical `left`/`right` declaration (use `margin-inline-*`,
`padding-inline-*`, `inset-inline-*`, `text-align: start`/`end`, so the layout mirrors under
`dir="rtl"`); and a component with no entry in `test/conformance/card-row-corpus.json`. A component the
corpus marks as having a card row must declare `cards` in its manifest.

Known failures are in `test/conformance/debt.json`, each with a reason. A new component cannot carry
debt: it conforms or it does not merge. A debt entry for a count (the physical declarations) carries a
`ceiling`; when your change lowers the count, lower the ceiling in the same commit.

The **render clauses** (every variant slide fits, has no axe violation, and meets AA in every shipped
palette; the card-row trigger agrees with the corpus) run with `npm run conformance:render`, not in
`npm test`: they need a browser and cost minutes. `--only=<component>` runs one component's slides
across all palettes; `--changed` runs the components your diff touches on three palettes. They are
report-only. The nightly runs the whole matrix (about 31 minutes in CI, 48 on a slower sandbox) in its own step, and CI runs
`--changed` on shard 1 of each PR (seconds to under a minute) and prints it in the job summary.
`test/integration/components/component-conformance.test.js` runs the matrix when
`CONFORMANCE_RENDER=1`; its smaller "bite" tests, which prove each probe can fail, always run.

A `tint-*` or `mark-*` treatment is the same idea on a smaller scale: add it to
`lib/base/treatments.js` with its CSS, or `unknown-treatment` calls it unknown.

### Adding a new theme (`themes/<name>/<name>.css`)
No script change needed — `affected-tests.js` routes `themes/*.css` to
`test:palette` automatically. Just:
1. Drop the file with the required tokens (see `theming.md`).
2. `npm run test:palette` verifies WCAG contrast.

### Adding a new npm test script
Update the *Test layout* and *Quick reference* tables above, and update
the *Inner-loop scoping* table in `workflow.md`. The two docs reference
the same scripts but for different audiences (humans following PR
process vs. anyone configuring tooling).

### Renaming a test scope directory
The directory name is the script name (`test/unit/palette/` →
`test:palette`). Renaming requires updating:
1. `package.json` scripts
2. `tools/affected-tests.js` (the mapping)
3. `workflow.md` (the scoping table)
4. This file (the *Test layout* + *Affected tests* sections)

### Bumping the minimum Node version
1. `engines.node` in `package.json`
2. `.nvmrc` (if you want devs on something newer too)
3. CI matrix in `.github/workflows/ci.yml`
All three should move together — drift between them is what caused the
original `node --test <dir>` outage.
