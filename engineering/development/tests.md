# Development — tests and coverage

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
backgrounds resolved by climbing the ancestor chain, reading each node's `linear-gradient`
layers at the glyphs' own position above its `background-color` (`gradientPaintsAt`; what it
does not evaluate is listed in its header, and `test/integration/invariants/contrast-probe-gradient.test.js`
compares each handled form with a real pixel). It is the one the invariants gate
imports, and its `PROBE` is the single source of truth for which runs exist, what ink
they carry, and which AA threshold applies.

`tools/check-player-contrast.js` reuses that same `PROBE` and changes three things it
structurally cannot do: it drives the real `--player` EXPORT rather than a plain render,
it scores BOTH scheme states (as exported, and after clicking `#lp-mode`), and it samples
each run's background from a SCREENSHOT taken with the glyphs made transparent — so an
image, a gradient form the probe does not evaluate (radial, conic), a translucent overlay or a
z-ordered rail resolves correctly because it is simply there. That split is what makes its report actionable: an "as exported"
failure is in the PDF too (a deck or palette defect), while an "after the toggle" failure
exists only in the player (a scheme defect).

```bash
node tools/check-player-contrast.js examples/a11y.md            # a deck, exported first
node tools/check-player-contrast.js --json out.json exported.html
npm run contrast:player                                         # the 75 layout galleries, 3 at a time, vs the baseline
node tools/player-contrast-select.js --since <sha>              # which galleries a diff could move (what the nightly runs)
npm run contrast:player:bless                                   # re-record the baseline
```

**Where each one runs, and why there.** The two static tools are ~0.3s for the whole repo
and read the SOURCE — `contrast-audit.js` a palette's own token matrix, `composed-contrast.js`
the surfaces a layout composes, both through the engine's own token evaluator. Between them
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
layout galleries** (owner ruling 2026-10-16; it was 280 `examples/` decks and 2 h 02 min in
CI). `--concurrency N|auto` audits several decks at once, one browser per worker: 75 galleries
measured 15 min on 4 cores. On weekdays the nightly audits only the galleries a diff since the
last green run of this arm could have moved (`tools/player-contrast-select.js`, which defaults to
"every gallery" for any path it does not recognize); on Sunday it audits all of them. The
selector's rules, what it cannot see (a layout's CSS leaking into another gallery; palettes no
gallery is on) and the measured saving are in
`engineering/decisions/2026-10-16-player-contrast-galleries.md`. On Sunday (and on a manual dispatch) a second step audits a 41-deck sample of `examples/` for other palettes and composed finish and register mixes (`player-contrast-select.js --examples`, about 8 min on 4 cores). The sweep compares against
`test/oracle/player-contrast.json` — blessed **on `main`**, because ratios move with every palette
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
`test/helpers/marp-cli.js` runs its binary. The pin is the FLOOR of the Marp range Feybon
supports (`MARP_SUPPORT`, `lib/export/marp-bundle.js`): marp-cli and, through an npm override,
marp-core at the oldest versions the bundle and the kit say they work with, so a floor that moves
without the pin fails every Marp suite. CI installs the pin in its own
step before any test (`Install the pinned marp-cli`, cached on the lockfile); locally, run
`npm ci --prefix test/fixtures/marp-cli --ignore-scripts` once. Before #3045 the suites fetched the
range with `npx` inside the test, and a slow registry cancelled them 22 times in 30 days.
`FEYBON_MARP_CLI=range` brings that route back on purpose, for a run that wants the newest
release in the range (`MARP_SUPPORT.cli.range`), the range's other end; it needs the network, so it
runs off the per-PR path: the integration nightly's "Export-to-Marp on the newest
marp-cli in the range" arm runs the Marp files that way every night and files the rolling issue
when a new release breaks the bundle.

