/**
 * Unit: tools/check-no-pdf-in-pr.mjs — a pull request may not add or change a committed PDF.
 *
 * The nightly bless bot is the one writer of golden PDFs (2026-10-06-goldens-bot-blessed.md
 * §2.3). A false pass puts PDFs back on the conflict path; a false fail blocks the bless PR,
 * which is the only PR that must carry them. Both directions are pinned.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

let m;
const load = async () => {
  m = await import('../../../tools/check-no-pdf-in-pr.mjs');
};

test('an added or modified PDF fails', async () => {
  await load();
  for (const status of ['A', 'M']) {
    const r = m.judge([{ status, path: 'examples/x.pdf' }]);
    assert.equal(r.ok, false, status);
    assert.deepEqual(r.offending, ['examples/x.pdf']);
  }
});

test('a renamed-and-changed or copied PDF fails on its new path', async () => {
  await load();
  const rows = m.parseNameStatus('R099\texamples/old.pdf\texamples/new.pdf\nC100\ta.pdf\tb.pdf\n');
  const r = m.judge(rows);
  assert.equal(r.ok, false);
  assert.deepEqual(r.offending, ['examples/new.pdf', 'b.pdf']);
});

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

test('a byte-identical rename passes: a moved folder writes no new PDF bytes', async () => {
  // Failing arm: drop the rename exemption from judge() and this fails.
  await load();
  const rows = m.parseRaw(`:100644 100644 ${A} ${A} R100\tlib/components/kpi/kpi.gallery.light.pdf\tlib/layouts/evidence/kpi/kpi.gallery.light.pdf\n`);
  const r = m.judge(rows);
  assert.equal(r.ok, true);
  assert.deepEqual(r.offending, []);
});

test('a rename git scores R100 whose bytes changed still fails: the blob ids decide, not the score', async () => {
  // Git scores similarity by chunk hashes, so swapped chunks still read R100. Failing arm: exempt on
  // the status alone (`c.status === 'R100'`) and this passes the changed file.
  await load();
  const r = m.judge(m.parseRaw(`:100644 100644 ${A} ${B} R100\texamples/old.pdf\texamples/new.pdf\n`));
  assert.equal(r.ok, false);
  assert.deepEqual(r.offending, ['examples/new.pdf']);
});

test('deleting a PDF is allowed (a PR that removes a deck removes its PDF)', async () => {
  await load();
  assert.equal(m.judge(m.parseNameStatus('D\texamples/gone.pdf\n')).ok, true);
});

test('no PDF in the diff passes', async () => {
  await load();
  assert.equal(m.judge([]).ok, true);
});

test('the bless PR is exempt, by its branch in this repository', async () => {
  await load();
  const rows = [{ status: 'M', path: 'lib/layouts/a/a.gallery.light.pdf' }];
  assert.equal(m.judge(rows, { headRef: 'chore/golden-bless', sameRepo: true }).ok, true);
});

test('look-alikes and forks are not exempt', async () => {
  await load();
  const rows = [{ status: 'M', path: 'x.pdf' }];
  for (const ctx of [
    { headRef: 'chore/golden-bless', sameRepo: false },
    { headRef: 'chore/golden-bless' },
    { headRef: 'chore/golden-bless-fix', sameRepo: true },
    { headRef: 'claude/chore/golden-bless', sameRepo: true },
  ]) {
    assert.equal(m.judge(rows, ctx).ok, false, JSON.stringify(ctx));
  }
});

test('the families the bless never writes are still committed by pull requests', async () => {
  await load();
  for (const f of [
    'kit/Sample-Deck.pdf',
    'examples/chart-theme-gallery/indaco.pdf',
  ]) {
    assert.equal(m.judge([{ status: 'A', path: f }]).ok, true, f);
  }
  // A bot-owned golden beside them is still refused.
  assert.equal(m.judge([{ status: 'A', path: 'examples/chart-theme.pdf' }]).ok, false);
  // So is a PDF beside a dated decision record: that family left PDF_OWNERSHIP with its last file (2026-12-25).
  assert.equal(m.judge([{ status: 'A', path: 'engineering/decisions/2026-10-08-some-note.pdf' }]).ok, false);
});
