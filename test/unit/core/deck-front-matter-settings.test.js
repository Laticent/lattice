/**
 * Unit: the settings block — one home for each deck-wide key in an exported Marp bundle
 * (lib/core/deck-front-matter.js; engineering/decisions/2026-11-03-marp-bundle-live-front-matter.md).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFrontMatterBlock } = require('../../../lib/core/deck-front-matter');
const { keyGroups, mergeFrontMatter, settingsBlock, readSettingsBlock } = require('../../../lib/core/settings-block');
const { foldSettingsBlock } = require('../../../lib/core/settings-block-fold');
const { MARP_FRONT_MATTER_KEYS, splitFrontMatter, withBundleFrontMatter } = require('../../../lib/export/bundle-front-matter');
const { assertLinearRegexes } = require('../../helpers/regex-trace');

const FM = [
  'marp: true', 'palette: indaco', '# the deck look', 'color-mode: dark', 'class: no-progress',
  'meta: |', '  Q3 board', '', '  second paragraph', 'header: "H"', 'logo: assets/x.png',
].join('\n');

test('keyGroups is lossless and keeps a block scalar (blank line included) with its key', () => {
  const { groups } = keyGroups(FM);
  assert.equal(groups.map((g) => g.text).join('\n'), FM);
  assert.deepEqual(groups.map((g) => g.key), ['marp', 'palette', 'color-mode', 'class', 'meta', 'header', 'logo']);
  assert.equal(groups.find((g) => g.key === 'meta').text, 'meta: |\n  Q3 board\n\n  second paragraph');
  assert.match(groups.find((g) => g.key === 'color-mode').text, /^# the deck look\n/, 'a comment rides with the key after it');
});

test('splitFrontMatter keeps Marp\'s keys on top and moves every Lattice key — class included — to the block', () => {
  const { top, settings } = splitFrontMatter(FM);
  // `palette:` is Lattice's key: the split moves it like any other. withBundleFrontMatter hands the split Marp's
  // spelling, `theme:`, which stays on top (below).
  assert.equal(top, 'marp: true\nheader: "H"');
  assert.match(settings, /^palette: indaco$/m);
  assert.match(settings, /^class: no-progress$/m);
  assert.match(settings, /^color-mode: dark$/m);
  assert.match(settings, /^logo: assets\/x\.png$/m);
});

test('a key that could end its <script> early stays on top', () => {
  for (const bad of ['meta: "a </script> b"', 'meta: "a <!-- b"', 'meta: "<script>"', 'meta: "</pre>"']) {
    const { top, settings } = splitFrontMatter(`theme: indaco\n${bad}`);
    assert.match(top, /^meta:/m, bad);
    assert.equal(settings, '', bad);
  }
  assert.match(splitFrontMatter('meta: "a < b"').settings, /a < b/, 'a lone "<" is harmless and moves');
});

test('mergeFrontMatter: the block wins a shared key, class is the union, either side may be unknown', () => {
  assert.equal(mergeFrontMatter('palette: a\nclass: [dark, no-header]', 'class: no-progress\npalette: b'),
    'class: dark no-header no-progress\npalette: b');
  assert.equal(mergeFrontMatter('class:\n  - lead-in\n  - no-footer', 'class: x'), 'class: lead-in no-footer x');
  assert.equal(mergeFrontMatter('marp: true', null), 'marp: true');
  assert.equal(mergeFrontMatter(null, 'class: a'), 'class: a');
  assert.equal(mergeFrontMatter(null, null), null);
});

test('foldSettingsBlock gives back one front matter and keeps every later line on its number', () => {
  const src = withBundleFrontMatter(`---\n${FM}\n---\n\n# Title\n\nBody\n`);
  const folded = foldSettingsBlock(src);
  const fm = readFrontMatterBlock(folded);
  for (const k of ['marp: true', 'palette: indaco', 'class: no-progress', 'color-mode: dark', 'logo: assets/x.png']) assert.ok(fm.includes(k), k);
  assert.equal(folded.split('\n').indexOf('Body'), src.split('\n').indexOf('Body'));
  // EVERY line keeps its number, keys included — a lint fix edits by line, so a key must be where the
  // author sees it (an earlier draft compacted the front matter and moved them).
  assert.equal(folded.split('\n').length, src.split('\n').length);
  for (const k of ['color-mode: dark', 'logo: assets/x.png']) assert.equal(folded.split('\n').indexOf(k), src.split('\n').indexOf(k), k);
  // The bundle writes the deck's `palette:` as Marp's `theme:`; it comes back as `palette:` on the same line.
  assert.ok(src.split('\n').includes('theme: indaco') && !readFrontMatterBlock(src).includes('palette:'), 'the bundle carries Marp\'s key');
  assert.equal(folded.split('\n').indexOf('palette: indaco'), src.split('\n').indexOf('theme: indaco'), 'palette: keeps its line');
  // A key the top shares with the block: the block wins, `class` is the union, and the top's line is
  // commented out in place.
  const both = src.replace('theme: indaco\n', 'theme: indaco\nclass: lead\ncolor-mode: light\n');
  const f2 = readFrontMatterBlock(foldSettingsBlock(both));
  assert.match(f2, /^class: lead no-progress$/m);
  assert.match(f2, /^#color-mode: light$/m);
  assert.match(f2, /^color-mode: dark$/m);
  assert.equal(foldSettingsBlock('# no front matter\n'), '# no front matter\n');
  assert.equal(foldSettingsBlock('---\npalette: a\n---\n# A\n'), '---\npalette: a\n---\n# A\n', 'no block, no change');
  // A deck that SHOWS a bundle in a fenced example: the example's fences and block are slide content.
  // A first draft's lazy regex walked past the real closing fence to the example's, and the whole
  // deck up to it read as front matter (it rendered as ONE slide).
  const shows = '---\npalette: a\nclass: no-progress\n---\n\n# One\n\n---\n\n## Two\n\n```markdown\n---\nmarp: true\n---\n'
    + `${settingsBlock('class: x')}\`\`\`\n`;
  assert.equal(foldSettingsBlock(shows), shows);
  // Only the block directly under the front matter is the deck's; one an author wrote on a slide is theirs.
  const later = `---\npalette: a\n---\n# A\n\n${settingsBlock('class: x')}`;
  assert.equal(foldSettingsBlock(later), later);
});

test('withBundleFrontMatter writes the block, adds marp: true, and drops a local logo the bundle lacks', () => {
  const out = withBundleFrontMatter('---\npalette: indaco\nlogo: brand/m.svg\nclass: dark\n---\n# A\n', { localAssets: false });
  assert.equal(out, '---\nmarp: true\ntheme: indaco\n---\n<script type="application/lattice-settings">\nclass: dark\n</script>\n# A\n');
  assert.equal(withBundleFrontMatter('# A\n'), '---\nmarp: true\n---\n# A\n', 'no front matter → one that says marp: true');
  assert.match(withBundleFrontMatter('---\nmarp: false\n---\n'), /^---\nmarp: false\n---/, 'an explicit marp: is the author\'s');
});

test('readSettingsBlock reads raw YAML or the engine\'s JSON form from the FIRST slide only', () => {
  const doc = new JSDOM(`<section>${settingsBlock('class: a\nmeta: x')}</section>`
    + '<section><script type="application/lattice-settings">"class: b \\u003c c"</script></section>').window.document;
  assert.equal(readSettingsBlock(doc), 'class: a\nmeta: x');
  // A block an author wrote on a later slide is not the deck's: never read (the red team's finding),
  // and removed like the rest, since it is inert either way.
  assert.equal(doc.querySelectorAll('script').length, 0);
  const later = new JSDOM('<section><p>one</p></section><section><script type="application/lattice-settings">class: silent</script></section>').window.document;
  assert.equal(readSettingsBlock(later), null);
  const json = new JSDOM('<script type="application/lattice-settings">"class: b \\u003c c"</script>').window.document;
  assert.equal(readSettingsBlock(json), 'class: b < c');
  assert.equal(readSettingsBlock(new JSDOM('<p>x</p>').window.document), null);
});

test('every Marp-native key in the directive registry stays on top (pinned against meta.manifest.json)', async () => {
  const { META_FIELDS } = await import('../../../lib/plugins/meta.generated.mjs');
  // The registry's keys that are LATTICE's, not Marp's, plus `class`, which moves on purpose. `pagination` and `palette`
  // never reach the split: the Marp bridge writes them as Marp's `paginate:` (lib/core/marp-bundle-scope.js) and
  // `theme:` (withBundleFrontMatter) first.
  const lattice = new Set(['hide', 'logo', 'focus', 'focusStyle', 'focusSteps', 'build', 'debug', 'lens', 'track', 'class', 'pagination', 'palette']);
  assert.ok(MARP_FRONT_MATTER_KEYS.has('theme'), 'Marp\'s own theme: stays on top');
  for (const key of Object.keys(META_FIELDS)) {
    if (lattice.has(key)) continue;
    assert.ok(MARP_FRONT_MATTER_KEYS.has(key), `${key} is a Marp directive in meta.manifest.json but would move into the settings block`);
  }
  assert.ok(!MARP_FRONT_MATTER_KEYS.has('class'));
});

test('lint reads a bundle deck\'s settings block as front matter, and reports a key at its own line', () => {
  const { lintText } = require('../../../lib/authoring/lint');
  const { applyFix } = require('../../../lib/authoring/lint-core');
  const src = withBundleFrontMatter('---\npalette: indaco\nfinish: atriumm\n---\n\n# A\n');
  const f = lintText(src).find((x) => x.rule === 'unknown-finish');
  assert.ok(f, 'the bad finish inside the block is found');
  // …and its fix edits THAT line, in the block, in the source the author has: the fix locates by
  // line on the folded text, whose lines are the source's.
  assert.equal(applyFix(src, f), src.replace('finish: atriumm', 'finish: atrium'));
});

// CodeQL js/polynomial-redos on PR #3023: `/[ \t\r]+$/` per line made the fold quadratic on a long run
// of tabs (measured 2.2 s on 40 000). The fold, the block writer and the reader all trim with the
// built-ins now; a hostile deck must stay linear.
test('a long run of tabs or spaces cannot make the fold, the writer or the reader slow', () => {
  // The trailing-whitespace regexes backtracked inside one match, where no count reaches it: the fold's old
  // `/[ \t\r]+$/` took 11 s at 100k, and the writer's and reader's `/\s+$/` 15 s, both growing with the square. So
  // every regex the four trims run must be one recheck calls linear (test/helpers/regex-trace.js over
  // tools/regex-census.json): no clock (HARD RULE #32). The reader gets a one-node stand-in for a document.
  const n = 2000;
  const tabs = `${'\t'.repeat(n)}x`;
  const spaces = `${' '.repeat(n)}x`;
  const fold = `---\na: 1\n---\n<script type="application/lattice-settings">\n${tabs}\n</script>\n`;
  const bundle = `---\nmeta: ${spaces}\n---\n`;
  const node = { textContent: `\n${spaces}${' '.repeat(n)}`, closest: () => null, remove() {} };
  const doc = { querySelector: () => null, querySelectorAll: () => [node] };
  const { result: out } = assertLinearRegexes(() => [foldSettingsBlock(fold), settingsBlock(spaces), withBundleFrontMatter(bundle), readSettingsBlock(doc)]);
  assert.equal(out[3], spaces);
  assert.match(out[1], /x\n<\/script>/);
  // The same reads through a real parsed document, and a fold of many short lines, give the same answers.
  const short = `${' '.repeat(60000)}x`;
  assert.equal(readSettingsBlock(new JSDOM(`<script type="application/lattice-settings">${short}</script>`).window.document), short);
  const lines = `---\na: 1\n---\n${' \t\r\n'.repeat(30000)}`;
  assert.equal(foldSettingsBlock(lines), lines);
});

test('the fold reads the same open tag the writer writes (it keeps its own copy to stay out of the merge module)', () => {
  const { foldSettingsBlock: fold } = require('../../../lib/core/settings-block-fold');
  const deck = `---\npalette: indaco\n---\n${settingsBlock('class: no-progress')}\n# A\n`;
  assert.match(fold(deck), /^class: no-progress$/m);
  assert.doesNotMatch(fold(deck), /lattice-settings/);
});

test('one grammar: a malformed block is the author\'s text in BOTH folds, and never swallows a slide (red team)', () => {
  const { foldSettingsBlock: fold } = require('../../../lib/core/settings-block-fold');
  const { foldSettingsBlockCompact } = require('../../../lib/export/bundle-front-matter');
  const { createEngine } = require('../../../lib/engine');
  const midLine = ['---', 'marp: true', '---', '<script type="application/lattice-settings">', 'class: lead</script>', '',
    '# Slide one', '---', '# Slide two', '```html', '<script>', '</script>', '```', '---', '# Slide three', ''].join('\n');
  const heads = [...createEngine().render(midLine).html.matchAll(/<h1[^>]*>([^<]*)/g)].map((m) => m[1]);
  assert.deepEqual(heads, ['Slide one', 'Slide two', 'Slide three'], 'no slide is folded into the front matter');
  for (const shape of [midLine,
    midLine.replace('class: lead</script>', 'class: lead\n  </script>'),
    midLine.replace('<script type="application/lattice-settings">', '<script type="application/lattice-settings"> class: x')]) {
    assert.equal(fold(shape), shape, 'the line fold leaves it');
    assert.equal(foldSettingsBlockCompact(shape), shape, 'the compact fold agrees');
  }
});

test('the block in slide 1 is read when Marp layers that slide (an ![bg] puts a background section first)', () => {
  const svg = (inner) => `<svg data-marpit-svg=""><foreignObject>${inner}</foreignObject></svg>`;
  const doc = new JSDOM(svg('<section data-marpit-advanced-background="background"></section>'
    + `<section data-marpit-advanced-background="content">${settingsBlock('class: no-pagination')}<h1>T</h1></section>`
    + '<section data-marpit-advanced-background="pseudo"></section>') + svg('<section><h1>Two</h1></section>')).window.document;
  assert.equal(readSettingsBlock(doc), 'class: no-pagination');
});

test('a bundle deck keeps its palette wherever Lattice reads it back: the CLI and a re-export', () => {
  // The bundle carries the deck's `palette:` as Marp's `theme:` on top. A reader that read the raw source looked for
  // `palette:`, found none and fell back to the default (the R4 checker's repro: a re-export shipped cuoio, and the CLI
  // passed cuoio to the engine, which beats the deck). Each reader now reads the deck folded, as the engine does.
  // The Studio's readers are pinned in docs/src/lib/deck-theme.bundle.test.ts.
  const { readFrontMatterTheme, resolvePalette } = require('../../../lib/core/resolve-palette');
  const { readTheme } = require('../../../tools/export-marp');
  const { withRuntimeScripts } = require('../../../lib/export/marp-bundle');
  const withBlock = withBundleFrontMatter('---\npalette: indaco\ncolor-mode: dark\n---\n# A\n');
  const allMarp = withRuntimeScripts('---\npalette: indaco\n---\n# A\n');
  for (const [name, src] of [['with a settings block', withBlock], ['all Marp keys', allMarp]]) {
    assert.match(src, /^theme: indaco$/m, `${name}: the bundle carries Marp's key`);
    assert.equal(readFrontMatterTheme(src), 'indaco', `${name}: the shared reader`);
    assert.equal(resolvePalette({ md: src, env: {} }).name, 'indaco', `${name}: the CLI's resolver`);
    assert.equal(readTheme(src), 'indaco', `${name}: the re-export`);
  }
  // Failing arm: a plain deck that writes Marp's key is not a bundle, so Lattice reads no palette from it.
  assert.equal(readFrontMatterTheme('---\ntheme: indaco\n---\n# A\n'), null);
});

test('a deck with palette: and a leftover theme: exports one Marp theme and folds back to one palette', () => {
  const { withRuntimeScripts } = require('../../../lib/export/marp-bundle');
  const out = withRuntimeScripts('---\npalette: indaco\ntheme: legacy\n---\n# A\n');
  assert.deepEqual(out.match(/^theme:.*$/gm), ['theme: indaco'], 'one theme:, the palette');
  const fm = readFrontMatterBlock(foldSettingsBlock(out));
  assert.deepEqual(fm.match(/^palette:.*$/gm), ['palette: indaco']);
  // Without a palette: the deck's theme: is its own and is left alone.
  assert.match(withBundleFrontMatter('---\ntheme: legacy\n---\n# A\n'), /^theme: legacy$/m);
});

// THE TWO THEMES (engineering/decisions/2026-12-16-vocabulary-rename.md §3.2). Marp's `theme:` on top carries the deck's
// palette; the deck's own `theme:`, its whole look, rides in the settings block where Marp does not see it, and each folds
// back to its own key.
const blockOf = (bundle) => bundle.slice(bundle.indexOf('<script type="application/lattice-settings">'), bundle.indexOf('</script>'));
test('a deck with palette: and theme: exports the palette as Marp\'s theme: and the look in the block', () => {
  const { foldSettingsBlockCompact } = require('../../../lib/export/bundle-front-matter');
  const deck = '---\nmarp: true\npalette: indaco\ntheme: editorial\nheading-rule: none\n---\n\n# Hi\n';
  const out = withBundleFrontMatter(deck);
  const [top, block] = [out.slice(0, out.indexOf('\n---\n') + 5), blockOf(out)];
  assert.equal(top, '---\nmarp: true\ntheme: indaco\n---\n', 'only the palette is on top, as Marp\'s theme:');
  assert.match(block, /^theme: editorial$/m, 'the look is in the block');
  // The line-keeping fold: the top theme: is palette: again, the block's theme: stays the look.
  const folded = foldSettingsBlock(out);
  assert.match(folded, /^palette: indaco$/m);
  assert.match(folded, /^theme: editorial$/m);
  assert.doesNotMatch(folded, /^theme: indaco$/m);
  // The compact fold gives the deck back, and a re-export of it is byte-identical.
  const compact = foldSettingsBlockCompact(out);
  assert.equal(compact, deck);
  assert.equal(withBundleFrontMatter(compact), out);
});

test('a deck with only theme: keeps it out of Marp\'s top, and the default palette adds no line', () => {
  const { foldSettingsBlockCompact } = require('../../../lib/export/bundle-front-matter');
  const deck = '---\ntheme: brand\n---\n\n# Hi\n';
  const out = withBundleFrontMatter(deck);
  assert.equal(out.slice(0, out.indexOf('\n---\n') + 5), '---\nmarp: true\n---\n');
  assert.match(blockOf(out), /^theme: brand$/m);
  assert.match(foldSettingsBlock(out), /^theme: brand$/m);
  assert.doesNotMatch(foldSettingsBlock(out), /^palette:/m, 'no palette: appears from nowhere');
  const compact = foldSettingsBlockCompact(out);
  assert.equal(withBundleFrontMatter(compact), out);
});

test('a stale theme: with a palette name still travels as Marp\'s theme:, and palette: wins over it', () => {
  const stale = withBundleFrontMatter('---\ntheme: indaco\n---\n\n# Hi\n'); // rename-vocabulary: keep
  assert.equal(stale.slice(0, stale.indexOf('\n---\n') + 5), '---\nmarp: true\ntheme: indaco\n---\n');
  const both = withBundleFrontMatter('---\npalette: cuoio\ntheme: indaco\n---\n\n# Hi\n'); // rename-vocabulary: keep
  assert.equal(both.slice(0, both.indexOf('\n---\n') + 5), '---\nmarp: true\ntheme: cuoio\n---\n');
});

test('a palette named like a theme stays the palette through export and fold: the key the deck wrote decides', () => {
  // A palette saved under a theme name before the names were reserved (lib/core/theme-names.js) is still `palette:`.
  // Each deck has a settings block: a bundle with none has nothing to fold, and its top `theme:` is left as it is.
  const { foldSettingsBlockCompact } = require('../../../lib/export/bundle-front-matter');
  for (const deck of ['---\npalette: brand\nheading-rule: none\n---\n\n# Hi\n', '---\npalette: brand\ntheme: editorial\n---\n\n# Hi\n']) {
    const out = withBundleFrontMatter(deck);
    assert.equal(out.slice(0, out.indexOf('\n---\n') + 5), '---\nmarp: true\ntheme: brand\n---\n', `${JSON.stringify(deck)}: the palette is Marp's theme:`);
    assert.doesNotMatch(blockOf(out), /^theme: brand$/m, 'and never the look');
    const folded = foldSettingsBlock(out);
    assert.match(folded, /^palette: brand$/m);
    assert.doesNotMatch(folded, /^theme: brand$/m, 'no look appears from the palette');
    const compact = foldSettingsBlockCompact(out);
    assert.equal(withBundleFrontMatter(compact), out, 'and a re-export is byte-identical');
  }
});

test('a finish with a name, a strength and a mask travels in the settings block and folds back unchanged', () => {
  const src = '---\npalette: indaco\nfinish: atrium 40 clear\n---\n\n# A\n\nBody\n';
  const bundle = withBundleFrontMatter(src);
  // The key is Lattice's: it rides in the block, whole, never on Marp's top.
  assert.ok(!/^finish:/m.test(readFrontMatterBlock(bundle)), 'not on top');
  assert.match(bundle, /<script type="application\/lattice-settings">[^<]*^finish: atrium 40 clear$/m);
  const fm = readFrontMatterBlock(foldSettingsBlock(bundle));
  assert.match(fm, /^finish: atrium 40 clear$/m);
  // And the CLI renders the folded deck with all three words, as it renders the source.
  const { createEngine } = require('../../../lib/engine');
  const cls = (md) => new JSDOM(createEngine().render(md).html).window.document.querySelector('section').className.split(/\s+/);
  for (const c of ['finish-atrium', 'finish-40', 'finish-clear']) {
    assert.ok(cls(foldSettingsBlock(bundle)).includes(c), c);
    assert.ok(cls(bundle).includes(c), `the bundle itself: ${c}`);
  }
});
