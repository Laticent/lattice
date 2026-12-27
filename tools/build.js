#!/usr/bin/env node
/**
 * The Feybon build orchestrator — one entry point that produces every
 * canonical generated artifact, in dependency order, behind a single
 * collision gate.
 *
 * Before this script the build was a loose bag of npm scripts
 * (css:build, runtime:build, snippets:build, docs:layouts,
 * docs:portal), each invoked by hand and each with its own --check
 * twin. Nothing ran them together or in a guaranteed order, and nothing
 * proved the separately-built single-canonical files didn't clobber each
 * other. `npm run build` now does both: it runs the ownership guard
 * first (fail fast), then regenerates every artifact.
 *
 * Steps (in order):
 *   0. ownership guard        tools/check-ownership.js   (gate — no output)
 *   0b. font-embedding parity  tools/check-fonts.js       (preflight gate)
 *   1. feybon.css            tools/build-css.js
 *   2. feybon-default.css    tools/build-default-bundle.js  (engine + default palette)
 *   2b. axis-DOM catalog      tools/build-axis-dom-catalog.js (lib/runtime/, before step 3)
 *   2c. chart dispatch registry tools/build-chart-registry.js (lib/plugins/chart-family/kinds/, before step 3)
 *   3. feybon-runtime.js     tools/build-runtime.js
 *   4. feybon.js    tools/build-cli.js    (bundled CLI bin)
 *   5. VS Code snippets       tools/build-snippets.js
 *   6. per-layout docs      tools/build-layout-docs.js
 *   7. canonical doc portal    tools/build-docs-portal.js (layouts.md/.json)
 *   7b. forms catalog          tools/build-forms.js       (dist/docs/forms.json)
 *   7c. concepts catalog       tools/build-concepts.js    (dist/docs/concepts.json)
 *   8. landing tokens          tools/build-landing-tokens.js  (docs site palette CSS)
 *   9. playground bundle       tools/build-playground.js      (docs site browser engine)
 *   9b. katex-provider bundle  tools/build-katex-provider.js  (on-demand KaTeX, split out of 9)
 *   9c. plugin data bundles    tools/build-plugin-data-bundles.js (on-demand plugin data, split out of 9)
 *  10. theme-core bundle       tools/build-theme-core.js      (docs site Theme Studio core)
 *  11. layout-core bundle      tools/build-layout-core.js     (docs site Layout Studio core)
 *  12. authoring-core bundle   tools/build-authoring-core.js  (docs site Mastro/Coach core)
 *   -  skill index           tools/skill-index.js (design/skills/index.json, README table, .claude/skills)
 *   -  design kit            tools/build-design-kit.mjs (design/kit/skills, design/kit/index.json, dist/design-kit)
 *   -  ui kit                tools/build-ui-kit.mjs (dist/ui-kit)
 *   -  command-center kit    tools/build-command-center-kit.mjs (validates engineering/kit, writes dist/command-center-kit)
 *   -  owner merge gate      tools/build-merge-gate.mjs (inlines tools/cabina into .claude/hooks/owner-merge-gate.mjs)
 *  13. capability index        tools/build-capabilities.js (dist/engineering/capabilities.md)
 *  13a. code map              tools/build-codemap.js (dist/engineering/codemap.md)
 *  13b. third-party licenses  tools/build-third-party-licenses.js (dist/THIRD-PARTY-LICENSES.txt)
 *  13c. VS Code stylesheet    tools/build-marp-vscode-css.js (dist/feybon-vscode{,-bundle}-min.css + the engine stubs; packed by marp-core)
 *  14. marp kit               tools/build-marp-kit.js (dist/marp-kit; needs dist/ fresh)
 *  15. dist README            tools/build-dist-readme.js (indexes dist/; runs last)
 *
 * Gallery PDFs are NOT part of this build: they need Chromium, take tens
 * of seconds, and are regression artifacts rather than shipped source.
 * Build them explicitly with `npm run build:galleries` /
 * `build:bucket-galleries`.
 *
 * Usage:
 *   node tools/build.js            # regenerate every artifact
 *   node tools/build.js --check    # verify nothing is stale (CI gate);
 *                                  # exits 1 if any artifact would change
 *
 * Exit codes:
 *   0  success (or --check: everything up to date)
 *   1  a step failed, or (--check) an artifact is stale / a collision
 */

const { spawn, spawnSync } = require('node:child_process');
const { describeExit } = require('./lib/spawn-exit');
const fs = require('node:fs');
const path = require('node:path');
const { descendants } = require('./shard-tests.js');

const ROOT = path.join(__dirname, '..');

// Each step names its generator script and whether it accepts --check.
// The guard runs first and is invoked in the CALLER'S MODE — `runStep(GUARD, check)`,
// the only step that is. It used to be invoked plain, on the reasoning that the guard
// only reads and so has no build/check distinction. One arm does: its dist/ verbatim-copy
// check (`checkVerbatimDistCopies`) must fail a `--check` and must NOT fail a plain
// `build`, because `build` is the repair — it regenerates the copy being complained about.
// See the note at the call site; changing this back silently returns build:check to the
// #2204 behavior, and test/unit/cli/build-orchestrator.test.js pins it for that reason.
const GUARD = { label: 'ownership guard', script: 'check-ownership.js' };

// Read-only preflight gates that run after the ownership guard and before any
// artifact is (re)generated — a desynced font set should fail the build, not
// bake a fallback PDF. Each only reads, so it is invoked plain (no --check).
// (`check-lint-coverage.js` writes its probe files into a temp mirror, never the repo, so it
// is read-only; it is here rather than in the ownership guard
// because it shells out to Biome and git, which that pure-ish file does not.)
const PREFLIGHT = [
  { label: 'font-embedding parity', script: 'check-fonts.js' },
  { label: 'lint coverage', script: 'check-lint-coverage.js' },
  // The codebase's parts stay layered: no part loop, no upward import, plugin boundary intact
  // (tools/structure.js; engineering/decisions/2026-10-11-codebase-structure.md). Shells out to
  // dependency-cruiser, so it lives here rather than in the ownership guard. `checkOnly`: it runs
  // in build:check (pre-push and CI) and not in a plain build, which generates nothing it gates.
  { label: 'structure (part loops, layers, plugin boundary)', script: 'check-structure.js', checkOnly: true },
  // The brand gate (#4223): the desktop app keeps its own name, never the company's (blocking), and no old product name outside
  // the rename's allowlist (blocking since the rename's S7). Reads only, so checkOnly.
  { label: 'brand gate (desktop name, old product name)', script: 'rename-feybon-gate.mjs', checkOnly: true },
];

