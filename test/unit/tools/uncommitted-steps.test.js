/**
 * The `uncommitted` tags on tools/build.js's STEPS.
 *
 * `npm run build:check` is `build.js --check --exclude-built-not-committed`: it skips the
 * generators whose outputs the rebuild workflow writes on `main`, because a PR
 * branch's bundles are legitimately stale against that PR's own source.
 *
 * THE DANGER THIS FILE EXISTS FOR. A step wrongly tagged `uncommitted` stops being
 * checked, and says nothing about it. That is a gate quietly getting smaller —
 * the failure mode is silence, which is why an earlier attempt rejected step
 * tagging altogether and rebuilt-and-diffed the tree instead. That alternative
 * was worse: it assumed every generator's `--check` IS a byte-diff, and the
 * index generators' checks validate SOURCES instead (their output is never
 * committed). Rebuilding and diffing the tree cannot express that.
 *
 * So the tags stay, and the drift risk is answered by ASSERTING THE PARTITION
 * here rather than by trusting whoever edits STEPS next. The tags themselves were
 * derived by measurement — timestamp the tree, run each of the 39 generators
 * alone, classify what it wrote — not by reading the build.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { STEPS, scopeSteps } = require('../../../tools/build.js');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');

/** True when git ignores the path — i.e. it is built, not committed. */
function isIgnored(p) {
  const r = spawnSync('git', ['check-ignore', '-q', p], { cwd: ROOT });
  return r.status === 0;
}

