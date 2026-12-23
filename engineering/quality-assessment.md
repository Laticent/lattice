# Codebase quality assessment

An on-demand diagnostic over seven structural-health signals — the kind of
thing that doesn't break a test today but quietly taxes every change from
here on. Run it, read it, triage what it finds; it never blocks a merge by
itself.

**Part-level structure is gated separately.** Loops between parts, upward imports and the plugin
boundary are checked on every `build:check` by `tools/structure.js` (`npm run structure` for the
per-part table), across `lib/`, the docs site and `tools/`. This page's dependency-cruiser rules
read `lib/` and `tools/` file by file and gate nothing.
`engineering/decisions/2026-10-11-codebase-structure.md`.

## The seven dimensions, and what measures them

| # | Dimension | Tool |
|---|---|---|
| 1 | Structural coupling — who imports whom | `dependency-cruiser` |
| 2 | Architectural boundary violations | `dependency-cruiser` (custom rules) |
| 3 | Circular dependencies | `dependency-cruiser` (`no-circular`) |
| 4 | Change coupling — files that keep changing together in git | `tools/change-coupling.js` (bespoke) |
| 5 | Complexity — functions/files doing too much | `tools/complexity-report.js` (bespoke) |
| 6 | Duplication | `jscpd` |
| 7 | Dead exports/files | `knip` |

One tool (`dependency-cruiser`) covers dimensions 1–3 because they're really
one dependency graph read three ways: the raw edges (coupling), a `to:
{circular: true}` rule (cycles), and a set of `forbidden` rules encoding the
directions `lib/` is *supposed* to flow in (boundaries). Dimensions 4 and 5
have no ready-made Node tool that fit this repo's shape (plain CJS, no
existing dependency-graph tooling — see the "why not X" note below), so
they're small bespoke scripts instead.

## Running it

```
npm run quality          # print a summary, write full per-tool reports
npm run quality -- --json  # machine-readable summary
npm run quality:bless    # (re)write the committed baseline
npm run quality:check    # compare the current run against the baseline
node tools/quality-assessment.js --check --only dead-code   # knip alone, ~5 s: the pre-push ratchet
```

- **`npm run quality`** runs everything and writes each tool's full raw
  output to `.scratch/quality-report/*.json` (gitignored — regenerate any
  time; nothing there is meant to be read by a human directly except when
  debugging the tooling itself). The printed summary is the human-readable
  entry point.