const STEPS = [
  // Segno, the grammar engine (2026-09-28-segno-unified-inline-notation.md). FIRST, and in the
  // FOREGROUND: since Segno phase 2 every inline-code directive in lib/core is read through
  // `@laticent/segno` — the stage catalog compiles the manifests' slot specs with it, and the
  // runtime, the emulator, authoring-core and the guide-player bundle inline it
  // (chart-values.js reads every number through it). Its generated notation parser is
  // committed source, so it is a PR-owned step of its own that runs first; the dist step only
  // verifies it is fresh and writes nothing outside dist/.
  // The Studio's copy of each key's display name, from the `label` on its row in deck-settings.js:
  // the Studio names its settings rows on first paint, and the whole table was 3.5 KB of eager JS.
  { label: 'setting labels (docs/src/lib/setting-labels.generated.ts)', script: 'build-setting-labels.js' },
  { label: 'Segno notation parser (generated source)', script: 'build-segno-grammar.js' },
  { label: 'Segno library dist (ESM + .d.ts)', script: 'build-segno-lib.js', uncommitted: true },
  // Ordito, balanced-HTML string walking: the engine's transformers and the code plugin require it for the
  // code-line split, so it builds before anything that bundles lib/.
  { label: 'Ordito library dist (ESM + .d.ts)', script: 'build-ordito-lib.js', uncommitted: true },
  // Segno Languages, the deck model (2026-10-22-segno-deck-pipeline.md P2): lib/core/slide-boundaries.mjs reads every
  // slide boundary through it, so it builds before anything that
  // loads lib/core.
  { label: 'Segno Languages library dist (ESM + .d.ts)', script: 'build-segno-languages-lib.js', uncommitted: true },
  // Lente, the deck's state machine (2026-12-11-lente-deck-state-machine.md): lib/core/lente-host.mjs imports
  // `@laticent/lente`, and the deck outliner reaches it from every editor, so it builds in the FOREGROUND, before anything
  // that loads lib/core.
  { label: 'Lente library dist (ESM + .d.ts)', script: 'build-lente-lib.js', uncommitted: true },
  // Mosaico, the box-packing library (2026-10-16-mosaico-layout-library.md). FOREGROUND and this
  // early because the collage transform requires `@laticent/mosaico` at load time, so any step
  // that loads the layout transforms (the runtime, the CLI, the docs-site cores) needs its dist/.
  { label: 'Mosaico library dist (ESM + .d.ts)', script: 'build-mosaico-lib.js', uncommitted: true },
  // Lastra, the image library (2026-11-13-image-library.md). FOREGROUND and early for the same reason: the image
  // layout's shape (lib/core/image-dimensions.js, which the transformer registry loads) requires `@laticent/lastra`,
  // and the PDF writer, player-core and CLI bundles inline it through the export spine.
  { label: 'Lastra library dist (ESM + .d.ts)', script: 'build-lastra-lib.js', uncommitted: true },
  // Cartiglio, callouts on pictures (2026-12-09-image-callouts.md §9). FOREGROUND and early for the same reason: the
  // picture-callouts kernel requires `@laticent/cartiglio/address` and the runtime pass `@laticent/cartiglio`. The
  // export page has no modules, so the placer is then bundled as an IIFE string from that dist.
  { label: 'Cartiglio library dist (ESM + .d.ts)', script: 'build-cartiglio-lib.js', uncommitted: true },
  { label: 'Cartiglio export-page bundle', script: 'build-cartiglio-bundle.js', uncommitted: true },
  // Fluido, the fit-policy core (2026-10-27-fluid-layout-library.md). FOREGROUND and early for the
  // same reason: the split kernels require `@laticent/fluido` at load time.
  { label: 'Fluido library dist (ESM + .d.ts)', script: 'build-fluido-lib.js', uncommitted: true },
  // Squadra, the lint-and-fix library (2026-10-26-squadra-lint-library.md). FOREGROUND and early for
  // the same reason: lint-core's fix path requires `@laticent/squadra/driver` (lib/authoring/squadra/
  // bridge.js), and the playground, authoring-core and CLI bundles inline it.
  { label: 'Squadra library dist (ESM + .d.ts)', script: 'build-squadra-lib.js', uncommitted: true },
  // The shipped finish rules, written into base.finish.css from their recipes
  // (portable-packages §3.6). BEFORE feybon.css bundles that file, or a recipe edit would
  // reach the bundle one build late. The full package index runs later, after the catalogs
  // its reserved-class list reads.
  { label: 'finish presets (lib/base/base.finish.css)', script: 'build-packages-index.js', args: ['--finish-css-only'] },
  // The venue type rules, written into base.modifiers.css from lib/typography/venue-type.js, the table the design voice
  // also reads (#3829). BEFORE feybon.css bundles that file, for the same reason as the finish presets.
  { label: 'venue type rules (lib/base/base.modifiers.css)', script: 'build-venue-type.js' },
  // The plugin registry, BEFORE feybon.css: build-css reads its `styles.generated.js` for the
  // plugin slot, so running it after bundled a new plugin's stylesheet one build late — a freshly
  // scaffolded plugin's first `npm run build` shipped without its CSS (HARD RULE #25 checker). It is
  // also ahead of the bundles: lib/engine requires the registry, and the boundary parser imports
  // its grammar, so esbuild inlines both into every engine bundle.
  // engineering/decisions/2026-09-27-plugin-system.md.
  // The icons plugin's vocabulary and drawings, from its curation list and the pinned Tabler
  // package. BEFORE the registry: the registry requires each plugin's inline and services modules,
  // which require the vocabulary. engineering/decisions/2026-09-29-inline-icons.md § 7.
  { label: 'icons data (lib/plugins/icons)', script: 'build-icons-data.js' },
  // The avatars plugin's vocabulary and drawings, from its trait and part sources, for the same
  // reason: the registry requires its inline module, which requires the vocabulary.
  // engineering/decisions/2026-10-09-inline-avatars.md § 6.
  { label: 'avatars data (lib/plugins/avatars)', script: 'build-avatars-data.js' },
  // The code plugin's language table (every highlight.js language, its aliases and the grammars it
  // embeds), for the same reason: the registry requires the code plugin's render module, which
  // requires the table. engineering/decisions/2026-10-15-code-plugin.md § 4.3.
  { label: 'code languages (lib/plugins/code)', script: 'build-code-languages.js' },
  { label: 'plugin registry (lib/plugins)', script: 'build-plugin-registry.js' },
  // The marks rules, generated from the chart manifests. BEFORE feybon.css bundles
  // them, for the same one-build-late reason as the finish presets above.
  { label: 'chart finish rules (lib/plugins/chart-family/shared)', script: 'build-chart-finish-css.js' },
  { label: 'feybon.css', script: 'build-css.js', uncommitted: true },
  { label: 'feybon-default.css', script: 'build-default-bundle.js', uncommitted: true },
  // Must run BEFORE feybon-runtime.js / feybon.js — those bundles
  // `require()` these generated catalogs directly (esbuild inlines them at
  // bundle time). The stage catalog is the single source of the stage-cell
  // classification the masthead kernel reads (stage-cell classification, step A).
  { label: 'stage catalog (lib/forms/cell/masthead)', script: 'build-stage-catalog.js' },
  // The palette picker's groups + swatches, baked from palettes/*.manifest.json — the
  // docs bundle can't fs-load 32 manifests at runtime.
  { label: 'theme catalog (docs studio palettes)', script: 'build-theme-catalog.js' },
  // The Studio chat's tool catalog, compiled from lib/use-cases/*/*.use-case.json (one manifest per
  // tool). Committed: mastro-agent.ts and chat-actions.ts import it as ordinary modules.
  // engineering/decisions/2026-11-17-use-case-layer.md §3.4.
  { label: 'use-case catalog (studio chat tools)', script: 'build-use-cases.js' },
  // The one index of every shipped package (lib/packages/), walked through the package
  // spine. Committed, like the catalogs around it: later phases import it as a module.
  { label: 'package index (lib/packages)', script: 'build-packages-index.js' },
  { label: 'axis-DOM catalog (lib/runtime)', script: 'build-axis-dom-catalog.js' },
  // The Guide's rendered-part catalog, baked from every manifest's `handles` block. Committed
  // rather than uncommitted: `present-guide.ts` imports it as an ordinary module, so a missing
  // file is a docs-site build error rather than a degraded feature.
  { label: 'guide handles (docs studio)', script: 'build-guide-handles.js' },
  // The skill index: design/skills/*.md front matter → index.json (the Studio chat's read_guide
  // topics), the README table and .claude/skills/feybon-*. Committed: the Studio imports
  // index.json as a module, and Claude Code discovers .claude/skills from the checkout.
  { label: 'skill index (design/skills)', script: 'skill-index.js' },
  // The design kit: design/kit/src → committed design/kit/skills (the Studio chat reads them) and
  // dist/design-kit (published to Laticent/skills as plugins/design). --check gates only the committed half.
  { label: 'design kit (design/kit/skills, dist/design-kit)', script: 'build-design-kit.mjs' },
  // dist/ui-kit (published to Laticent/kits as ui/ by build-kit-repos.mjs): the kit's tokens.css, assembled from
  // the one source the site runs (docs/src/components/ui/tokens.css). Before the kit-repos step reads dist/.
  { label: 'ui kit (dist/ui-kit)', script: 'build-ui-kit.mjs', uncommitted: true },
  // The command-center kit: engineering/kit (the agentic process as a project-agnostic plugin) →
  // dist/command-center-kit. --check validates the source: no leaks of this repo, budgets, links.
  { label: 'command-center kit (engineering/kit, dist/command-center-kit)', script: 'build-command-center-kit.mjs' },
  // The owner merge gate: one committed file inlined from the Cabina approval core and its two adapters
  // (tools/cabina/), because the hook runs it alone from origin/main. --check fails on a stale gate (cabina-core K2).
  { label: 'owner merge gate (.claude/hooks/owner-merge-gate.mjs, from tools/cabina)', script: 'build-merge-gate.mjs' },
  { label: 'chart dispatch registry (lib/plugins/chart-family/kinds)', script: 'build-chart-registry.js' },
  // Also ahead of the bundles: lib/export/image-set.js and lib/authoring/scorecard.js
  // `require()` this catalog and both are inlined by esbuild, and three docs-site
  // modules import it. It replaces nine hand-maintained rosters — see
  // engineering/decisions/2026-09-13-projected-rosters.md.
  { label: 'projection catalog (lib/core)', script: 'build-projection-catalog.js' },
  // Ahead of the bundles: the state-chart transform requires the generated
  // dagre IIFE at BUNDLE time, so a stale or missing file would be baked into
  // feybon-runtime.js and feybon.js rather than caught later.
  { label: 'dagre bundle (state-chart layout)', script: 'build-dagre-bundle.js', uncommitted: true },
  // The callout placer as source, for the export's serialized flowchart and state-chart passes. Ahead of the
  // bundles because feybon.js requires it at BUNDLE time, like the dagre string above.
  { label: 'callout placer bundle (flowchart, state-chart export)', script: 'build-callout-browser.js', uncommitted: true },
  // Ahead of the bundles for the same reason as dagre, and it used to sit 18 steps
  // LATER, next to build-player-core.js — its first-discovered consumer. player-core
  // is not its only one: feybon.js's graph reaches
  // lib/export/anima-player-bundle.generated.mjs too, so esbuild inlined it into
  // dist/feybon.js at step 8 and this step then rewrote it at step 26.
  // Measured on a real `npm run build`: the emulator was written 2.6s BEFORE the file
  // it contains. One build could not converge when an anima source changed — and
  // nothing caught it, because dist/ is gitignored and `build:check
  // --exclude-uncommitted` skips the emulator by design.
  { label: 'anima-player bundle (engine export)', script: 'build-anima-player.js', uncommitted: true },
  // The chart reveal (Cenno + the shared chart model) for the exported player, injected only when a deck
  // carries a chart detail (engineering/decisions/2026-11-16-cenno-popover-library.md §7). Like the Anima
  // bundle above, player-core imports the generated string, so it builds before anything that bundles it.
  { label: 'chart-reveal player bundle (engine export)', script: 'build-chart-reveal-player.js', uncommitted: true },
  // The shared control layer's player copy (lib/ui/README.md). COMMITTED, unlike the bundles around it: a short
  // multi-line JSON module with no inlined dependencies, so it neither conflicts nor goes stale on a Dependabot
  // bump. player-core imports it, so it builds before anything that bundles player-core.
  { label: 'control layer (lib/ui, Studio + player)', script: 'build-controls.js' },
  // The Guide for narrated exports, ahead of the emulator for the anima bundle's reason: the
  // emulator's graph reaches lib/export/player-core.mjs, which imports this generated file. It
  // reads SOURCES, never the background library dists, so it has no join to wait on.
  { label: 'guide-player bundle (engine export)', script: 'build-guide-player.js', uncommitted: true },
  // Ahead of the emulator bundle for the same reason as the two above: the emulator
  // dynamic-imports lib/export/speech-projection-bundle.generated.mjs (the caption
  // projection it evaluates inside its own Chromium page), so esbuild inlines it at
  // bundle time and a stale file would be baked into dist/feybon.js.
  { label: 'speech-projection bundle (engine export)', script: 'build-speech-projection-bundle.js', uncommitted: true },
  // Trama, the graph-chart library (2026-09-27-trama-graph-chart-library.md). FOREGROUND and
  // ahead of the runtime and the emulator, which both bundle `@laticent/trama` from this
  // dist/: as a background step it would be joined only at player-core, far too late.
  { label: 'Trama library dist (ESM + .d.ts)', script: 'build-trama-lib.js', uncommitted: true },
  // Calco, the office-export library (2026-10-06-calco-office-export-library.md). FOREGROUND
  // and ahead of the emulator, which bundles `@laticent/calco` from this dist/.
  { label: 'Calco library dist (ESM + .d.ts)', script: 'build-calco-lib.js', uncommitted: true },
  { label: 'feybon-runtime.js', script: 'build-runtime.js', uncommitted: true },
  { label: 'feybon.js', script: 'build-cli.js', uncommitted: true },
  // The shared PDF writer the CLI injects into its own Chrome (the Studio imports the same
  // modules through Vite). dist/ only: ~1.8 MB is too large to commit. See
  // engineering/decisions/2026-09-27-studio-export-one-engine.md.
  { label: 'PDF writer bundle (dist/feybon-pdf-compose-min.js)', script: 'build-pdf-compose.js', uncommitted: true },
  // The Studio's built-in decks' page counts, measured by the CLI's PDF render above and committed with each deck's
  // fingerprint (owner, 2026-12-22, event bad7dac7). A plain build renders only a deck whose fingerprint is missing;
  // --check compares fingerprints and needs no browser.
  { label: 'built-in deck pages (docs/src/components/studio/builtin-pages.json)', script: 'build-builtin-pages.mjs' },
  { label: 'VS Code snippets', script: 'build-snippets.js' },
  { label: 'per-component docs', script: 'build-layout-docs.js' },
  { label: 'doc portal (layouts.md/.json)', script: 'build-docs-portal.js', uncommitted: true },
  { label: 'forms catalog (dist/docs/forms.json)', script: 'build-forms.js', uncommitted: true },
  { label: 'concepts catalog (dist/docs/concepts.json)', script: 'build-concepts.js', uncommitted: true },
  { label: 'landing tokens (docs site)', script: 'build-landing-tokens.js' },
  { label: 'spec pages (docs site)', script: 'build-spec-docs.js' },
  // The requirements page and the Trust pages, from engineering/requirements/requirements.yml (issue
  // #4109). `--check` also validates every cited path, test name, gate script and baseline key, so
  // they can't drift.
  { label: 'requirements and Trust pages (docs site)', script: 'build-requirements.js' },
  { label: 'playground bundle (docs site)', script: 'build-playground.js', uncommitted: true },
  { label: 'katex-provider bundle (docs site)', script: 'build-katex-provider.js', uncommitted: true },
  // Each plugin's data as its own on-demand script (feybon-plugin-<name>.js), split out of the
  // playground bundle the way KaTeX is: a deck that uses no icon never fetches the drawings.
  { label: 'plugin data bundles (docs site)', script: 'build-plugin-data-bundles.js', uncommitted: true },
  // Per-language highlight.js grammars for on-demand preview loading. After the
  // playground bundle only for log ordering — it reads node_modules, not the bundle.
  { label: 'hljs grammars (docs site)', script: 'build-hljs-languages.js', uncommitted: true },
  // The code formatter's browser half: an entry and one chunk per formatter, fetched only when the
  // author formats a block in that language (engineering/decisions/2026-10-15-code-plugin.md §6).
  { label: 'code-format bundle (docs site)', script: 'build-code-format.js', uncommitted: true },
  { label: 'theme-core bundle (docs site)', script: 'build-theme-core.js', uncommitted: true },
  { label: 'layout-core bundle (docs site)', script: 'build-layout-core.js', uncommitted: true },
  // The package spine for the Studio's zip import/export (package-zip.ts).
  { label: 'packages-core bundle (docs site)', script: 'build-packages-core.js', uncommitted: true },
  { label: 'authoring-core bundle (docs site)', script: 'build-authoring-core.js', uncommitted: true },
  { label: 'exemplar-core bundle (docs site)', script: 'build-exemplar-core.js', uncommitted: true },
  { label: 'standalone-core bundle (docs site)', script: 'build-standalone-core.js', uncommitted: true },
  { label: 'image-set-core bundle (docs site)', script: 'build-image-set-core.js', uncommitted: true },
  { label: 'a11y-textures bundle (docs site)', script: 'build-a11y-textures.js', uncommitted: true },
  { label: 'player-core bundle (docs site)', script: 'build-player-core.js', uncommitted: true },
  { label: 'player-prune bundle (docs site)', script: 'build-player-prune.js', uncommitted: true },
  // The FTT format package (2026-09-24-feybon-timing-track.md §6). Ordered before Cadenza,
  // which depends on it — though Cadenza's build inlines it from SOURCE (build-cadenza-lib.js),
  // so the two run in parallel with no join between them. What reads this dist/ is root CJS
  // (`require('@laticent/battuta')` from lib/core/), the emulator bundle, which inlines it, and an
  // npm publish.
  // Guardrail G1: the FTT JSON Schema is GENERATED from docs/src/lib/battuta/types.ts and
  // committed, so build:check fails when a type changes without it. Reads source only.
  { label: 'FTT JSON Schema (docs/src/lib/battuta/ftt.schema.json)', script: 'build-ftt-schema.js' },
  { label: 'Battuta library dist (ESM + .d.ts)', script: 'build-battuta-lib.js', uncommitted: true },
  // Cadenza's dist/ must exist on disk BEFORE read-along-core bundles it in.
  { label: 'Cadenza library dist (ESM + .d.ts)', script: 'build-cadenza-lib.js', uncommitted: true },
  { label: 'Vetrina library dist (ESM + .d.ts)', script: 'build-vetrina-lib.js', uncommitted: true },
  // Fuoco is a browser library (the Studio's focus hub); nothing at the root requires it, but it
  // publishes ./dist like its siblings, so it builds like them.
  { label: 'Fuoco library dist (ESM + .d.ts)', script: 'build-fuoco-lib.js', uncommitted: true },
  { label: 'Veduta library dist (ESM + .d.ts)', script: 'build-veduta-lib.js', uncommitted: true },
  // Cenno is a browser library (popovers; the player's chart detail cards); it publishes ./dist like its siblings.
  { label: 'Cenno library dist (ESM + .d.ts)', script: 'build-cenno-lib.js', uncommitted: true },
  // Cenno has no byte budget; its README carries a per-module size table instead, kept current here.
  { label: 'Cenno size table (README)', script: 'build-cenno-sizes.js' },
  { label: 'Filo library dist (ESM + .d.ts)', script: 'build-filo-lib.js', uncommitted: true },
  { label: 'Suono library dist (ESM + .d.ts)', script: 'build-suono-lib.js', uncommitted: true },
  // Tavola is a browser library (the Studio's live collaboration); nothing at the root
  // requires it, but it publishes ./dist like its siblings, so it builds like them.
  { label: 'Tavola library dist (ESM + .d.ts)', script: 'build-tavola-lib.js', uncommitted: true },
  { label: 'read-along-core bundle (docs site)', script: 'build-read-along-core.js', uncommitted: true },
  // Capability index — reads package.json scripts + tools/ headers (source,
  // not built artifacts), so order-independent; grouped with the generators.
  // Curated categorical on-canvas ink — regenerates the --cat-N-text block in each
  // palette from that palette's own mark cycle (hue + chroma held, lightness solved
  // for AA). Reads theme SOURCE only, so it is order-independent; it must simply run
  // before anything that copies palettes/ into dist/.
  { label: 'categorical on-canvas ink (palettes/*.css)', script: 'derive-cat-ink.js' },
  { label: 'chart categorical ink (palettes/*.css)', script: 'derive-chart-cat-ink.js' },
  // The deck lint ruleset's stamps (2026-11-13-squadra-replaces-lint-core.md §3.4): every rule in
  // lib/authoring/rules/ compiled strictly against its fixtures, and the digests the browser's
  // `@laticent/squadra/runtime` checks written to verified.generated.json. AFTER the Squadra dist and the
  // stage catalog: it loads both, and lint's vocabulary reads the generated pane and venue tables.
  { label: 'deck lint ruleset stamps (lib/authoring/rules/verified.generated.json)', script: 'build-squadra-stamps.js' },
  // The deck facts lockfile (engineering/decisions/2026-12-12-lente-deck-facts.md §3.3): every fact name in
  // lib/core/deck-facts.mjs locked with its tier and type; --check refuses a dropped or re-typed name that is not retired.
  { label: 'deck facts lockfile (lib/core/deck-facts.lock.json)', script: 'build-deck-facts-lock.js' },
  // THE GENERATED INDEXES — `uncommitted` + `validates`. The first three are generated from a folder
  // of one-file-per-item sources (tools/ headers + package.json scripts, the decision notes, the gotcha
  // topic files) into dist/engineering/; the code map, the conformance checklist and the contracts
  // index below follow the same rule from their own sources. None is committed: a committed index is a
  // file every PR that adds an item rewrites, so two unrelated PRs collide on it
  // (engineering/decisions/2026-10-09-generated-indexes-uncommitted.md).
  //
  // `validates` is the half that keeps them gated. `build:check` skips `uncommitted`
  // steps, because their output is not on disk to compare against; a step that is ALSO
  // `validates` still runs there, because its `--check` reads only its SOURCES (is every
  // tool described? is every note's front-matter valid? is any row over its cap?) and
  // never its output. A new generated index is `uncommitted: true, validates: true` and a
  // `--check` that reads sources only. test/unit/tools/uncommitted-steps.test.js holds the
  // TAGS; the decision and gotcha index tests run their --check with no output on disk.
  { label: 'capability index (dist/engineering/capabilities.md)', script: 'build-capabilities.js', uncommitted: true, validates: true },
  // The code map — one line per folder, code part, plugin and workspace library, from PARTS in
  // tools/structure.js, the plugin and library manifests, and its own FOLDERS table. --check
  // reads those sources and the tracked file list only.
  { label: 'code map (dist/engineering/codemap.md)', script: 'build-codemap.js', uncommitted: true, validates: true },
  // §0c's split-treatment table — renders TREATMENTS (lib/core/split-facts.js) into
  // the split decision note. Reads manifests + that map; order-independent.
  { label: 'split treatments (§0c of the split decision note)', script: 'build-split-treatments.js' },
  // Decision-doc index — reads each note's front-matter; order-independent.
  { label: 'decision index (dist/engineering/decisions.md)', script: 'build-decisions-index.js', uncommitted: true, validates: true },
  // Gotchas symptom index — reads the entry headings in engineering/gotchas/;
  // order-independent, same as the decision index above.
  { label: 'gotchas index (dist/engineering/gotchas.md)', script: 'build-gotchas-index.js', uncommitted: true, validates: true },
  // Derived from lib/core/deck-settings.js (+ the lint vocab); --check builds it in memory and
  // fails on a table row the schema cannot express.
  { label: 'front-matter JSON Schema (dist/schemas/front-matter.schema.json)', script: 'build-front-matter-schema.js', uncommitted: true, validates: true },
  // The conformance checklist and live matrix, from lib/conformance/kinds/; --check validates
  // every contract's shape (npm test runs the clauses themselves).
  { label: 'conformance checklist (dist/engineering/conformance.md)', script: 'build-conformance.js', uncommitted: true, validates: true },
  // The standing contracts index, from engineering/requirements/requirements.yml: each non-functional
  // requirement and the decision note that set it (issue #4109, option B). --check builds it in memory
  // and fails on a contract that names no decision note or HARD RULE, or cites one that does not exist.
  { label: 'contracts index (dist/engineering/contracts.md)', script: 'build-contracts.js', uncommitted: true, validates: true },
  // Last — it indexes the finished dist/ folder, so every other artifact
  // must already be (re)written before it runs.
  // The copy-and-go Marp kit. Runs LATE: it copies dist/feybon-min.css,
  // dist/palettes-min/, dist/feybon-runtime-min.js and dist/fonts/, so every one of
  // those must already be fresh. Before dist README, which indexes dist/.
  // The verbatim MIT + OFL texts every Marp shipper copies (#1354). Reads assets/licenses/
  // only; it sits here because the kit below copies it.
  { label: 'third-party licenses (dist/THIRD-PARTY-LICENSES.txt)', script: 'build-third-party-licenses.js', uncommitted: true },
  // The engine stylesheet as a Marp bundle ships it, and the fonts it asks for, worked out once here instead of on every
  // export (lib/export/marp-bundle.js `MARP_SHEET`). Reads dist/feybon-min.css, so after it.
  { label: 'Marp-prepared stylesheet (dist/feybon-marp-min.css)', script: 'build-marp-sheet.js', uncommitted: true },
  // The Feybon stylesheet as Marp for VS Code shapes it (packed by marp-core, a devDependency of this step only), linked by a
  // Marp deck so the VS Code preview stops re-processing 1.1 MB of theme on every keystroke. Reads dist/feybon-min.css and
  // dist/palettes-min/, so after them; before the kit and the bundle, which ship it.
  { label: 'VS Code-shaped stylesheet (dist/feybon-vscode-min.css)', script: 'build-marp-vscode-css.js', uncommitted: true },
  { label: 'marp kit (dist/marp-kit)', script: 'build-marp-kit.js', uncommitted: true },
  // Reads the docs-portal / forms / concepts output, so it must follow them.
  { label: 'agent kit (dist/agent-kit)', script: 'build-agent-kit.mjs', uncommitted: true },
  { label: 'dist README', script: 'build-dist-readme.js', uncommitted: true },
];