**The build runs marp-core, and nothing else does.** `@marp-team/marp-core` is a devDependency, pinned exactly (4.4.0), for
one build step: `tools/build-marp-vscode-css.js` packs the engine and every palette the way Marp for VS Code's preview packs a
registered palette, so the kit and an Export-to-Marp bundle can link that CSS and register directive-only stubs instead
(`engineering/decisions/2026-11-10-marp-vscode-theme-stubs.md`). It is the preview's own code, run once at build time instead
of on every keystroke. Nothing in `lib/` requires it, so HARD RULE #1 holds: Marp stays an export target. The parity test
`test/integration/export/marp-vscode-css-parity.test.js` renders with it too, and skips when it is not installed.
Four more devDependencies are aliases of older marp-core releases (`marp-core-4.0.1` … `marp-core-4.4.0`), each with its marpit
pinned by `overrides`: the pairs Marp for VS Code 3.x bundles, whose own CSS differs (`VSCODE_CORES`; the decision note's
"Every Marp for VS Code in the range"). Bump them only together with that table; `test/unit/tools/marp-vscode-cores.test.js`
fails on a mismatch. The same `overrides` give the root marp-core and every alias the repo's own katex (`"katex": "$katex"`):
marp-core 4.x asks for katex 0.16 or 0.17, which `npm audit` flags (GHSA-238p-pmpm-9mq7), and the build only packs CSS with
it. The test checks that each alias runs the root's katex, and its rule-for-rule snapshot of what each modeled Marp writes
ahead of a palette proves the swap changes nothing the build packs (the four `dist/feybon-vscode*` files were byte-identical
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

The CI visual-correctness gate is the **per-layout semantic-invariant suite**
(`test/integration/invariants/component-invariants.test.js`): it renders each
layout's example through `lib/engine` into a real headless-Chrome DOM and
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
  - a render setting is in the environment: any `FEYBON_*` variable but `FEYBON_ACTOR`
    (feybon.js reads about a dozen, from `FEYBON_PDF_*` to `FEYBON_MERMAID_SINGLE`), or
    `NODE_TEST_CONTEXT`, which `node --test` sets;
  - packages are installed in your store (`~/.feybon/packages`; a `FEYBON_HOME` store is
    already refused above as an environment setting): an installed layout whose name a
    deck uses as a class is embedded in both renders;
  - an untracked `feybon-plugins.json` sits at the repo root, where the tree, which has no
    `.git` of its own, finds it by walking up;
  - a gitignored build this checkout's render loads is stale or missing: run `npm run build`.
    The check runs `--check` on every one, about 20 s: the Segno grammar, the 19 workspace
    libraries (`docs/src/lib/*/dist`), `dist/feybon.css` and the default bundle, the dagre
    and callout-placer bundles, and the PDF writer (`dist/feybon-pdf-compose-min.js`);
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
  - The npm plugin cache (`~/.feybon/npm-plugins`) is not refused. Today it cannot reach a
    render, because no `feybon-plugins.json` is tracked and an untracked one is refused.

Cost: about 50 s to build each distinct commit's tree (shared with `golden-diff`,
`tools/lib/base-tree.mjs`), plus two renders per drifting golden, one at a time. So point
it at a few goldens with `--only examples/<name>`, not the whole corpus. To find which
merged PR moved a golden, use `tools/golden-bisect.mjs`.

Each test file wraps its body in `describe('<file-basename>', () => {…})`
so TAP output groups by file. Source of truth: `package.json` scripts
plus the directory layout.

## Affected tests

`tools/affected-tests.js` is the brain of the pre-commit speedup. Given a
list of staged files, it picks the minimal set of npm scripts that cover
them.

```
lib/<X>.js              → SCRIPT_FOR_LIB[X]      (e.g. palette.js → test:palette)
test/unit/<scope>/*     → test:<scope>
palettes/*.css            → test:palette
lib/conformance/*       → test:conformance
lib/layouts/*        → test:components + test:conformance   (the layout contract reads every folder)
test/conformance/*      → test:conformance   (fixtures, debt ledger, card-row corpus)
docs/, examples/, *.md  → skip — no tests needed
feybon.js,     → full unit suite        (safe fallback;
feybon-runtime.js,                                 renderers touch everything)
feybon.css,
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
in the area I'm changing?" The last baseline was ~41% statements / ~80%
branches / ~77% functions, measured while the built runtime was still counted. The
statement number is low because integration tests, not unit tests, exercise `feybon.js`.
The built runtime is not counted: the tests run it as text, which c8 cannot see.

**c8's glob and minimatch are pinned by `overrides`.** c8 (11 and 12 alike) reaches them through
test-exclude 8, which asks for glob ^13 and minimatch ^10, versions `npm audit` flags
(GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249). The fix `npm audit` suggests is a downgrade to c8 9.
So `package.json` `overrides.test-exclude` pins glob 14.0.6 and minimatch 11.0.9 instead. test-exclude
calls only `glob`, `glob.sync` and `minimatch`, which both majors export, and it matched the same 642
files under both trees; a full unit coverage run gave identical totals (2026-11-23). Drop the entry
once a c8 release takes a fixed test-exclude, and bump the exact pins by hand until then.

**dompurify is held to one copy, `^3.5.1`, by `overrides.dompurify`.** The engine (`lib/`) sits at the
repository root, so `require('dompurify')` there loads the ROOT `node_modules/dompurify`, never the
copy under `packages/feybon/node_modules`. When `packages/feybon/package.json` raises its range
past what Mermaid (a dev dependency) already holds at the root, npm and Dependabot both NEST the new
copy under the workspace and leave the root, which the engine and every bundle load, on the old one
(#3791, 3.4.17 → 3.5.1). The override keeps a single copy at the root. Raise it together with the
workspace range, then check `require.resolve('dompurify', {paths: ['lib/export']})` and rebuild
(`npm run build`, which also regenerates the speech-projection bundle).

## Integration test cache

`test/helpers/render.js` hashes all renderer inputs and reuses
`.scratch/test-cache/emu-<hash>.pdf` when the hash matches.
Cold cache: 30s. Warm: 0.17s (170× speedup for re-runs against unchanged
inputs).

**Hash inputs** (any change invalidates):
- source `.md` content
- `feybon.js`
- `feybon.css` + every `palettes/*.css`
- every `lib/*.js`
- `lib/plugins/mermaid/vendor/mermaid.min.js` (the Mermaid plugin's own copy, which the CLI bake draws with)
- `package-lock.json` (catches dependency upgrades)
- palette argument
- Node version

**Cache OFF when:**
- `CI=true` — CI must verify the real build, not the cache
- `FEYBON_TEST_NO_CACHE=1` — debug opt-out if cache seems stale

**Eviction:** `npm run clean:scratch` (14-day GC). Returned PDF paths
are owned by the cache; callers MUST NOT `unlinkSync` them.
