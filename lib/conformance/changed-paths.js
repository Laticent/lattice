/**
 * lib/conformance/changed-paths.js — which paths can change a rendered component?
 *
 * ONE classification for the two tools that ask it (HARD RULE #15): `changedComponents` in
 * tools/conformance-render.js (which components does this diff touch, for its `--changed` run) and
 * `selectGalleries` in tools/player-contrast-select.js (which galleries does the nightly player-contrast
 * sweep reopen). Each used to carry its own copy of the rule, and the two drifted. A path is one of:
 *
 *   · `non-render`  a known path no export reads (docs, tests, notes, CI config, prose);
 *   · `component`   a file under `lib/components/<bucket>/<name>/`, a flat `lib/components/<name>/`, or a plugin's
 *                   kind folder `lib/plugins/<plugin>/kinds/<name>/`;
 *   · `theme`       a file under `palettes/<name>/`;
 *   · `other`       anything else, including a `_` shared folder (`_chart-family`), whose consumers are
 *                   many and unknown here. Each caller decides what `other` costs: the selector treats
 *                   it as "every gallery"; the render tier has no per-PR answer and leaves it to the nightly.
 *
 * Pure and fs-free.
 */

/** Prefixes (and exact files) that cannot change what a player looks like. */
const NON_RENDER = [
  // The site, but not docs/src/lib/: the engine imports its @laticent/* workspace libraries there
  // (markup, segno, mosaico, trama…), so a change in one can move any rendered slide.
  /^docs\/(?!src\/lib\/)/,
  /^engineering\//,
  /^design\//,
  /^test\//,
  /^changelog\.d\//,
  /^followups\.d\//,
  /^examples\//,
  /^backlog\.d\//,
  // lib/ directories no player export reads or builds from. Established by tracing the files
  // 15 galleries' exports opened (a Node `fs`/`require` hook over `lattice.js --player`) and by
  // grepping every importer of each: nothing under these is required by the export, bundled
  // into dist/lattice.css (tools/build-css.js), or read as an asset. lib/samples (images the
  // export reads), lib/motion, lib/authoring, lib/packages and the rest ARE read, so they
  // are deliberately absent and fall through to "all".
  /^lib\/(?:concepts|conformance|diagnostics|exemplars|helpers|playground|tokens)\//,
  /^lib\/README\.md$/,
  /^dist\//,
  /^\.github\//,
  /^\.claude\//,
  /^\.scratch\//,
  /^\.(?:vscode|husky|gitignore|gitattributes|editorconfig)(?:\/|$)/,
  /^(?:lefthook\.yml|biome\.jsonc?)$/,
  // Prose. A gallery IS markdown and is a deck, and lib/samples/ holds decks and assets the
  // export reads, so neither counts as prose.
  /^(?!lib\/samples\/).*(?<!\.gallery)\.md$/,
  /\.gallery\.(?:pdf|png)$/,
  /^palettes\/(?:README\.md|palette-audit\.(?:md|pdf))$/,
  // Tooling that does not render: the CHECK scripts (gates and audits) and their docs. Every other
  // file under tools/ is treated as render-affecting, because tools/build-css.js,
  // tools/build-runtime.js and the rest of the build produce dist/lattice.css, which every export
  // reads. The two contrast tools and this selector change what the sweep measures, so they stay out
  // of this list too.
  /^tools\/script-docs\//,
  /^tools\/check-(?!player-contrast|slide-contrast)[^/]*$/,
];


/**
 * @param {string} p repo-relative path, forward slashes
 * @returns {{kind: 'non-render'} | {kind: 'component', name: string} | {kind: 'theme', name: string} | {kind: 'other'}}
 */
function classifyPath(p) {
  if (NON_RENDER.some((re) => re.test(p))) return { kind: 'non-render' };
  // Bucketed `<bucket>/<name>/…`, or a FLAT `<name>/<name>.<ext>`. A `_` shared folder maps to nothing.
  const comp = p.match(/^lib\/components\/[^/]+\/([^/_][^/]*)\//) || p.match(/^lib\/components\/([^/_][^/]*)\/\1\.(?:manifest\.json|styles\.css)$/)
    || p.match(/^lib\/plugins\/[^/]+\/kinds\/([^/_][^/]*)\//);
  if (comp) return { kind: 'component', name: comp[1] };
  const theme = /^palettes\/([^/]+)\//.exec(p)?.[1];
  if (theme) return { kind: 'theme', name: theme };
  return { kind: 'other' };
}

/**
 * Paths `classifyPath` calls non-render that still move or judge a matrix cell, so the matrix
 * treats them as shared:
 *   · its baselines (`test/conformance/matrix-*.json`): `test/` is otherwise non-render;
 *   · its judge of text out of frame (`tools/check-venue-conformance.js`, `inspectInPage`): check
 *     scripts are otherwise non-render.
 * The matrix's runner and settings (`tools/conformance-render.js`, `tools/lib/matrix-settings.js`)
 * need no entry: `classifyPath` already calls every other `tools/` file `other`, which is shared.
 */
const MATRIX_SHARED = [
  /^test\/conformance\/matrix-[^/]+\.json$/,
  /^tools\/check-venue-conformance\.js$/,
];

/**
 * How deep the after-merge component matrix runs for a diff (engineering/decisions/
 * 2026-11-29-check-the-seam.md §6 C3, option D):
 *
 *   · `none`    no path can move a matrix cell;
 *   · `local`   every render path sits in a component folder: those components run on every profile;
 *   · `shared`  anything else (a shared sheet, the engine, the build, a reference theme, a
 *               `MATRIX_SHARED` path, the engine's workspace libraries under `docs/src/lib/`): the reference profile and the galleries run, and the nightly covers the
 *               rest. A diff that is both shared and local runs as shared.
 *
 * The matrix renders only its reference themes, so another theme's folder is `none`.
 * @param {string[]} paths repo-relative, forward slashes
 * @param {string[]} referenceThemes the themes the matrix renders in (tools/lib/matrix-settings.js)
 * @returns {{scope: 'none'|'local'|'shared', components: string[]}}
 */
function matrixScope(paths, referenceThemes) {
  const components = new Set();
  let shared = false;
  for (const p of paths) {
    if (!p) continue;
    if (MATRIX_SHARED.some((re) => re.test(p))) { shared = true; continue; }
    const c = classifyPath(p);
    if (c.kind === 'component') components.add(c.name);
    else if (c.kind === 'theme') shared ||= referenceThemes.includes(c.name);
    else if (c.kind === 'other') shared = true;
  }
  if (shared) return { scope: 'shared', components: [] };
  return components.size ? { scope: 'local', components: [...components].sort() } : { scope: 'none', components: [] };
}

module.exports = { NON_RENDER, MATRIX_SHARED, classifyPath, matrixScope };