// The slowest steps (non-incremental `tsc --emitDeclarationOnly`). Their only
// ordering dependency is on the steps that BUNDLE their dist/ — today
// build-cli.js, build-player-core.js and build-read-along-core.js, all of which reach
// Cadenza's (see JOIN_BEFORE_SCRIPTS below; this comment claimed read-along-core
// was the only one, and it was wrong). Run them in the background as soon as the
// pipeline starts; join right before the first step that consumes one. Each -lib
// script stages into its own `${dist}.tmp` sibling and touches only its own lib
// dir, so the five run collision-free.
// Conservative scope: just these library dists, not a full 26-step dependency-tier
// reorg (the other steps' temp-path usage across all 26 scripts isn't
// audited, so parallelizing further risks output collisions this narrow slice
// avoids by construction).
const BACKGROUND_LABELS = new Set([
  'Battuta library dist (ESM + .d.ts)',
  'Cadenza library dist (ESM + .d.ts)',
  'Vetrina library dist (ESM + .d.ts)',
  'Suono library dist (ESM + .d.ts)',
]);

// EVERY foreground step that bundles a background step's output in. Whichever
// comes first in STEPS order does the joining; the rest are no-ops, since
// awaiting a settled promise costs nothing.
//
// This was a single script — read-along-core — on the claim that the four library
// dists "have no ordering dependency on anything EXCEPT read-along-core". That was
// false, and silently so: build-player-core.js bundles `@laticent/cadenza`, whose
// entry IS docs/src/lib/cadenza/dist/index.mjs (esbuild inlines it — the marker is
// in docs/src/playground/player-core.generated.js), and player-core runs SIX steps
// ahead of the join. Nothing made it wait, so it read a file a live child process
// could be rewriting. It happens to win today by 5.7s of scheduling luck (measured:
// cadenza dist written 13:20:43.665, player-core 13:20:49.325) — a slower tsc, a
// colder container, or one step moved earlier flips it. The same dependency, in its
// serial form, is already on the record: the bootstrap loop below hit
// `Could not resolve "@laticent/cadenza"` for exactly this reason.
//
// build-cli.js joined the set when the CLI bundle began inlining `@laticent/battuta` and
// `@laticent/cadenza` (tools/build-cli.js INLINE_PACKAGES): it now reads both dists, and it
// runs ahead of player-core, so it is the first consumer and the one that does the joining.
const JOIN_BEFORE_SCRIPTS = new Set(['build-cli.js', 'build-player-core.js', 'build-read-along-core.js']);

