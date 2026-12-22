// lib/engine/positional.js: the engine stamps each slide with the classes its place earns and rewrites the deck's own
// <style> blocks to read them (the plan on #4461, S1). The kernel's own table is test/unit/core/positional-css.test.js;
// the four exports are test/integration/export/positional-css.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('../../../lib/engine');
const { exportGlobalCss } = require('../../../lib/export/author-css.js');
const { sanitizeStyleText } = require('../../../lib/core/sanitize-style-text.js');

const sections = (html) => html.match(/<section\b[^>]*>/g) || [];
// `\sclass=`, not `class=`: a slide with a class directive carries `data-class="…"` before its real class list.
const classesOf = (tag) => (/\sclass="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/).filter(Boolean);
const posOf = (tag) => classesOf(tag).filter((c) => c.startsWith('lattice-pos-')).join(' ');
const deck = (fm, slides) => `---\npalette: indaco\n${fm}---\n\n${slides.join('\n\n---\n\n')}\n`;

test('a deck with nothing positional renders the same bytes, and carries no marker', () => {
  const engine = createEngine();
  const plain = deck('', ['## A', '<style>\nsection.dark h2 { color: red }\n</style>\n\n## B', '## C']);
  const html = engine.render(plain, 'lattice').html;
  assert.doesNotMatch(html, /lattice-pos-/);
  // Prose that says "month-one" or "first-class" is not a rule.
  const prose = deck('', ['## Month-one intake is first-class', '## B']);
  assert.doesNotMatch(engine.render(prose, 'lattice').html, /lattice-pos-/);
});

test('a slide keeps its own classes beside the ones its place earns', () => {
  const md = deck('', ['<style>\nsection:first-child h2 { x: 1 } section:nth-of-type(2) { y: 1 }\n</style>\n\n## A', '<!-- @meta{class=dark hushed} -->\n\n## B', '## C']);
  const tags = sections(createEngine().render(md, 'lattice').html);
  assert.equal(posOf(tags[0]), 'lattice-pos-n0p1');
  assert.equal(posOf(tags[1]), 'lattice-pos-n0p2');
  assert.ok(classesOf(tags[1]).includes('dark') && classesOf(tags[1]).includes('hushed'), classesOf(tags[1]).join(' '));
  assert.equal(posOf(tags[2]), '');
  assert.doesNotMatch(tags[2], /lattice-pos-@|class=" |  /);
});

test('the engine and the export name the same class for a front-matter `style:` rule', () => {
  const fm = 'style: "section:nth-of-type(odd) h2 { color: red }"\n';
  const md = deck(fm, ['## A', '## B', '## C']);
  const tags = sections(createEngine().render(md, 'lattice').html);
  assert.deepEqual(tags.map(posOf), ['lattice-pos-n2p1', '', 'lattice-pos-n2p1']);
  const css = exportGlobalCss(fm, '');
  assert.match(css, /section\.lattice-pos-n2p1 h2/);
  // The share export calls it twice; a second pass changes nothing.
  assert.equal(exportGlobalCss(`style: ${JSON.stringify(css)}\n`, ''), exportGlobalCss(`style: ${JSON.stringify(css)}\n`, ''));
});

test('every rewritten <style> block is written back through the sanitizer (HARD RULE #22)', async () => {
  const { rewritePositional } = await import('../../../lib/core/positional-css.mjs');
  const css = '\n@import url("http://insecure.test/x.css");\nsection:first-child h2 { background: url("javascript:alert(1)") }\nsection:first-child p { color: expression(alert(1)) }\n';
  const html = createEngine().render(deck('', [`<style>${css}</style>\n\n## A`, '## B']), 'lattice').html;
  const block = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  // Exactly what the sanitizer makes of the rewritten sheet: the rewrite adds nothing it did not see.
  assert.equal(block, sanitizeStyleText(rewritePositional(css).css));
  assert.match(block, /section\.lattice-pos-n0p1 h2/);
  // A rewritten selector is plain CSS the sanitizer keeps as it is.
  const clean = 'section.lattice-pos-n0p1 h2 { color: red }';
  assert.equal(sanitizeStyleText(clean), clean);
});

test('only the slide tag is stamped: the marker spelled in text, code or an author class stays as written', () => {
  const md = deck('', ['<style>\nsection:first-child h2 { x: 1 }\n</style>\n\n## A\n\nsee `x lattice-pos-@1of1` and <span class="lattice-pos-@1of1">y</span>, lattice-pos-@2of3 in text', '## B']);
  const html = createEngine().render(md, 'lattice').html;
  assert.equal(posOf(sections(html)[0]), 'lattice-pos-n0p1');
  assert.match(html, /<code>x lattice-pos-@1of1<\/code>/);
  assert.match(html, /<span class="lattice-pos-@1of1">y<\/span>/);
  assert.match(html, /lattice-pos-@2of3 in text/);
});

test('a build that loads the rewrite on demand and has not got it renders the deck as written (no marker, no rewrite)', () => {
  // The ESM engine's stand-in (tools/build-playground.js `positionalEsmPlugin`): lib/core/positional-load.js answers
  // null until the host loads `esm/positional.js`. A fresh process with the loader replaced the same way.
  const { spawnSync } = require('node:child_process');
  const path = require('node:path');
  const root = path.join(__dirname, '..', '..', '..');
  const script = `
    const load = require.resolve(${JSON.stringify(path.join(root, 'lib/core/positional-load.js'))});
    require.cache[load] = { id: load, filename: load, loaded: true, exports: Object.assign(() => null, { lazy: true }) };
    const { createEngine } = require(${JSON.stringify(path.join(root, 'lib/engine'))});
    const md = '---\\npalette: indaco\\n---\\n\\n<style>\\nsection:first-child h2 { x: 1 }\\n</style>\\n\\n## A\\n\\n---\\n\\n## B\\n';
    process.stdout.write(createEngine().render(md, 'lattice').html);
  `;
  const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /lattice-pos-/);
  assert.match(r.stdout, /section:first-child h2/);
});
