// tools/rename-vocabulary.mjs: the vocabulary rename's script (#4273,
// engineering/decisions/2026-12-16-vocabulary-rename.md §4). Each test copies the fixture tree to a temp
// folder (no git, so paths move with a plain rename) and runs the script there; nothing touches the repo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FIXTURE = path.join(__dirname, '..', '..', 'fixtures', 'rename-vocabulary');
const load = () => import('../../../tools/rename-vocabulary.mjs');

const made = [];
test.after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});
function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-vocabulary-'));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  made.push(dir);
  return dir;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

test('apply renames keys, classes, paths and refs, in one pass', async () => {
  const { apply, loadMap } = await load();
  const dir = tree();
  assert.ok(apply(dir, loadMap()) > 0);

  const deck = read(dir, 'examples/deck.md');
  assert.match(deck, /^palette: indaco$/m);
  assert.match(deck, /^theme: editorial$/m, 'preset: becomes theme:, after theme: became palette:');
  assert.match(deck, /^cover-layout: light column$/m, 'cover-layout: stays (owner, 2026-12-20): it picks how the cover is built, a layout');
  assert.match(deck, /class=finish-40 finish-spot-tr/);
  assert.match(deck, /## The four axes/, 'four axes is reviewed by hand, never replaced');
  assert.match(deck, /2026-11-08-dynamic-components\.md/, 'a dated file name keeps its name');
  assert.match(deck, /and lib\/layouts\./, 'a folder named with no trailing slash');
  assert.match(deck, /`palettes\/indaco\/indaco\.css`/);
  assert.match(deck, /`lib\/layouts\/arrangement\/columns\/`/);
  assert.match(deck, /PALETTE-1\.0/);

  const js = read(dir, 'test/deck.test.js');
  assert.match(js, /\\npalette: cuoio\\n/, 'a deck inside a JS string');
  assert.match(js, /'palette: indaco'/, 'a deck written as an array of lines');
  assert.match(js, /\{ theme: 'indaco-dark', coverLayoutNames/, 'a code object key and its readers are left to the identifier pass');

  assert.match(read(dir, 'kit/Sample-Deck.md'), /^theme: indaco$/m, "Marp's own theme: is never renamed");
  assert.equal(read(dir, '.gitignore'), 'lib/layouts/**/*.html\npalettes/*.tmp\n', 'a file with no extension');
  assert.ok(fs.existsSync(path.join(dir, 'tools/palette-conformance.js')), 'a file the refs name is moved with them');

  const manifest = JSON.parse(read(dir, 'lib/layouts/arrangement/columns/columns.json'));
  assert.equal(manifest.function, 'arrangement');
  assert.equal(manifest.bucket, 'arrangement');
  assert.ok(fs.existsSync(path.join(dir, 'palettes/indaco/indaco.css')));
  assert.ok(fs.existsSync(path.join(dir, 'spec/PALETTE-1.0.md')));
  assert.ok(fs.existsSync(path.join(dir, 'spec/conformance/palette/case.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'themes')) && !fs.existsSync(path.join(dir, 'lib/components')));
});

test('words that belong to someone else are never touched', async () => {
  const { apply, loadMap } = await load();
  const dir = tree();
  const before = read(dir, 'test/kept.js');
  apply(dir, loadMap());
  assert.equal(read(dir, 'test/kept.js'), before);
});

test('a move into a folder that already exists merges, never nests', async () => {
  const { apply, loadMap } = await load();
  const dir = tree();
  fs.mkdirSync(path.join(dir, 'palettes/onyx'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'palettes/onyx/onyx.css'), ':root {}\n');
  apply(dir, loadMap(), { slice: 'R4' });
  assert.ok(fs.existsSync(path.join(dir, 'palettes/indaco/indaco.css')));
  assert.ok(fs.existsSync(path.join(dir, 'palettes/onyx/onyx.css')));
  assert.ok(!fs.existsSync(path.join(dir, 'palettes/themes')));
  assert.ok(!fs.existsSync(path.join(dir, 'themes')));
});

test('a second run changes nothing', async () => {
  const { apply, loadMap } = await load();
  const dir = tree();
  apply(dir, loadMap());
  assert.equal(apply(dir, loadMap()), 0);
});

test('--check fails before the rename and passes after it', async () => {
  const { apply, check, loadMap } = await load();
  const dir = tree();
  const ids = check(dir, loadMap()).map((e) => e.id);
  for (const id of ['palette-key', 'theme-key', 'finish-class', 'layout-path-refs', 'spec-palette-refs']) {
    assert.ok(ids.includes(id), `${id} is reported before the rename`);
  }
  apply(dir, loadMap());
  assert.deepEqual(check(dir, loadMap()), []);
});

test('one slice applies only its own rules', async () => {
  const { apply, loadMap } = await load();
  const dir = tree();
  apply(dir, loadMap(), { slice: 'R4' });
  const deck = read(dir, 'examples/deck.md');
  assert.match(deck, /^palette: indaco$/m);
  assert.match(deck, /^preset: editorial$/m, 'R6 has not run');
  assert.match(deck, /backdrop-40/, 'R7 has not run');
});

test('globs: ** crosses folders, * stays in one', async () => {
  const { globToRegExp } = await load();
  assert.ok(globToRegExp('**/CHANGELOG.md').test('CHANGELOG.md'));
  assert.ok(globToRegExp('**/CHANGELOG.md').test('packages/a/CHANGELOG.md'));
  assert.ok(globToRegExp('backlog.d/**').test('backlog.d/x/y.md'));
  assert.ok(!globToRegExp('lib/*.js').test('lib/a/b.js'));
});

test('a line marked rename-vocabulary: keep is neither renamed nor counted', async () => {
  const { apply, census, loadMap, KEEP } = await load();
  const dir = tree();
  const kept = read(dir, 'test/kept.js');
  assert.ok(kept.includes(`theme: indaco\\n---\\n# A\\n'; // ${KEEP}`), 'the fixture holds a marked stale key');
  const hits = census(dir, loadMap(), { only: 'palette-key' })[0].list;
  assert.ok(!hits.some((h) => h.startsWith('test/kept.js')), 'not counted');
  apply(dir, loadMap());
  assert.equal(read(dir, 'test/kept.js'), kept, 'not renamed');
});

test('--check names every kept line, so the marker never hides one silently', async () => {
  const { census, loadMap } = await load();
  const dir = tree();
  const entry = census(dir, loadMap()).find((e) => e.id === 'palette-key');
  assert.deepEqual(entry.kept, ['test/kept.js:9']);
});

test('a quote in a decision record keeps its words, and --check counts it; a plain line is still caught', async () => {
  const { census, loadMap } = await load();
  const dir = tree();
  fs.mkdirSync(path.join(dir, 'engineering', 'decisions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'engineering', 'decisions', '2026-01-01-x.md'), '> Pick a component for each slide.\n\nPick a component for each slide.\n');
  const map = loadMap();
  const entry = census(dir, map, { only: 'layout-word' })[0];
  assert.deepEqual(entry.list.map((h) => h.split(':').slice(0, 2).join(':')), ['engineering/decisions/2026-01-01-x.md:3'], 'only the plain line counts');
  assert.equal(entry.quoted, 1);
  // The failing arm: without `quotesKept`, the quote counts like any other line.
  const bare = census(dir, { ...map, quotesKept: undefined }, { only: 'layout-word' })[0];
  assert.equal(bare.list.length, 2);
  assert.equal(bare.quoted, 0);
});

test('a record dated after the rename began gets no quote pass: a callout in it is caught', async () => {
  const { census, loadMap } = await load();
  const dir = tree();
  fs.mkdirSync(path.join(dir, 'engineering', 'decisions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'engineering', 'decisions', '2026-12-20-new.md'), '> **Note.** Pick a component for each slide.\n');
  const entry = census(dir, loadMap(), { only: 'layout-word' })[0];
  assert.equal(entry.quoted, 0);
  assert.equal(entry.list.length, 1);
});

test('a deck written as a multi-line template literal is caught at the start of a line, not as an indented object key', async () => {
  const { census, loadMap } = await load();
  const dir = tree();
  fs.writeFileSync(path.join(dir, 'test', 'literal.spec.ts'), "const DECK = `---\ntheme: indaco\n---\n\n# A`;\nconst opts = {\n  theme: 'indaco',\n};\n".replace(/\\n/g, '\n'));
  const hits = census(dir, loadMap(), { only: 'palette-key' })[0].list.filter((h) => h.startsWith('test/literal.spec.ts'));
  assert.deepEqual(hits.map((h) => h.split(':')[1]), ['2'], 'the line-start deck key counts; the indented object key does not');
});

test('a finish named for a strength or mask word stops R7 and fails --check', async () => {
  const { apply, finishNameCollisions, loadMap } = await load();
  const dir = tree();
  assert.deepEqual(finishNameCollisions(dir, loadMap()), [], 'the fixture names no such finish');
  fs.mkdirSync(path.join(dir, 'lib', 'finishes', 'clear'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'lib', 'finishes', 'atrium'), { recursive: true });
  assert.deepEqual(finishNameCollisions(dir, loadMap()), ['clear']);
  assert.throws(() => apply(dir, loadMap(), { slice: 'R7' }), /finish package\(s\) named for a strength or mask word: clear/);
  assert.doesNotThrow(() => apply(dir, loadMap(), { slice: 'R4' }), 'another slice is not held up');
});

test('the axis words the script reserves are the engine\'s own', async () => {
  const { loadMap } = await load();
  const { FINISH_STRENGTH_NAMES, FINISH_MASK_NAMES } = require('../../../lib/finishes/finish-axes.js');
  const words = loadMap().rules.find((r) => r.id === 'finish-class').axisWords;
  assert.deepEqual([...words].sort(), [...FINISH_STRENGTH_NAMES, ...FINISH_MASK_NAMES].sort());
});

test('the word backdrop is caught in prose and identifiers, and the platform\'s own words and the old key in code are kept', async () => {
  const { census, loadMap } = await load();
  const dir = tree();
  const old = 'backdrop'; // rename-vocabulary: keep, the word under test
  const Old = 'Backdrop'; // rename-vocabulary: keep
  fs.writeFileSync(path.join(dir, 'examples', 'word.md'), [
    `A ${old} paints behind the slide.`, // caught
    `const drawn${Old} = true;`, // caught
    `The old \`${old}:\` key folds into \`finish:\`.`, // kept: the old key as code
    `A pill with \`${old}-filter: blur(4px)\` and the ${old}-blur utility.`, // kept: the platform's words
    `dialog::${old} { opacity: 0.5 }`, // kept: the pseudo-element
  ].join('\n'));
  const hits = census(dir, loadMap(), { only: 'backdrop-word' })[0].list.filter((h) => h.startsWith('examples/word.md'));
  assert.deepEqual(hits.map((h) => h.split(':')[1]), ['1', '2']);
});