// Which steps a run covers. `--only-uncommitted` writes the built-not-committed half;
// `--exclude-uncommitted` (build:check) checks the committed half PLUS every `validates`
// step, whose --check reads only its sources (see the three indexes in STEPS).
// test/unit/tools/uncommitted-steps.test.js pins this.
function scopeSteps({ onlyUncommitted = false, excludeUncommitted = false } = {}) {
  if (onlyUncommitted) return STEPS.filter((s) => s.uncommitted);
  if (excludeUncommitted) return STEPS.filter((s) => !s.uncommitted || s.validates);
  return STEPS;
}

// ── Step deadline and heartbeat ────────────────────────────────────────────────────────────────────
// A step that never exits used to hang the build silently until the CI job's own cap cancelled it, naming nothing:
// merge-queue run 51949338421, job "integration (node 22, shard 3/5)", sat in `npm run build` from 12:45:00 until the
// 30-minute cap at 13:13:05, while the same step took 1.5 to 2.3 min on the other four shards, and GitHub kept no log
// of the cancelled job. Two things hid the culprit: no step had a deadline, and a background step's output is buffered
// until it exits, so a stuck one prints nothing at all.
//
// So every step now runs under a deadline. On expiry the build prints the step's label and whatever it printed so far,
// kills it and the processes under it, kills every other running step too, and exits 1, from the deadline itself, so
// `main` needs no timeout branch. A heartbeat line every HEARTBEAT_S names each step that has run longer than that,
// so even a log cut off by a job cap names the culprit. It is prefixed `build: still running:`, not `▸ `, so a log
// parser that reads `▸ ` lines as step starts does not read it as one.
//
// The deadline is sized from measured step times, for the slowest runner, not picked small. Measured 2026-12-26 over
// the green build logs of 23 integration jobs (4 merge-queue runs, ubuntu-24.04), 2 platform-suite harness jobs
// (macos-26) and 1 build-windows job (windows-2025): the slowest single step anywhere was the ownership guard, 82 s on
// macOS (55 s on Windows, 44 s on Ubuntu); the slowest generator, the VS Code-shaped stylesheet, 35 s; the background
// tsc steps, at most 36 s; a whole build at most 181 s. 600 s is 7x the slowest step on the slowest runner, and still
// leaves a 30-minute job time to report. Not measured: a cold-tree bootstrap, and build-builtin-pages.mjs when it
// renders (only on a changed built-in deck); each is one step at a time, far under 600 s when run here.
// FEYBON_BUILD_STEP_DEADLINE_S overrides it for a machine slower than any measured (and for the deadline's own test).
const STEP_DEADLINE_S = positiveSeconds('FEYBON_BUILD_STEP_DEADLINE_S', 600);
const HEARTBEAT_S = positiveSeconds('FEYBON_BUILD_HEARTBEAT_S', 60);
// How long a background step's output pipes may stay open after it exits before the build stops reading them.
const EXIT_GRACE_MS = 5000;