// Measured, one generator at a time. Every entry is a script whose ENTIRE write
// set lands inside the built-not-committed paths. Changing this list means re-measuring,
// not re-reasoning.
const EXPECTED_UNCOMMITTED = new Set([
  // Measured 2026-09-06 against a timestamped tree: its entire write set is
  // lib/core/dagre-bundle.generated.js, which .gitignore carries for the same
  // reason as the docs-site bundles — a 62KB minified bundle on one line makes
  // every concurrent PR conflict.
  'build-dagre-bundle.js',
  // Measured 2026-10-22 (touch a marker, run it alone, `find -newer`): its entire write set is
  // lib/core/callout-browser-bundle.generated.js, which .gitignore carries, the same contract as the dagre string.
  'build-callout-browser.js',
  // Measured 2026-12-09 (run it alone, `git status --ignored`): its entire write set is
  // lib/export/picture-callouts-page.generated.js, which .gitignore carries.
  'build-cartiglio-bundle.js',
  // Measured 2026-12-14 (touch a marker, run each alone, `find -newer`): each one's entire write set is its own
  // lib/export/*-bundle.generated.mjs, which .gitignore carries. chart-reveal writes only when the bytes change,
  // so its run against an up-to-date file wrote nothing; its OUT_FILE is its only write.
  'build-anima-player.js',
  'build-chart-reveal-player.js',
  'build-guide-player.js',
  'build-speech-projection-bundle.js',
  // Measured 2026-11-10 (touch a marker, run it alone, `find -newer`): its entire write set is dist/lattice-vscode-min.css,
  // dist/lattice-vscode-bundle-min.css, dist/lattice-vscode-stub.css and dist/lattice-vscode-bundle-stub.css, all under the
  // ignored dist/.
  'build-marp-vscode-css.js',
  // Measured 2026-11-30 (run it alone, `git status --ignored`): its entire write set is dist/lattice-marp-min.css and
  // dist/lattice-marp-min.json, under the ignored dist/.
  'build-marp-sheet.js',
  'build-css.js',
  'build-default-bundle.js',
  'build-runtime.js',
  'build-cli.js',
  'build-docs-portal.js',
  'build-forms.js',
  'build-concepts.js',
  'build-playground.js',
  'build-katex-provider.js',
  // Measured 2026-10-05: writes only docs/public/playground/lattice-plugin-<name>.js, beside the
  // KaTeX provider and covered by the same ignore rule.
  'build-plugin-data-bundles.js',
  // Measured 2026-10-15: writes only docs/public/playground/fmt/ (gitignored), the code
  // formatter's browser entry, its formatter chunks and their WebAssembly.
  'build-code-format.js',
  'build-hljs-languages.js',
  'build-theme-core.js',
  'build-layout-core.js',
  // Measured 2026-09-24: writes only docs/src/playground/packages-core.generated.js,
  // which .gitignore's docs/src/playground/*.generated.js covers.
  'build-packages-core.js',
  'build-authoring-core.js',
  'build-exemplar-core.js',
  'build-standalone-core.js',
  'build-image-set-core.js',
  'build-a11y-textures.js',
  'build-player-core.js',
  'build-player-prune.js',
  // Measured 2026-09-24: its whole write set is docs/src/lib/battuta/dist/, which docs/.gitignore's
  // `dist/` covers, exactly as it does for the four sibling library dists below.
  'build-battuta-lib.js',
  'build-cadenza-lib.js',
  'build-trama-lib.js',
  // Calco's write set is docs/src/lib/calco/dist/, covered by docs/.gitignore's `dist/`.
  'build-calco-lib.js',
  'build-vetrina-lib.js',
  // Its whole write set is docs/src/lib/fuoco/dist/, covered by docs/.gitignore's `dist/`.
  'build-fuoco-lib.js',
  // Its whole write set is docs/src/lib/veduta/dist/, covered by docs/.gitignore's `dist/`.
  'build-veduta-lib.js',
  // Its whole write set is docs/src/lib/cenno/dist/, covered by docs/.gitignore's `dist/`.
  'build-cenno-lib.js',
  // Measured 2026-12-09 against a timestamped tree: its whole write set is docs/src/lib/cartiglio/dist/,
  // covered by docs/.gitignore's `dist/`.
  'build-cartiglio-lib.js',
  // Its whole write set is docs/src/lib/filo/dist/, covered by docs/.gitignore's `dist/`.
  'build-filo-lib.js',
  // Its whole write set is docs/src/lib/mosaico/dist/, covered by docs/.gitignore's `dist/`.
  'build-mosaico-lib.js',
  // Its whole write set is docs/src/lib/lastra/dist/, covered by docs/.gitignore's `dist/`.
  'build-lastra-lib.js',
  // Its whole write set is docs/src/lib/fluido/dist/, covered by docs/.gitignore's `dist/`.
  'build-fluido-lib.js',
  // Its whole write set is docs/src/lib/squadra/dist/, covered by docs/.gitignore's `dist/`.
  'build-squadra-lib.js',
  'build-lente-lib.js',
  // Measured 2026-09-28: its whole write set is docs/src/lib/segno/dist/ (docs/.gitignore's
  // `dist/`); the committed notation.generated.ts is written by build-segno-grammar.js.
  'build-segno-lib.js',
  // Its whole write set is docs/src/lib/ordito/dist/, covered by docs/.gitignore's `dist/`.
  'build-ordito-lib.js',
  // Its whole write set is docs/src/lib/segno-languages/dist/, covered by docs/.gitignore's `dist/`.
  'build-segno-languages-lib.js',
  'build-suono-lib.js',
  // Its whole write set is docs/src/lib/tavola/dist/, covered by docs/.gitignore's `dist/`.
  'build-tavola-lib.js',
  'build-read-along-core.js',
  // Its write set is dist/THIRD-PARTY-LICENSES.txt, under the ignored dist/.
  'build-third-party-licenses.js',
  'build-marp-kit.js',
  'build-agent-kit.mjs',
  'build-dist-readme.js',
  // Measured 2026-09-27 against a timestamped tree: its whole write set is
  // dist/lattice-pdf-compose-min.js (the shared PDF writer the CLI injects), which
  // .gitignore's dist/ covers. Its esbuild entry is a temp file it deletes before exiting.
  'build-pdf-compose.js',
  // Measured 2026-10-09 against a timestamped tree, re-measured 2026-12-11 after the split:
  // each one's whole write set is a root page under dist/engineering/ (capabilities.md,
  // decisions.md, gotchas.md) and its page folder beside it. They are the
  // three generated INDEXES, and they are also `validates` — see the test below.
  'build-capabilities.js',
  'build-decisions-index.js',
  'build-gotchas-index.js',
  // Measured 2026-11-19 (touch a marker, run it alone, `find -newer`): its whole write set is
  // dist/engineering/codemap.md. A fourth index, also `validates`.
  'build-codemap.js',
  // Measured 2026-10-16: its whole write set is dist/schemas/front-matter.schema.json.
  'build-front-matter-schema.js',
  // Measured 2026-10-16: its whole write set is dist/engineering/conformance.md.
  'build-conformance.js',
  // Measured 2026-12-18 (touch a marker, run it alone, `find -newer`): its whole write set is
  // dist/engineering/contracts.md. An index, also `validates`.
  'build-contracts.js',
  // Measured 2026-12-21 (touch a marker, run it alone, `find -newer`): its whole write set is dist/ui-kit/, under the
  // ignored dist/. tools/build-kit-repos.mjs reads it in the publish workflow.
  'build-ui-kit.mjs',
]);

