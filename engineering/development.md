# Development environment

How the project is built, tested, linted, and shipped — every tool, every
script, every hook in one place. For *workflow* (branching, feature decks,
PR process, the two-renderer rule, the share-the-PDF rule), see
`workflow.md`. This file is the *tooling* counterpart.

Source-of-truth lives in the config files (`biome.jsonc`, `lefthook.yml`,
`.c8rc.json`, `.nvmrc`, `jsconfig.json`, `.github/workflows/ci.yml`,
`tools/affected-tests.js`). This doc explains the *why* and the *when*.

This file is the index. Each topic lives in its own file under `engineering/development/`: open the one you need, then read it by section (`grep -n '^## ' <file>`). A `development.md §X` reference written before the split names the topic file that holds §X in the table below.

| When you need… | File | Sections |
|---|---|---|
| Getting started: the quick reference, the Node floor, npm scripts, the editor | [`setup.md`](development/setup.md) | Quick reference · Node version policy · npm scripts · What `build:check` does and does not cover · A step that hangs fails the build, named · Editor setup |
| Where a test goes, which tests a change runs, coverage, the integration cache | [`tests.md`](development/tests.md) | Test layout · Contrast: two tools, one probe · Affected tests · Coverage · Integration test cache |
| Biome, and the lefthook pre-commit and pre-push hooks | [`lint-hooks.md`](development/lint-hooks.md) | Lint · Hooks |
| The CI workflow, and waiting on a slow job with `tools/wait-for.sh` | [`ci.md`](development/ci.md) | CI · Waiting for a slow job |
| The macOS, Windows and Android suites | [`platform-suites.md`](development/platform-suites.md) | Platform suites |
| Running the docs site (Astro) and taking screenshots | [`docs-site.md`](development/docs-site.md) | Previewing the docs site · The loop · Routes · React StrictMode on the island roots · Screenshot matrix for the pane split · Traps · What the docs site tells crawlers and agents · The docs site is an installable PWA · Docs-site quality gates · Studio e2e suite |
| What a turn bills, and how to read cheaply | [`context-cost.md`](development/context-cost.md) | Context cost · The numbers worth knowing · What to do about it · Re-measuring |
| "When you do X, also do Y": layouts, manifests, lint rules, themes, test scripts, Node bumps | [`cross-cutting.md`](development/cross-cutting.md) | Cross-cutting rules · Adding or restyling a layout · Editing a layout manifest · Adding a new `lib/<name>.js` · Editing deck-lint rules · Adding a front-matter key or register · Adding or changing a layout: what the contract checks · Adding a new theme · Adding a new npm test script · Renaming a test scope directory · Bumping the minimum Node version |