// At most a day: setTimeout fires at once for a delay past 2^31-1 ms (24.8 days), which would fail every step.
function positiveSeconds(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!(Number.isFinite(n) && n > 0 && n <= 86400)) {
    throw new Error(`${name} must be a number of seconds above 0 and at most 86400, got "${raw}"`);
  }
  return n;
}

// The steps running now: child → { step, background, born, out }. The heartbeat and the abort read it.
const running = new Map();
// Set once a step is past its deadline. From then on no step settles, so `main` starts nothing more while the
// report is written and the process exits.
let aborting = false;

/** Kill `pid` and every process under it. A step's own children (tsc, esbuild, a browser) must not outlive it: one
 *  that holds the inherited stdout open keeps the CI step waiting after the build has exited. The tree is read once,
 *  so a process started after the read, or one that left the tree (setsid, a daemon), escapes. */
function killTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  // Read the whole tree before killing any of it: a killed parent's children are re-parented and drop out of it.
  const tree = descendants(pid).map((p) => p.pid);
  for (const p of [pid, ...tree]) {
    try { process.kill(p, 'SIGKILL'); } catch { /* already gone */ }
  }
}

function abortAll() {
  for (const child of running.keys()) killTree(child.pid);
}

function heartbeat() {
  const now = Date.now();
  const slow = [...running.values()].filter((r) => now - r.born >= HEARTBEAT_S * 1000);
  if (!slow.length) return;
  const list = slow.map((r) => `${r.step.label}${r.background ? ' (background)' : ''}, ${Math.round((now - r.born) / 1000)} s`);
  process.stderr.write(`build: still running: ${list.join('; ')}\n`);
}

