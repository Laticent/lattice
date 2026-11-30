/**
 * Unit: tools/split-doc.mjs, the tool that cuts engineering/workflow.md into per-topic files.
 *
 * The split must change no meaning. Each guarantee is pinned with the case that breaks it: a
 * dropped, doubled or reworded line fails `verifySplit`; a heading the map forgot stops the
 * plan; a citation that names the wrong file fails `brokenCites`. The reference rewrites are
 * pinned one shape at a time, and the last test runs the committed map against today's doc.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
let sd;
before(async () => {
  sd = await import(path.join(ROOT, 'tools', 'split-doc.mjs'));
});

const DOC = [
  '# Big doc',
  '',
  '## Alpha — the first',
  '',
  'Alpha text. See §Gamma and §Beta.',
  '',
  '```md',
  '## Not a heading',
  '```',
  '',
  '### Sub alpha',
  '',
  '## Beta',
  '',
  'Beta text, §Sub alpha, then §Beta.',
  '',
  '## Gamma (HARD RULE #9)',
  '',
  'Gamma text; `engineering/development.md` §Waiting stays.',
  '',
].join('\n');

const MAP = {
  doc: 'engineering/big.md',
  dir: 'engineering/big',
  intro: 'The index.',
  files: [
    { file: 'one.md', title: 'One', when: 'First', sections: ['Alpha — the first', 'Gamma (HARD RULE #9)'] },
    { file: 'two.md', title: 'Two', when: 'Second', sections: ['Beta'] },
  ],
};

test('a `## ` inside a fenced block is not a section', () => {
  const { sections } = sd.parseSections(DOC);
  assert.deepEqual(
    sections.map((s) => s.heading),
    ['Alpha — the first', 'Beta', 'Gamma (HARD RULE #9)'],
  );
});

test('the plan puts each section in its file, in order, and the split verifies', () => {
  const { files, errors } = sd.planSplit(DOC, MAP);
  assert.deepEqual(errors, []);
  const one = files.get('one.md');
  assert.ok(one.startsWith('# One\n\n## Alpha — the first\n'));
  assert.ok(one.indexOf('## Alpha') < one.indexOf('## Gamma'));
  assert.ok(!one.includes('## Beta'));
  assert.ok(files.get('big.md').includes('[`two.md`](big/two.md)'));
  assert.ok(files.get('big.md').startsWith('# Big doc\n'));
  assert.deepEqual(sd.verifySplit(DOC, files, MAP), []);
});

test('a dropped, doubled or reworded line fails verification', () => {
  const { files } = sd.planSplit(DOC, MAP);
  const drop = new Map(files).set('two.md', files.get('two.md').replace('Beta text, ', ''));
  assert.ok(sd.verifySplit(DOC, drop, MAP).length > 0, 'a reworded line passed');
  const lose = new Map(files).set('two.md', files.get('two.md').replace(/\nBeta text[^\n]*\n/, '\n'));
  assert.ok(sd.verifySplit(DOC, lose, MAP).length > 0, 'a dropped line passed');
  const twice = new Map(files).set('two.md', `${files.get('two.md')}Gamma text; \`engineering/development.md\` §Waiting stays.\n`);
  assert.ok(sd.verifySplit(DOC, twice, MAP).length > 0, 'a doubled line passed');
  const untitled = new Map(files).set('one.md', files.get('one.md').replace('# One\n\n', ''));
  assert.ok(sd.verifySplit(DOC, untitled, MAP).length > 0, 'a missing title line passed');
});

test('a heading the map forgot, or maps twice, stops the plan', () => {
  const forgot = { ...MAP, files: [MAP.files[0]] };
  assert.match(sd.planSplit(DOC, forgot).errors.join('\n'), /"## Beta" is in the doc but not in the map/);
  const twice = { ...MAP, files: [...MAP.files, { file: 'x.md', title: 'X', when: 'x', sections: ['Beta'] }] };
  assert.match(sd.planSplit(DOC, twice).errors.join('\n'), /"Beta" is mapped twice/);
  const stale = { ...MAP, files: [...MAP.files, { file: 'x.md', title: 'X', when: 'x', sections: ['Delta'] }] };
  assert.match(sd.planSplit(DOC, stale).errors.join('\n'), /"Delta" is in the map but not in the doc/);
});

test('a bare citation in moved text gets the path of the file that now holds it', () => {
  const { files } = sd.planSplit(DOC, MAP);
  // §Gamma stays in one.md, so it is left alone; §Beta moved to two.md, so it gets the path.
  assert.ok(files.get('one.md').includes('Alpha text. See §Gamma and `engineering/big/two.md` §Beta.'));
  // §Sub alpha lives in one.md; §Beta, chained after it, names its own file so it cannot be
  // read as one.md's.
  assert.ok(files.get('two.md').includes('Beta text, `engineering/big/one.md` §Sub alpha, then `engineering/big/two.md` §Beta.'));
  // Another doc's citation is never touched, nor is a heading.
  assert.ok(files.get('one.md').includes('`engineering/development.md` §Waiting stays.'));
  assert.ok(files.get('one.md').includes('\n## Gamma (HARD RULE #9)\n'));
});

function refs(text, extra = {}) {
  const owner = new Map(MAP.files.flatMap((f) => f.sections.map((h) => [h, f.file])));
  const table = sd.headingTable(DOC, owner);
  return sd.rewriteRefs(text, { doc: MAP.doc, dir: MAP.dir, table, ...extra });
}

test('a citation elsewhere keeps its path style and gets the right file', () => {
  assert.equal(refs('see `engineering/big.md` §Beta.').text, 'see `engineering/big/two.md` §Beta.');
  assert.equal(refs('see big.md §Gamma here').text, 'see big/one.md §Gamma here');
  assert.equal(refs('see `../big.md` § Beta').text, 'see `../big/two.md` § Beta');
  // A shortened or emoji-led citation still resolves; so does one wrapped onto the next line.
  assert.equal(refs('big.md §Alpha, then').text, 'big/one.md §Alpha, then');
  assert.equal(refs('// big.md §Sub\n// alpha here').text, '// big/one.md §Sub\n// alpha here');
});

test('a chained citation into another file gets that file; one into the same file does not', () => {
  assert.equal(refs('(`big.md` §Beta, §Gamma)').text, '(`big/two.md` §Beta, `big/one.md` §Gamma)');
  assert.equal(refs('(big.md §Alpha and §Gamma)').text, '(big/one.md §Alpha and §Gamma)');
});

test('an anchor link is repointed; an unknown citation is left and reported', () => {
  assert.equal(refs('[b](../engineering/big.md#beta)').text, '[b](../engineering/big/two.md#beta)');
  const r = refs('see `big.md` §Nowhere');
  assert.equal(r.text, 'see `big.md` §Nowhere');
  assert.equal(r.unresolved.length, 1);
  // Bare citations outside the doc are another doc's, unless the file is an index of this one.
  assert.equal(refs('per §Beta').text, 'per §Beta');
  assert.equal(refs('per §Beta', { bareMeansDoc: true }).text, 'per `big/two.md` §Beta');
});

test('a citation that names a file without the heading is broken', () => {
  const owner = new Map(MAP.files.flatMap((f) => f.sections.map((h) => [h, f.file])));
  const table = sd.headingTable(DOC, owner);
  const headingsByFile = new Map(MAP.files.map((f) => [f.file, table.filter((h) => h.file === f.file)]));
  const ctx = { dir: MAP.dir, headingsByFile };
  assert.deepEqual(sd.brokenCites('`big/two.md` §Beta and `big/one.md` §Sub alpha', ctx), []);
  assert.equal(sd.brokenCites('`big/two.md` §Gamma', ctx).length, 1);
  assert.equal(sd.brokenCites('`big/three.md` §Beta', ctx).length, 1);
});

test('the committed map splits today’s engineering/workflow.md with nothing lost', () => {
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'split-doc-workflow.json'), 'utf8'));
  const text = fs.readFileSync(path.join(ROOT, map.doc), 'utf8');
  const { files, errors } = sd.planSplit(text, map);
  assert.deepEqual(errors, []);
  assert.deepEqual(sd.verifySplit(text, files, map), []);
  assert.ok(map.files.length >= 8 && map.files.length <= 15, `${map.files.length} files`);
});

test('escapeRe makes any string a literal, backslash included', () => {
  for (const raw of ['workflow.md', 'a\\b.md', 'x+(y)[z]{1}|^$*?/-.md']) {
    assert.ok(new RegExp(`^${sd.escapeRe(raw)}$`).test(raw), raw);
  }
  assert.ok(!new RegExp(`^${sd.escapeRe('a.md')}$`).test('abmd'));
});