// Generators that write PR-owned artifacts. Listed explicitly, so that tagging
// one of them `uncommitted` — which would silently stop checking it — fails here
// instead of shipping.
const EXPECTED_PR_OWNED = new Set([
  'build-stage-catalog.js', // lib/forms/cell/masthead
  'build-theme-catalog.js', // lib/palette/edges.generated.mjs AND the palette catalog
  'build-use-cases.js', // chat-tools.generated.ts + chat-tool-tiers.generated.ts, compiled from lib/use-cases manifests
  // Re-measured 2026-10-07: its whole write set is lib/packages/packages.generated.json,
  // lib/finishes/builtin-finishes.generated.js, lib/motion/scenes.generated.js,
  // lib/base/base.finish.css and lib/packages/reserved-classes.generated.js, all tracked —
  // the spine's registry, the finish register and the Studio's shipped-motion list read them.
  'build-packages-index.js', // lib/packages
  'build-venue-type.js', // lib/base/base.modifiers.css (its GENERATED VENUE TYPE region)
  'build-axis-dom-catalog.js', // lib/runtime
  // Measured 2026-09-21 against a timestamped tree: its whole write set is
  // docs/src/components/studio/guide-handles.generated.ts, which git tracks — the Guide
  // imports it as an ordinary module, so a missing file is a docs build error.
  'build-guide-handles.js', // docs/src/components/studio
  // Measured 2026-11-13: its whole write set is lib/authoring/rules/verified.generated.json, which git tracks — the
  // browser's Squadra runtime loads a deck rule only against the digest it holds.
  'build-squadra-stamps.js', // lib/authoring/rules
  'build-deck-facts-lock.js', // lib/core/deck-facts.lock.json
  'skill-index.js', // design/skills/index.json + README table + .claude/skills/lattice-*
  // Writes committed design/kit/skills + design/kit/index.json (the Studio chat imports them) AND
  // the built-not-committed dist/design-kit; --check gates only the committed half, so it is PR-owned.
  'build-design-kit.mjs', // design/kit
  // Measured 2026-12-09 (touch a marker, run it alone, `find -newer`): its whole write set is the ignored
  // dist/command-center-kit/. But its --check validates the committed engineering/kit/ sources (leaks,
  // budgets, links, manifest), so tagging it uncommitted would drop that gate from build:check: PR-owned.
  'build-command-center-kit.mjs', // engineering/kit (validated), dist/command-center-kit (written)
  // Measured 2026-12-13 (run it alone, `git status`): its whole write set is .claude/hooks/owner-merge-gate.mjs,
  // which git tracks — the hook runs it from origin/main — so it is PR-owned.
  'build-merge-gate.mjs', // .claude/hooks/owner-merge-gate.mjs
  'build-chart-registry.js', // lib/plugins/chart-family/shared/chart-registry.generated.js
  'build-chart-finish-css.js', // lib/plugins/chart-family/chart-family.styles.generated.css
  // Measured 2026-09-27: writes exactly lib/plugins/grammar.generated.mjs and
  // lib/plugins/registry.generated.js, both tracked.
  'build-plugin-registry.js',
  // Measured 2026-10-05: writes lib/plugins/icons/icons.{vocab,data}.generated.js, both tracked —
  // the registry and the engine require them.
  'build-icons-data.js',
  // Measured 2026-10-09 against a timestamped tree: writes exactly
  // lib/plugins/avatars/avatars.{vocab,data}.generated.js, both tracked — the registry and the
  // engine require them, as they do the icons'.
  'build-avatars-data.js',
  // Measured 2026-10-15 against a timestamped tree: writes exactly
  // lib/plugins/code/shared/languages.generated.js, which git tracks — the code plugin's
  // highlighter requires it, so the engine does.
  'build-code-languages.js',
  'build-projection-catalog.js', // lib/core/projection-catalog.generated.mjs
  // Measured 2026-11-16 against a timestamped tree: its whole write set is docs/src/lib/cenno/README.md
  // (the per-module size table between its markers), which git tracks, and only when the table changed.
  'build-cenno-sizes.js',
  // Measured 2026-12-14 against a timestamped tree: its whole write set is lib/ui/controls.generated.mjs, which git
  // tracks (player-core imports it), and only when the control layer's CSS changed.
  'build-controls.js',
  // Measured 2026-09-28: writes exactly docs/src/lib/segno/notation.generated.ts, which git
  // tracks — the docs site and Vitest import it. Since Segno phase 3 (2026-10-06) also
  // lib/core/flowchart-row.generated.js, tracked too: `splitRow` requires it; and since phase 3's
  // list text (2026-10-06) lib/core/list-text.generated.js, which the checks plugin's leading reader (lib/core/checks-leading.js) requires.
  // Since followup 2718-p3 (2026-10-16) also docs/src/lib/segno/notation-plain.generated.ts, tracked:
  // notation.ts imports it.
  'build-segno-grammar.js', // docs/src/lib/segno, lib/core
  // Measured 2026-12-01: its whole write set is docs/src/lib/setting-labels.generated.ts, which git
  // tracks: the Studio's copy of each key's display name, which build:check compares (§D3).
  'build-setting-labels.js', // docs/src/lib
  'build-snippets.js', // .vscode
  'build-layout-docs.js', // lib/layouts/**/*.docs.md
  'build-landing-tokens.js', // docs/src/styles
  'build-spec-docs.js', // docs/src/content/docs/spec
  // Its whole write set is docs/src/content/docs/reference/requirements.md, which git tracks: the
  // requirements page, which build:check compares and validates (issue #4109).
  'build-requirements.js', // docs/src/content/docs/reference
  // Measured 2026-09-24: its whole write set is docs/src/lib/battuta/ltt.schema.json, which git
  // tracks — it is the generated half of guardrail G1, and build:check must compare it.
  'build-ltt-schema.js', // docs/src/lib/battuta
  // Measured 2026-12-22: its whole write set is docs/src/components/studio/builtin-pages.json, which git tracks (the
  // Studio imports it), and only when a built-in deck's fingerprint is missing from it; --check reads sources only.
  'build-builtin-pages.mjs', // docs/src/components/studio
  'derive-cat-ink.js', // palettes/*.css
  'derive-chart-cat-ink.js', // palettes/*.css
  'build-split-treatments.js', // engineering/decisions/*.md
]);