/**
 * Run one step's generator under the deadline. Resolves `{ ok, out }` once it exits. A step past its deadline never
 * resolves: the build reports it, kills every running step and exits 1.
 * A foreground step inherits stdio. A background step's stdout and stderr are buffered into `out`, not inherited, so
 * its lines can't interleave with the serial steps' console lines; the caller prints `out` at a step boundary.
 */
function runStep(step, check, { background = false } = {}) {
  const args = [path.resolve(__dirname, step.script), ...(step.args || [])];
  if (check) args.push('--check');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: background ? ['inherit', 'pipe', 'pipe'] : 'inherit' });
    const run = { step, background, born: Date.now(), out: '' };
    running.set(child, run);
    if (background) {
      child.stdout.on('data', (d) => { run.out += d; });
      child.stderr.on('data', (d) => { run.out += d; });
    }
    let settled = false;
    const settle = (ok) => {
      if (settled || aborting) return;
      settled = true;
      clearTimeout(deadline);
      running.delete(child);
      resolve({ ok, out: run.out });
    };
    const deadline = setTimeout(() => {
      if (aborting) return; // another step's deadline is already reporting and exiting
      aborting = true;
      const others = [...running.values()].filter((r) => r !== run).map((r) => r.step.label);
      abortAll();
      // Exit only once the report is written: on macOS a pipe write is async, and process.exit would cut it short.
      process.stderr.write(
        `\nbuild aborted: step "${step.label}"${background ? ' (background)' : ''} ran past its ${STEP_DEADLINE_S} s ` +
          `deadline (${path.relative(ROOT, args[0])}), so it is hung.\n` +
          (background ? `Its output so far:\n${run.out || '(nothing)\n'}` : '') +
          (others.length ? `Also killed, still running: ${others.join('; ')}.\n` : ''),
        () => process.exit(1),
      );
    }, STEP_DEADLINE_S * 1000);
    // A step that never started or died by a signal prints nothing itself: say so, in its buffered output when it ran in
    // the background, on stderr when it ran in the foreground (whose `out` nobody prints).
    const tell = (r) => {
      const line = `[${step.script}] ${describeExit(r)}\n`;
      if (background) run.out += line;
      else process.stderr.write(line);
    };
    child.on('error', (error) => {
      tell({ error });
      settle(false);
    });
    child.on('exit', (code, signal) => {
      if (signal && !aborting) tell({ status: code, signal }); // an abort's own kills are already reported
      // The step has exited, so it is not hung, and its pid may be reused: no deadline and no kill from here on.
      clearTimeout(deadline);
      running.delete(child);
      if (!background) return settle(code === 0);
      // A background step's last output can arrive after 'exit', so wait for 'close'. A process the step started can
      // hold the pipe open after the step exits; past EXIT_GRACE_MS, stop reading and take the exit code.
      const grace = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        settle(code === 0);
      }, EXIT_GRACE_MS);
      child.once('close', () => {
        clearTimeout(grace);
        settle(code === 0);
      });
    });
  });
}

