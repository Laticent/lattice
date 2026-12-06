'use strict';
/**
 * The engine's INTERNAL doors: calls the CLI and its plugins make on an engine, kept off the object
 * `createEngine()` returns so the 1.0 package does not publish them (#3776). The public engine is
 * `createEngine`, `render`, `geometry`, `addThemes`, `hasTheme` and `languages` (README.md, "Using the
 * engine from code"). `package.json` `exports` names only the root, so a consumer cannot import this file.
 * Same shape as lib/engine/test-seams.js, which holds the test-only doors.
 */

/** @type {WeakMap<object, (markdown: string, theme?: string) => object[]>} */
const PANES = new WeakMap();

/** Called by `createEngine` for each engine it makes, and once for the default engine object. */
function registerPaneOrientations(engine, fn) {
  PANES.set(engine, fn);
}

/**
 * Each pane's orientation and the source lines it came from, as `render` stamps them: the CLI's
 * answer before it bakes a Mermaid fence (lib/plugins/host-bake.js, the `paneOrientations` bake service).
 * @param {object} engine a `createEngine()` result, or the package's default engine object
 * @param {string} markdown
 * @param {string} [theme]
 */
function paneOrientations(engine, markdown, theme) {
  const fn = PANES.get(engine);
  if (!fn) throw new TypeError('paneOrientations: not an engine made by createEngine()');
  return fn(markdown, theme);
}

module.exports = { registerPaneOrientations, paneOrientations };
