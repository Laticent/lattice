# Development — lint and hooks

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
  `palettes/`) still covers that. Widening the guard to match would put ~36s on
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
