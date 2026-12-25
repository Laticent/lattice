/**
 * Integration: the gate's content compare, on real renders and real poppler.
 *
 * regression-gate.mjs compares a golden with its fresh render on what it SAYS as well as how it
 * looks (tools/lib/golden-content.mjs), so the nightly bless carries a change no pixel shows: a
 * renamed Producer, a new title, a word under the pixel floor. The unit tier stubs `pdftotext`;
 * this checks the real path through the CLI's own writer:
 *   - one deck rendered twice says the same thing (nothing volatile leaks into the compare);
 *   - one word changed on one slide is reported as that slide's text;
 *   - a new deck title is reported as the Title.
 *
 * FALSIFIABLE: with the text compare or the Info compare removed from `contentDiff`, the second
 * or third test fails; with a volatile field compared, the first does. Needs Chromium and poppler.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT, EMULATOR, tmpFile } = require('../../helpers/render');

const FIXTURE = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'tabular-digits.md'), 'utf8');

// The test's own temp dir, made at load: renders go there, so nothing touches the tree.
const dir = tmpFile('-golden-content-int');
fs.mkdirSync(dir);
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const content = import('../../../tools/lib/golden-content.mjs');
let m;
// Render a variant of the fixture deck into the test's own temp dir (no asset paths to resolve).
function render(name, edit = (s) => s) {
  const src = path.join(dir, `${name}.md`);
  const out = path.join(dir, `${name}.pdf`);
  fs.writeFileSync(src, edit(FIXTURE));
  const r = spawnSync(process.execPath, [EMULATOR, src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, `render ${name} failed: ${r.stderr}`);
  return out;
}

before(async () => { m = await content; });

describe('golden content compare on real renders', () => {
  test('the same deck rendered twice says the same thing', async () => {
    const a = render('a');
    const b = render('b');
    assert.deepEqual(await m.goldenContentDrift(a, b), []);
    const c = await m.readContent(a);
    assert.ok(c.info.Creator && c.info.Producer, 'the writer names itself'); // not the name: a rename must not break this
    assert.ok(c.text.length >= 1 && c.text[0].includes('Glossary'), 'pdftotext read the slide');
  });

  test('one word changed on a slide is its text', async () => {
    const d = await m.goldenContentDrift(render('a'), render('w', (s) => s.replace('Share of eligible', 'Share of qualifying')));
    assert.deepEqual(d, ['text: page 1']);
  });

  test('a new deck title is its Title', async () => {
    const d = await m.goldenContentDrift(render('a'), render('t', (s) => s.replace('palette: indaco', 'title: A renamed deck\npalette: indaco')));
    assert.ok(d.some((l) => /^Title: .* → "A renamed deck"$/.test(l)), `got ${JSON.stringify(d)}`);
  });
});
