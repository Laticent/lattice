/**
 * Every approved lens in a tracked example deck still exports (`--lens <id>` reads the same `materialize`).
 *
 * An approval hashes the deck's source inputs (approval v2, engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §4.2), so a sweep that rewrites a demo deck's front matter (the vocabulary rename, #4403, turned `theme:` into
 * `palette:`) leaves its lens unapproved and its own `--lens` command refuses with "the deck changed since the lens was
 * approved". This catches that in the inner loop. A deck that changes on purpose is approved again in the Studio's
 * Lenses panel, or re-hashed with `approvalHashV2` when only its wording moved.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
/** `  <id>: { …, approved: "sha256…" }`: a lens entry that carries an approval. */
const APPROVED_LENS = /^\s+([a-z][\w-]*):\s*\{[^\n]*\bapproved:\s*"sha256/gm;

function approvedLenses() {
  const files = execFileSync('git', ['ls-files', 'examples/*.md'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const out = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of text.matchAll(APPROVED_LENS)) out.push({ file, id: m[1], text });
  }
  return out;
}

test('every approved lens in examples/ is still current', async () => {
  const { materialize, openDoc } = await import('@laticent/lente');
  const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
  const found = approvedLenses();
  assert.ok(found.length >= 3, `expected the lens demo decks, found ${found.length}`);
  const refused = found
    .map(({ file, id, text }) => ({ file, id, r: materialize(openDoc(latticeCutAdapter, text), id) }))
    .filter(({ r }) => !r.ok)
    .map(({ file, id, r }) => `${file} lens "${id}": ${r.reason}`);
  assert.deepEqual(refused, []);
});

test('failing arm: a front-matter key rewritten after approval refuses as drifted', async () => {
  const { materialize, openDoc } = await import('@laticent/lente');
  const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
  const found = approvedLenses().find((l) => /^palette:/m.test(l.text));
  assert.ok(found, 'the failing arm needs an approved example deck that sets palette:');
  const { file, id, text } = found;
  const r = materialize(openDoc(latticeCutAdapter, text.replace(/^palette:/m, 'theme:')), id);
  assert.equal(r.ok, false, file);
  assert.equal(r.reason, 'drifted');
});
