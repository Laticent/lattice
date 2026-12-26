// FFM 1.0 §2.1, the version line: one reader (lib/core/ffm-version.js), two callers (lint-core's `ffm-version`
// and the command line's refusal). Failing arm for each: a reader that accepts every major would pass the kernel's
// "newer-major" case only by accident, so each case names the problem it expects.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

const { readFfmVersion, ffmVersionMessage, FFM_MAJOR } = require('../../../lib/core/ffm-version');
const { lintText } = require('../../../lib/authoring/lint');

test('readFfmVersion: absent, the same major, a newer major, an older major, and not a version', () => {
  assert.equal(FFM_MAJOR, 1);
  assert.deepEqual(readFfmVersion(null), { stated: false, raw: null, ok: true, major: 1, minor: 0, problem: null });
  assert.deepEqual(readFfmVersion(''), { stated: false, raw: null, ok: true, major: 1, minor: 0, problem: null });
  assert.deepEqual(readFfmVersion('1.0'), { stated: true, raw: '1.0', ok: true, major: 1, minor: 0, problem: null });
  assert.deepEqual(readFfmVersion('1.7'), { stated: true, raw: '1.7', ok: true, major: 1, minor: 7, problem: null });
  assert.deepEqual(readFfmVersion('1'), { stated: true, raw: '1', ok: true, major: 1, minor: 0, problem: null });
  assert.equal(readFfmVersion('2.0').problem, 'newer-major');
  assert.equal(readFfmVersion('0.9').problem, 'older-major');
  // A patch version is a version (EXTENDING §7), and any value naming another major is refused, never read as 1.0.
  assert.deepEqual(readFfmVersion('1.0.1'), { stated: true, raw: '1.0.1', ok: true, major: 1, minor: 0, problem: null });
  for (const other of ['2.0.0', 'v2', '+2', '2.x']) assert.equal(readFfmVersion(other).problem, 'newer-major', other);
  for (const bad of ['one', 'v1', '1.x', '-1']) assert.equal(readFfmVersion(bad).problem, 'malformed', bad);
  assert.equal(ffmVersionMessage(readFfmVersion('1.0')), null);
  assert.match(ffmVersionMessage(readFfmVersion('2.0')), /FFM 2\.0.*FFM 1\.x/);
});

function ffmFindings(source) {
  return lintText(source).filter((f) => f.rule === 'ffm-version');
}

test('lint: an unknown major and a non-version are errors, a 1.x line and no line are clean', () => {
  const deck = (v) => `---\nffm: ${v}\n---\n\n# Hi\n`;
  assert.deepEqual(ffmFindings(deck('1.0')), []);
  assert.deepEqual(ffmFindings(deck('1.4')), []);
  assert.deepEqual(ffmFindings('---\npalette: indaco\n---\n\n# Hi\n'), []);
  const newer = ffmFindings(deck('2.0'));
  assert.equal(newer.length, 1);
  assert.equal(newer[0].severity, 'error');
  assert.equal(newer[0].slide, 0);
  const odd = ffmFindings(deck('one'));
  assert.equal(odd.length, 1);
  assert.equal(odd[0].severity, 'error');
  // `ffm:` is a key the table knows, so it is never also `unknown-key`.
  assert.equal(lintText(deck('1.0')).filter((f) => f.rule === 'unknown-key' && f.classToken === 'ffm').length, 0);
});

test('command line: refuses an unknown major before rendering, and says why', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffm-version-'));
  try {
    const src = path.join(dir, 'deck.md');
    fs.writeFileSync(src, '---\nffm: 2.0\n---\n\n# Hi\n');
    const r = spawnSync(process.execPath, [path.join(__dirname, '../../../feybon.js'), src, path.join(dir, 'deck.html'), '-q'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /this Feybon reads FFM 1\.x/);
    assert.equal(fs.existsSync(path.join(dir, 'deck.html')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The engine refuses too, so every host (the Studio, the docs preview, the CLI) shows the same answer (HARD RULE #1).
// Failing arm: remove the `ffmRefusalOf` block from lib/engine/index.js `render` and the deck renders as FFM 1.0.
test('the engine renders a notice, not the deck, for another major, and escapes the value it quotes', () => {
  const { render } = require('../../../lib/engine');
  const refused = render('---\npalette: cuoio\nffm: 2.0\n---\n\n# Secret plan\n');
  assert.deepEqual(refused.diagnostics.map((d) => d.id), ['ffm/major']);
  assert.match(refused.html, /This deck can.t be shown/);
  assert.doesNotMatch(refused.html, /Secret plan/);
  const hostile = render('---\nffm: 3.0<script>alert(1)</script>\n---\n\n# Hi\n');
  assert.doesNotMatch(hostile.html, /<script>alert/);
  // Markdown in the value is literal text too: no link, no emphasis inside the engine's own notice.
  const phish = render('---\nffm: 2 [click](https://evil.example) **x**\n---\n\n# Hi\n');
  assert.doesNotMatch(phish.html, /<a [^>]*evil\.example/);
  assert.doesNotMatch(phish.html, /<strong>x<\/strong>/);
  // A line that is not a version is refused too, never read as 1.0 (EXTENDING §6).
  // Failing arm: let ffmRefusalOf return null for 'malformed' and this deck renders its heading.
  const odd = render('---\nffm: two\n---\n\n# Secret plan\n');
  assert.deepEqual(odd.diagnostics.map((d) => d.id), ['ffm/version']);
  // YAML's null states no version, as an empty line does.
  for (const none of ['~', 'null']) assert.match(render(`---\nffm: ${none}\n---\n\n# Hi\n`).html, /Hi<\/h1>/, none);
  assert.doesNotMatch(odd.html, /Secret plan/);
  const fine = render('---\nffm: 1.0.1\n---\n\n# Hi\n');
  assert.equal(fine.diagnostics, undefined);
  assert.match(fine.html, /Hi<\/h1>/);
});
