/**
 * Unit: tools/merge-question.mjs's ledger — one question per PR per head, but a question built and never
 * answered (a dialog lost to a restart) is asked again (owner, 2026-12-06, Workflow 1.0, pain 8).
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let mq;
before(async () => {
  mq = await import(path.join(__dirname, '..', '..', '..', 'tools', 'merge-question.mjs'));
});

const PR = { number: 3811, head: 'abcdef1', title: 'x', level: 'VERY HIGH' };
const T0 = '2026-12-06T10:00:00.000Z';
const ms = (iso) => Date.parse(iso);

test('a built question blocks a re-ask only while it is answered, or pending and recent', () => {
  const built = mq.recordAsked([PR], {}, T0);
  assert.equal(built['#3811@abcdef1'].answered, false);
  assert.equal(mq.filterAsked([PR], built, ms(T0) + 5 * 60_000).ask.length, 0, 'the dialog may still be open');
  assert.equal(mq.filterAsked([PR], built, ms(T0) + mq.PENDING_MS + 1).ask.length, 1, 'never answered: ask again');
  const answered = mq.markAnswered([3811], built);
  assert.equal(mq.filterAsked([PR], answered, ms(T0) + 10 * mq.PENDING_MS).ask.length, 0, 'answered: never again at this head');
  // A new head or a new level asks again, as before.
  assert.equal(mq.filterAsked([{ ...PR, head: '1234567' }], answered, ms(T0)).ask.length, 1);
  assert.equal(mq.filterAsked([{ ...PR, level: 'HIGH' }], answered, ms(T0)).ask.length, 1);
  // A ledger entry from before this rule counts as answered.
  assert.equal(mq.filterAsked([PR], { '#3811@abcdef1': { level: 'VERY HIGH', at: T0 } }, ms(T0) + 10 * mq.PENDING_MS).ask.length, 0);
  // markAnswered touches only the PRs named.
  const two = mq.recordAsked([PR, { ...PR, number: 3812 }], {}, T0);
  assert.equal(mq.markAnswered([3811], two)['#3812@abcdef1'].answered, false);
});

test('the CLI marks answers with --answered', () => {
  let saved = JSON.stringify(mq.recordAsked([PR], {}, T0));
  const io = { readFile: () => saved, writeFile: (_f, t) => { saved = t; }, err: () => {}, out: () => {} };
  assert.equal(mq.cli(['--ledger', 'x.json', '--answered', '3811'], io), 0);
  assert.equal(JSON.parse(saved)['#3811@abcdef1'].answered, true);
  assert.equal(mq.cli(['--ledger', 'x.json', '--answered'], io), 2, 'no numbers: refused');
});

test('--answered refuses a ledger that is not an object, skips a null entry, and writes nothing on --dry-run (checker on ec889c97)', () => {
  let writes = 0;
  const io = (text) => ({ readFile: () => text, writeFile: () => { writes++; }, err: () => {}, out: () => {} });
  assert.equal(mq.cli(['--ledger', 'x.json', '--answered', '1'], io('null')), 2);
  assert.equal(mq.cli(['--ledger', 'x.json', '--answered', '1'], io('{"#1@abcdef1":null}')), 0);
  assert.equal(writes, 1);
  assert.equal(mq.cli(['--ledger', 'x.json', '--dry-run', '--answered', '1'], io('{}')), 0);
  assert.equal(writes, 1, '--dry-run wrote the ledger');
});