- **`npm run quality:bless`** writes the numeric summary to the committed
  `test/quality/baseline.json` — the ratchet. This is the file a
  quality-improving PR updates, the same way `bench:bless` and `scorecard`
  work (HARD RULE #19's baseline-diff pattern).
- **`npm run quality:check`** re-runs the assessment and fails (exit 1) when any number rose, globally or in any
  area. **It is a step in the CI `lint` job** (the owner's call, 2026-12-13, command center event 58e30cb3), so
  every pull request and the merge queue run it, and no push can skip it. Until then it ran nowhere, and from July to
  December the baseline said 93 clones and 64 complex functions while the code reached 470 and 943
  (`engineering/decisions/2026-12-13-dry-damage-assessment.md`).
- **The ratchet only goes down.** A row that **rose** fails as `REGRESSED`: remove the duplication, the complex
  function, the cycle or the hub (the raw reports in `.scratch/quality-report/` name each one). A row that **dropped
  by more than 5% (and at least 2)** without the baseline recording it fails as `STALE`: run `npm run quality:bless`
  and commit `test/quality/baseline.json`, so the floor follows the code down. Smaller drops pass. Small drops add up, though:
  two PRs that each pass can leave `main` more than 5% under the baseline, and the next pull request, even an
  unrelated one, then fails `STALE` until it runs `npm run quality:bless` (one command; the route budget behaves the
  same). In the merge queue a `STALE` row only warns, so that sum never ejects a PR. Raising a number by blessing is a decision the PR states
  and defends, exactly like a perf re-bless.
- **The area rows** (`tools/quality-areas.js`) cover what the global rows don't: JS, TS, TSX and CSS in `lib/`,
  `tools/`, the tests, the Studio and the docs site (`docs/src`), `docs/scripts`, `docs/e2e`, `desktop/scripts`
  and `lattice.js`. One row per area (`lib/core`, `lib/plugins`, `lib/layouts`, `lib/base`, `lib/authoring`,
  `lib/export`, `lib/runtime`, `lib/engine`, `lib/other`, `cli`, `studio`, `site`, `tools`, `tests`), each with:
  `clones` and `duplicatedLines` (jscpd, 50 tokens, 5 lines), `complexOver15` and `worstComplexity`
  (`complexity-report.js`, which reads TS through oxc), `cycles` (`.dependency-cruiser.cjs` for `lib/` and `tools/`,
  `.dependency-cruiser.docs.cjs` for `docs/src` and `desktop/scripts`), and `hubModules` (modules that import more
  than 20 local modules). Generated code, vendored bundles, build output and fixtures are left out: their generator
  or their vendor is the single source. A React component counts the inline callbacks it holds, so a large component <!-- rename-vocabulary: keep (a React component) -->
  scores high (`StudioShell` was 480 on 2026-12-13): the number says the layout does too much.
- **Each complex function is held to its own score** (the owner's call, 2026-12-13). `complexFunctions` in the
  baseline lists every function at 15 or more as `file::name#n` with its score; n counts the functions of that name in
  that file, in source order, so an edit above it does not move it unless the edit adds or removes a function of the same
  name. A new one fails as `NEW over 15`; one whose score rose fails as `REGRESSED`; one that left, or dropped by more
  than 5% and at least 2, fails as `GONE` or `STALE` until the baseline records it (the merge queue only warns on
  those two). Every score is in `.scratch/quality-report/areas.json` after a run.
  So a change that touches a big function without making it worse passes, and `worstComplexity` is printed but not
  compared. Renaming a complex function, moving its file, or adding a same-named function above it reads as gone plus new: the
  check fails closed, never silently; bless it and say so in the PR.
- **Cycles in `docs/src`.** `.dependency-cruiser.docs.cjs` reads the `@/` alias from `tsconfig.depcruise-docs.json`,
  so the check runs without the docs install. Type-only imports don't count. A lazy half that needs its loader takes
  it from a leaf module or as a parameter (`download-pending.js`, `deck-render.ts`, `code-packages/shared.ts`); it
  never imports the loader back.
- **Dead code is the exception: it is held on every push.** The `dead-code` pre-push job runs
  `node tools/quality-assessment.js --check --only dead-code`, which runs knip alone and compares seven
  rows of `test/quality/baseline.json`: unused files, unused exports, unused packages, imports of
  undeclared packages, unknown binaries, unresolved imports, and every other category knip reports
  (`otherFindings`: duplicate exports, enum members, any category a later knip adds). All seven are
  0, so a push that adds one fails, and a knip run that finds something no row counts fails too.
  **Scope: `.js` files.** `knip.jsonc`'s `project` does not yet include the 229 `.mjs` files in
  `lib/` and `tools/`; widening it is `followups.d/3334-p3`. The job checks the working tree before
  a push; the CI `quality:check` step also holds these rows. Fix a real finding. For something this repo loads in a way knip cannot follow (a path
  string, a build alias, a spawned process, a directory listing, a package used only in `docs/`),
  add it to `knip.jsonc` with its reason on the same line. `--bless --only dead-code` rewrites only
  those seven rows. Why it is a hook and the rest is not: knip takes about 5 s and is exact, and before
  the job existed the baseline said 0 while knip found 20 files, 16 packages and 40 undeclared
  imports, because nothing ran it (owner's D1, 2026-11-20).

Individual sub-tools also run standalone for a faster, narrower loop:

```
node tools/change-coupling.js --json --since=2025-01-01
node tools/complexity-report.js --min-complexity=20
npx depcruise --config .dependency-cruiser.cjs --output-type json lib tools lattice.js
npx jscpd --config .jscpd.json
npx knip                 # reads knip.jsonc
```

## Reading the results

**Scope.** Complexity and duplication skip `vendor/` folders (third-party bundles we ship but do
not write, which `knip.jsonc` ignores too), as well as minified and generated files.

**Structural coupling / cycles / boundaries.** `.dependency-cruiser.cjs`
derives the bucket list from `lib/layouts/` *at config-load time* rather
than hardcoding it — CLAUDE.md's own "12 layout buckets" line has already
drifted from the live filesystem once (there are 13 today; `connect` isn't
in the doc). A hardcoded regex here would rot the same way. The boundary
rules:

- `component-no-cross-bucket-reach` (error) — a layout may reach its own
  bucket's underscore-prefixed shared kernel (`_qr-card`, `_chart-family` —
  sanctioned shared infra, see `design/design-system.md`), `lib/core`, or
  `lib/transformers`, but never another bucket's *named* layout directly.
- `core-no-component-imports` (error) — `lib/core` primitives are meant to
  be layout-agnostic (`engineering/architecture.md`); a `lib/core` module
  importing from `lib/layouts` inverts that.
- `kernel-no-transformer-imports` (warn) — `lib/transformers` is the
  adapter/registry layer that wires kernels into render paths; a kernel
  importing *from* it would invert the wiring.
- `foundational-no-upward-imports` (warn) — `lib/base`, `lib/tokens`,
  `lib/helpers` are meant to be leaf modules. Warn, not error: this
  direction is synthesized from doc context rather than one explicit
  written rule, so triage each hit instead of treating it as automatic.

**Change coupling** is reported but **deliberately excluded from the
baseline/`--check` comparison.** Its signal strength depends entirely on how
much git history is available — a shallow clone (common in CI sandboxes;
check with `git rev-parse --is-shallow-repository`) truncates it to whatever
commits happen to be fetched, which has nothing to do with whether the code
actually got better or worse. Read it as informational context, and re-run
with more history (`git fetch --unshallow`) before trusting it for a real
decision. The tool skips a shallow clone's boundary commits (`.git/shallow`): git shows
each one adding the whole tree, and before 2026-12-13 its 12,966 files overflowed the pair map and
crashed `npm run quality`. A pair coupling with its own *generated* twin (e.g. a
`lib/palette/*.js` source file and its `docs/src/playground/theme-core.
generated.js` bundle) is healthy, expected coupling, not a smell — read the
list with that in mind rather than flagging every high pair as a problem.

**Complexity** is McCabe cyclomatic complexity (1 + one per `if`/`else
if`/ternary/loop/`catch`/non-default `case`/`&&`/`||`/`??`), computed by
walking an acorn AST — not a fancier cognitive-complexity variant, and not
Biome's `complexity` lint category (which catches style patterns, not a
scored number — see the tool header for why that's a deliberately separate
measurement). A nested function's branches are attributed to the nested
function, not its enclosing one.

**Duplication** (`jscpd`) is exact/near-exact clone detection over `lib/`
and `tools/` (`.jscpd.json`), a minimum-tokens/lines floor to skip
boilerplate-sized matches. Some duplication across `tools/build-*.js`
scripts is this repo's own long-standing, accepted convention (each
build script repeats a small `--check`/`--silent` CLI scaffold rather than
sharing an abstraction over ~90 near-identical-but-not-quite build steps) —
not everything jscpd finds is a refactor candidate.

**Dead exports/files** (`knip`, `knip.jsonc`) needed explicit `entry` points
for anything only reachable through a *generated* string entry rather than a
real file import — several browser-bundle cores (`lib/palette`, `lib/layout`,
`lib/authoring`, `lib/exemplars`, `lib/plugins/chart-family/shared`,
`lib/core`) are esbuild-bundled from a template-literal entry point
(`tools/build-theme-core.js` and siblings), which static analysis can't
trace into. Those directories are listed as `entry` globs so their files
aren't false-flagged as unreachable — knip still checks *exports* within
them, just not file-level reachability. (Not their exports either: knip skips an entry file's
exports unless `includeEntryExports` is set, so an unused export in an entry file is not reported.) `knip` also flags unused npm
dependencies, imports of undeclared ones (`unlisted`), unknown binaries and
unresolved imports; since 2026-11-20 all of them are baseline rows held at 0 by the
pre-push ratchet above. Every exception in `knip.jsonc` carries its reason.

## Why these tools, not others

None of the seven dimensions were covered by any existing script or
harness in this repo before this — see `dist/engineering/capabilities.md` (the
generated index of everything that already exists; checked before writing
anything new, per HARD RULE #15). `dependency-cruiser` / `jscpd` / `knip`
are the maintained, widely-used Node tools for graph/duplication/dead-code
analysis respectively; git change-coupling and acorn-based complexity have
no ready-made equivalent that fit a plain-CJS repo with no existing
JS-parsing dependency, so those two are small bespoke scripts instead of a
heavier, less-maintained package (e.g. `typhonjs-escomplex`, last published
2016).

## Design precedent

This follows the repo's own established shape for a diagnostic that
shouldn't be a hard gate — see `bench`/`bench:bless`/`bench:check` (HARD
RULE #19) and `scorecard`/`scorecard:check`: a committed baseline that a
PR ratchets deliberately, a `:check` comparator that runs on-demand, and raw
detail in a gitignored scratch directory rather than committed noise.
`test/quality/baseline.json` mirrors `test/benchmark/baseline.json`'s shape
for exactly that reason.

## First-run results

See `engineering/decisions/2026-07-05-codebase-quality-baseline.md` for the
findings from standing this up — including the two real, non-noisy hits it
turned up on day one.
