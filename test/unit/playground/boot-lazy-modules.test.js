/**
 * Unit: three modules stay off the engine's boot path. Loading lib/playground/index.js, and rendering a deck with it,
 * evaluates none of lib/export/author-css.js, lib/export/unwrap-flat-sheet.mjs or lib/core/deck-styles.js: they serve a
 * deck's front-matter `style:` and a host's saved CSS (`deckStyleCss`, `widenPaneCss`, through
 * lib/export/author-css-load.js) and Export to Marp's positional bake (`bakePositional`). Each was a static import once
 * (#4485, #4481) and turned the bench's boot tier red (`npm run bench:check`, which CI does not run); this test is the
 * per-PR guard.
 *
 * Each case runs in a fresh process: a module's first load can be seen only once per process. It needs
 * `module.registerHooks` (Node 22.15+, as the bench's boot timer does); `.nvmrc` pins Node 22.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const LAZY = ['lib/export/author-css.js', 'lib/export/unwrap-flat-sheet.mjs', 'lib/core/deck-styles.js'];

/** The lazy modules loaded after `steps` run against the engine, in a process of its own. */
function lazyLoadedAfter(steps) {
  const script = `
    const { registerHooks } = require('node:module');
    const { pathToFileURL } = require('node:url');
    const root = pathToFileURL(${JSON.stringify(`${ROOT}/`)}).href;
    const loaded = new Set();
    registerHooks({ load(url, context, next) { if (url.startsWith(root)) loaded.add(url.slice(root.length)); return next(url, context); } });
    (async () => {
      const api = (await import(root + 'lib/playground/index.js')).default;
      const bake = require(${JSON.stringify(path.join(ROOT, 'lib/core/bake-splits.js'))});
      ${steps}
      console.log(JSON.stringify(${JSON.stringify(LAZY)}.filter((f) => loaded.has(f))));
    })();`;
  const out = execFileSync(process.execPath, ['--no-warnings', '-e', script], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop());
}

const STYLED = '---\nstyle: "section:nth-of-type(2) h1 { color: red; }"\n---\n# One\n\n---\n\n# Two\n';

describe('modules the engine loads on first use, not at import', () => {
  test('importing the engine and rendering a deck loads none of them', () => {
    assert.deepEqual(lazyLoadedAfter(`api.render(${JSON.stringify(STYLED)}, 'indaco'); bake.bakePositional('# plain\\n');`), []);
  });

  test('deckStyleCss loads the deck-CSS pair', () => {
    assert.deepEqual(lazyLoadedAfter(`api.deckStyleCss(${JSON.stringify(STYLED)}, '<section><h1>One</h1></section>');`), LAZY.slice(0, 2));
  });

  test('widenPaneCss loads the deck-CSS pair', () => {
    assert.deepEqual(lazyLoadedAfter(`api.widenPaneCss('section.x { color: red; }', '<section></section>');`), LAZY.slice(0, 2));
  });

  test('bakePositional loads deck-styles only for a deck with a positional rule', () => {
    assert.deepEqual(lazyLoadedAfter(`bake.bakePositional(${JSON.stringify(STYLED)});`), ['lib/core/deck-styles.js']);
  });
});
