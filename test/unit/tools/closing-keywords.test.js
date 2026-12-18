/**
 * Unit: closing keywords that would close an open PR
 * (.github/scripts/closing-keywords.js, wired in pr-closing-keywords.yml).
 *
 * The failing arm replays #4241, whose merge closed the open PR #4137.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { closingRefs, mergeClosingRefs, openPrRefs, queuePrNumber } = require(
  path.join(__dirname, '../../../.github/scripts/closing-keywords.js'),
);

const R = { owner: 'laticent', repo: 'lattice' };
// #4137 is an open PR, #4000 an open issue, #3900 a merged PR.
const STATE = {
  4137: { isPr: true, state: 'open' },
  4000: { isPr: false, state: 'open' },
  3900: { isPr: true, state: 'closed' },
};
const lookup = async (n) => STATE[n] || null;

describe('closingRefs', () => {
  test('binds every keyword form', () => {
    for (const k of ['close', 'closes', 'closed', 'fix', 'fixes', 'fixed', 'resolve', 'resolves', 'resolved']) {
      assert.deepEqual(closingRefs(`${k} #7`, R), [7], k);
    }
  });
  test('only the first ref after a keyword binds', () => {
    assert.deepEqual(closingRefs('Fixes #1, #2 and #3', R), [1]);
  });
  test('same-repo long refs and URLs count; other repos do not', () => {
    const t = 'fix Laticent/Lattice#5. closes https://github.com/laticent/lattice/pull/6. ' +
      'fixes other/repo#8. closes https://github.com/other/repo/issues/9';
    assert.deepEqual(closingRefs(t, R), [5, 6]);
  });
  test('code is ignored only when asked', () => {
    assert.deepEqual(closingRefs('see `fix #4137`', { ...R, ignoreCode: true }), []);
    assert.deepEqual(closingRefs('see `fix #4137`', R), [4137]);
  });
  test('colon forms bind; a ref glued to a word does not', () => {
    assert.deepEqual(closingRefs('Fixes:#5, fixes: #6, close #7abc', R), [5, 6]);
  });
  test('a keyword inside a word does not bind', () => {
    assert.deepEqual(closingRefs('prefix #3, hotfixes #4', R), []);
  });
});

describe('open-PR arm', () => {
  test('FAILS: the #4241 case, keyword in a commit message inside backticks', async () => {
    const refs = mergeClosingRefs({
      ...R, self: 4241, body: 'Follow-up to the flake work.',
      commits: ['test(ci): stabilize the run\n\nThe old note said `fix #4137`.'],
    });
    const hits = await openPrRefs(refs, lookup);
    assert.deepEqual(hits, [{ number: 4137, where: 'a commit message' }]);
  });
  test('FAILS: keyword in the body names an open PR', async () => {
    const hits = await openPrRefs(mergeClosingRefs({ ...R, self: 1, body: 'Fixes #4137' }), lookup);
    assert.equal(hits.length, 1);
  });
  test('PASSES: keyword names an issue, a closed PR, or the PR itself', async () => {
    const refs = mergeClosingRefs({
      ...R, self: 4137, body: 'Closes #4000, closes #3900, fixes #4137', title: 'fix #4000',
    });
    assert.deepEqual(refs.map((r) => r.number), [4000, 3900]);
    assert.deepEqual(await openPrRefs(refs, lookup), []);
  });
  test('one lookup per number', async () => {
    const calls = [];
    const refs = mergeClosingRefs({ ...R, self: 1, body: 'fix #4000', commits: ['fix #4000', 'closes #4000'] });
    await openPrRefs(refs, async (n) => { calls.push(n); return STATE[n]; });
    assert.deepEqual(calls, [4000]);
  });
});

describe('queuePrNumber', () => {
  test('reads the PR from a merge-queue ref', () => {
    assert.equal(queuePrNumber('refs/heads/gh-readonly-queue/main/pr-4245-91b1d9eb3676845114bb2157f3c12f25336629c2'), 4245);
    assert.equal(queuePrNumber('refs/heads/gh-readonly-queue/release/v2/pr-7-abc123'), 7);
  });
  test('names no PR for any other ref, so the job fails closed', () => {
    for (const ref of ['refs/heads/main', 'refs/heads/pr-12-abc', '', undefined]) assert.equal(queuePrNumber(ref), null, String(ref));
  });
});