test('built-not-committed build steps', async (t) => {
  await t.test('every step is classified, exactly once', () => {
    for (const step of STEPS) {
      const inBot = EXPECTED_UNCOMMITTED.has(step.script);
      const inPr = EXPECTED_PR_OWNED.has(step.script);
      assert.ok(
        inBot !== inPr,
        `${step.script} is in ${inBot && inPr ? 'BOTH' : 'NEITHER'} expected set. ` +
          'A new build step must be measured and classified — run it alone against ' +
          'a timestamped tree and see whether everything it writes is built-not-committed.',
      );
    }
  });

  await t.test('the tags match the measured classification', () => {
    for (const step of STEPS) {
      assert.equal(
        Boolean(step.uncommitted),
        EXPECTED_UNCOMMITTED.has(step.script),
        `${step.script}: uncommitted tag disagrees with the measured write set. ` +
          'If the generator genuinely changed what it writes, re-measure and update ' +
          'BOTH — a tag that drifts from reality either stops checking a PR-owned ' +
          'artifact (silent) or deadlocks every PR that touches this one (loud).',
      );
    }
  });

  await t.test('no expected script has disappeared from STEPS', () => {
    // Otherwise a renamed or deleted generator leaves a stale expectation that
    // passes vacuously while covering nothing.
    const scripts = new Set(STEPS.map((s) => s.script));
    for (const s of [...EXPECTED_UNCOMMITTED, ...EXPECTED_PR_OWNED]) {
      assert.ok(scripts.has(s), `${s} is expected here but is no longer a build step`);
    }
  });

  await t.test('a PR is still held to its own index rows', () => {
    // A PR is responsible for its own decision note, its own tool or script description,
    // and its own gotcha heading. The three indexes are no longer committed, so that duty
    // moved from "commit the regenerated row" to "pass the source validator": each is
    // `uncommitted` AND `validates`, and `build:check` runs every `validates` step's
    // --check even though it skips other uncommitted steps. Lose `validates` and the
    // gate shrinks silently. Layout docs stay a committed, PR-owned artifact.
    for (const s of ['build-decisions-index.js', 'build-capabilities.js', 'build-gotchas-index.js', 'build-codemap.js', 'build-contracts.js']) {
      const step = STEPS.find((x) => x.script === s);
      assert.ok(step, `${s} missing from STEPS`);
      assert.ok(step.uncommitted && step.validates, `${s} must be uncommitted + validates`);
    }
    const docs = STEPS.find((x) => x.script === 'build-layout-docs.js');
    assert.ok(docs && !docs.uncommitted, 'build-layout-docs.js must stay PR-owned');
  });

  await t.test('validates only ever rides on an uncommitted step', () => {
    // On a committed step `validates` means nothing (build:check already runs it), and
    // a reader would wrongly take it to change what the gate does.
    for (const step of STEPS) {
      if (step.validates) assert.ok(step.uncommitted, `${step.script}: validates without uncommitted`);
    }
  });

  await t.test('build:check keeps every validates step in scope', () => {
    // Through the orchestrator's own scoping function, the one `main` calls.
    const scoped = new Set(scopeSteps({ excludeUncommitted: true }).map((s) => s.script));
    for (const step of STEPS.filter((s) => s.validates)) {
      assert.ok(scoped.has(step.script), `${step.script} is not in build:check's scope`);
    }
    // And they are still WRITTEN by the install-time bootstrap.
    const installed = new Set(scopeSteps({ onlyUncommitted: true }).map((s) => s.script));
    for (const step of STEPS.filter((s) => s.validates)) {
      assert.ok(installed.has(step.script), `${step.script} is not written by build:uncommitted`);
    }
  });

  await t.test('the scoped run still has steps left to check', () => {
    // A partition that excluded everything would make `build:check` a no-op that
    // exits 0 forever. Guard the degenerate case explicitly.
    const remaining = STEPS.filter((s) => !s.uncommitted);
    assert.ok(remaining.length >= 10, `only ${remaining.length} PR-owned steps remain`);
  });

  await t.test('the theme catalog is PR-owned, and so is its sibling output', () => {
    // build-theme-catalog.js writes docs/src/lib/theme-catalog.generated.ts AND
    // lib/palette/edges.generated.mjs. It is the one generator whose outputs
    // straddled the boundary; the catalog was pulled back to PR-owned so the step
    // is wholly PR-owned. Re-adding the catalog to the built-not-committed paths recreates
    // a step that can be neither skipped nor kept.
    assert.equal(isIgnored('docs/src/lib/theme-catalog.generated.ts'), false);
    assert.equal(isIgnored('lib/palette/edges.generated.mjs'), false);
    // And the sanity check in the other direction: the bundles ARE ignored.
    assert.equal(isIgnored('dist/lattice.js'), true);
    assert.equal(isIgnored('docs/public/playground/lattice-playground.js'), true);
  });
});