/** Print a finished background step's buffered output, under its label. */
function flushBackground(step, out) {
  if (out) process.stdout.write(`\n▸ ${step.label} (background)\n${out}`);
}

async function main(argv) {
  const check = argv.includes('--check');
  // --exclude-uncommitted: skip the generators whose outputs are NOT COMMITTED
  // (dist/, the docs-site bundles — see .gitignore). This is not an optimization,
  // it is what keeps the gate meaningful.
  //
  // The gate's question is "did you commit the regenerated artifacts you own?",
  // which can only be answered by comparing a FRESH generation against what is on
  // disk from the checkout. So CI must NOT run `npm run build` before it — that
  // would make everything on disk fresh and every check pass vacuously. But a CI
  // checkout has no dist/ at all now, so those generators would fail on a missing
  // file rather than a stale one. Skipping them is the correct scope: an artifact
  // that is never committed cannot be stale relative to anything.
  //
  // Each surviving generator keeps its OWN --check semantics, which is load-bearing:
  // the three index generators (`validates`) check their SOURCES and never read their
  // output, which is not committed. An earlier attempt at this scoping rebuilt the tree
  // and diffed it with git instead, which would override per-generator semantics like
  // that one.
  //
  // The tags were derived by MEASUREMENT — timestamp the tree, run each of the 39
  // generators alone, see what it writes — not by reading the build; that is how
  // build-theme-catalog.js was caught writing on both sides of the line.
  // test/unit/tools/uncommitted-steps.test.js re-asserts the partition.
  const excludeUncommitted = check && argv.includes('--exclude-uncommitted');

  // --only-uncommitted: generate ONLY the built-not-committed artifacts, and skip
  // the guard and preflight entirely. This exists to break a real chicken-and-egg
  // a cold checkout hits: the ownership guard reads dist/ CSS to know which tokens
  // are declared, and reads a generated docs bundle for the style-sink check — so
  // on a tree that has never been built it fails on the absence of the very files
  // this script exists to produce.
  //
  // CI uses it as a bootstrap: `npm ci` (whose `prepare` runs it) then `build:check`. That order
  // matters and is the whole point — building EVERYTHING first would rewrite the
  // committed artifacts too, so the freshness check after it would compare fresh
  // against fresh and pass vacuously. Generating only the uncommitted half gives
  // the guard its inputs while leaving the committed half exactly as checked out,
  // which is the state the gate needs to judge.
  const onlyUncommitted = argv.includes('--only-uncommitted');

  const steps = scopeSteps({ onlyUncommitted, excludeUncommitted });
  const mode = check ? 'check' : 'build';
  const scope = excludeUncommitted
    ? `${steps.length} committed artifacts and source validators (${STEPS.length - steps.length} built-not-committed skipped)`
    : `${steps.length} artifacts`;
  process.stdout.write(`Feybon ${mode}: ${scope} behind the ownership gate.\n\n`);
  setInterval(heartbeat, HEARTBEAT_S * 1000).unref();

  // SELF-BOOTSTRAP. The ownership guard below reads dist/ CSS to know which tokens
  // are declared, and a generated docs bundle for the HARD RULE #22 style-sink
  // check. Those are built, not committed — so on a tree that has never been built
  // the guard fails on the ABSENCE of the very files this script exists to produce,
  // and its error tells you to delete a security allowlist entry rather than to
  // build.
  //
  // This was originally handled by making every caller run `build:uncommitted`
  // first. That was the wrong shape and it shipped broken: five CI jobs, the
  // pre-push hook, the release workflow and the SessionStart hook all call plain
  // `npm run build` or `npm run build:check`, and every one of them was red on a
  // cold checkout. An ordering invariant spread across ten surfaces, enforced by
  // nobody, is a defect generator. It lives here instead, once.
  //
  // Only the UNCOMMITTED steps run: generating the committed artifacts too would
  // make a subsequent --check compare fresh against fresh and pass vacuously.
  //
  // CONSTRAINT this creates, and it is load-bearing: an uncommitted step may not
  // depend on a COMMITTED step's output being freshly generated, because the
  // bootstrap skips those. Today that holds — build-player-core.js AND
  // build-cli.js both need build-anima-player.js's
  // lib/export/anima-player-bundle.generated.mjs, and since 2026-12-14 that step is
  // itself uncommitted (with the chart-reveal, guide and speech-projection bundles). The bootstrap
  // builds it, in step order, ahead of both, whenever one of GUARD_INPUTS is missing, and the four
  // bundles are listed there for exactly that. If a dependency of an uncommitted
  // step is ever moved out of git, bootstrap it here too.
  // Segno's dist too: the guard loads lint-core, which reads every inline-code directive
  // through `@laticent/segno/read` and `@laticent/segno/values` (Segno phase 2), so without
  // them the guard dies on a require. Every entry lib/ requires is listed, not just the
  // barrel: a tree built before an entry existed has index.mjs and lacks the new one.
  const GUARD_INPUTS = [
    'dist/feybon.css',
    // The four export player bundles (built, not committed since 2026-12-14). A pull or checkout that untracks
    // them deletes them from a tree whose dist/ is already built, and the guard's mark-identity census lists two
    // of them, so without these entries the guard fails before any step could rebuild them.
    'lib/export/anima-player-bundle.generated.mjs',
    'lib/export/chart-reveal-player-bundle.generated.mjs',
    'lib/export/guide-player-bundle.generated.mjs',
    'lib/export/speech-projection-bundle.generated.mjs',
    'docs/src/playground/player-core.generated.js',
    'docs/src/lib/segno/dist/index.mjs',
    'docs/src/lib/segno/dist/read.mjs',
    'docs/src/lib/segno/dist/values.mjs',
    // The guard loads the transformer registry, whose collage transform requires
    // `@laticent/mosaico` (2026-10-16-mosaico-layout-library.md).
    'docs/src/lib/mosaico/dist/index.mjs',
    // …and the image layout's shape reads picture headers through `@laticent/lastra` (2026-11-13-image-library.md).
    'docs/src/lib/lastra/dist/index.mjs',
    // …and picture callouts read addresses through `@laticent/cartiglio/address` (2026-12-09-image-callouts.md).
    'docs/src/lib/cartiglio/dist/index.mjs',
    'docs/src/lib/cartiglio/dist/address.mjs',
    // …and the split kernels require `@laticent/fluido` (2026-10-27-fluid-layout-library.md).
    'docs/src/lib/fluido/dist/index.mjs',
    // …and lint-core's fix path requires `@laticent/squadra/driver` (2026-10-26-squadra-lint-library.md).
    'docs/src/lib/squadra/dist/driver.mjs',
    // …and the deck ruleset's stamps step compiles with the main entry, and the entry loads the runtime and the
    // Markdown language (2026-11-13-squadra-replaces-lint-core.md), so a dist built before those entries is cold.
    'docs/src/lib/squadra/dist/index.mjs',
    'docs/src/lib/squadra/dist/markdown.mjs',
    'docs/src/lib/squadra/dist/runtime.mjs',
  ];
  if (!onlyUncommitted && GUARD_INPUTS.some((f) => !fs.existsSync(path.join(ROOT, f)))) {
    process.stdout.write('▸ cold tree — generating the built-not-committed artifacts first\n');
    // BACKGROUND_LABELS first, and this is a dependency, not a speed-up. The main
    // pipeline starts the workspace-library dists in the background early and
    // joins them at build-read-along-core.js; a naive in-order serial loop here
    // instead ran build-player-core.js BEFORE build-cadenza-lib.js, and player-core
    // bundles `@laticent/cadenza`, whose entry IS that dist. It failed with
    // `Could not resolve "@laticent/cadenza"` on a genuinely cold tree — and only
    // there, because any previously-built dist/ hid it.
    const bootstrapOrder = [
      ...STEPS.filter((x) => x.uncommitted && BACKGROUND_LABELS.has(x.label)),
      ...STEPS.filter((x) => x.uncommitted && !BACKGROUND_LABELS.has(x.label)),
    ];
    for (const step of bootstrapOrder) {
      if (!(await runStep(step, false)).ok) {
        process.stderr.write(`\nbuild aborted: bootstrap step ${step.label} failed.\n`);
        return 1;
      }
    }
    process.stdout.write('\n');
  }

  // Gate first — a collision fails before anything is (re)generated. Skipped under
  // --only-uncommitted, which runs precisely to give this guard the files it reads.
  if (!onlyUncommitted) {
  process.stdout.write(`▸ ${GUARD.label}\n`);
  // The guard runs in the caller's MODE. It is the only step invoked this way, and the
  // reason is narrow: its dist/ verbatim-copy arm (checkVerbatimDistCopies) must fail a
  // `--check` and must NOT fail a plain `build`, because `build` is the repair — it
  // regenerates the copy the arm is complaining about. Blocked in both modes, a drifted
  // kit is unfixable: the guard aborts the build that would fix it, which is exactly what
  // happened the first time this arm was wired in. Every other arm is mode-blind — traced:
  // check-ownership.js reads `process.argv` in exactly three places, `--json`, checkHandoffs' default and this arm's
  // default — and
  // ignores the flag; the PREFLIGHT gates below stay plain, as their own comment says.
  if (!(await runStep(GUARD, check)).ok) {
    process.stderr.write('\nbuild aborted: ownership guard failed.\n');
    return 1;
  }

  }

  // Read-only preflight gates (font parity, …) — fail before generating.
  for (const gate of onlyUncommitted ? [] : PREFLIGHT.filter((g) => check || !g.checkOnly)) {
    process.stdout.write(`▸ ${gate.label}\n`);
    if (!(await runStep(gate, false)).ok) {
      process.stderr.write(`\nbuild aborted: ${gate.label} failed.\n`);
      return 1;
    }
  }

  // Kick the independent, slow steps off in the background now; everything
  // else still runs serially in its documented order.
  const backgroundSteps = steps.filter((s) => BACKGROUND_LABELS.has(s.label));
  const foregroundSteps = steps.filter((s) => !BACKGROUND_LABELS.has(s.label));

  // The background steps are only ever AWAITED at a join point. If scoping
  // removed every join step while leaving a background step in, nothing would
  // await it and its failure would be silently discarded — a check that passes
  // because it stopped looking. Today all five background steps AND both join
  // steps are built-not-committed, so they leave together and this never fires; it exists
  // because that is a coincidence of the current tags, not a property anyone
  // enforced, and the failure it guards is invisible.
  if (backgroundSteps.length && !foregroundSteps.some((s) => JOIN_BEFORE_SCRIPTS.has(s.script))) {
    process.stderr.write(
      `\nbuild aborted: ${backgroundSteps.length} background step(s) are in scope but no ` +
        `join step (${[...JOIN_BEFORE_SCRIPTS].join(', ')}) is, so their results would never be awaited. ` +
        'Fix the uncommitted tags in STEPS so a join step is in scope whenever a background step is.\n',
    );
    return 1;
  }
  // Each background result is printed once, at a step boundary: as soon as the step has finished, or at the join.
  const backgroundResults = backgroundSteps.map((step) => {
    const r = { step, done: null, printed: false };
    r.result = runStep(step, check, { background: true }).then((res) => { r.done = res; return res; });
    return r;
  });
  const flushFinished = () => {
    for (const r of backgroundResults) {
      if (r.done && !r.printed) { r.printed = true; flushBackground(r.step, r.done.out); }
    }
  };

  const failed = [];
  let joined = false;
  for (const step of foregroundSteps) {
    // Join at the FIRST consumer, once — a second pass would re-report the same
    // background failure and double-count it in `failed`.
    if (!joined && JOIN_BEFORE_SCRIPTS.has(step.script)) {
      joined = true;
      for (const r of backgroundResults) {
        if (!(await r.result).ok) failed.push(r.step.label);
      }
    }
    flushFinished();
    process.stdout.write(`\n▸ ${step.label}\n`);
    if (!(await runStep(step, check)).ok) failed.push(step.label);
  }
  flushFinished();

  process.stdout.write('\n');
  if (failed.length) {
    if (check) {
      process.stderr.write(
        `build:check FAILED — stale: ${failed.join(', ')}. Run \`npm run build\` and commit.\n`,
      );
    } else {
      process.stderr.write(`build FAILED — ${failed.join(', ')}.\n`);
    }
    return 1;
  }
  // SAY WHAT WAS MEASURED. This line used to read "all artifacts up to date" on every
  // run, including the `--exclude-uncommitted` one that is the ONLY way anybody invokes
  // it (`npm run build:check`) — so the gate's closing claim contradicted its own opening
  // line, which names the skipped half. A developer with a stale local dist/ read the
  // closing line, believed it, and spent a detour hunting the resulting unit failures in
  // their own diff (#2204). The scope is already computed for the header; print it here
  // too, and name the command that covers the rest.
  if (check) {
    process.stdout.write(
      excludeUncommitted
        ? `build:check OK — ${scope} are up to date. The built-not-committed artifacts were NOT checked; ` +
          '`npm run build:check:all` covers them.\n'
        : `build:check OK — ${scope} are up to date.\n`,
    );
  } else {
    process.stdout.write('build OK — all artifacts regenerated.\n');
  }
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => process.exit(code));

module.exports = { STEPS, GUARD, PREFLIGHT, BACKGROUND_LABELS, JOIN_BEFORE_SCRIPTS, scopeSteps, runStep, heartbeat, STEP_DEADLINE_S, HEARTBEAT_S };
