// tools/studio-release.js: which release feybon.studio may serve next. Every refusal here stands beside a case that
// publishes, so a rule that always refuses (or never does) fails.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decide, liveBuild, parseArgs, readLive, releaseIn } = require('../../../tools/studio-release.js');

const A = 'a'.repeat(40);
const live = (version, commit = 'bbbbbbb') => ({ version, commit });
const rel = (version, commit = A, onMain = true) => ({ version, commit, onMain });

test('a newer release is published, by itself and by hand', () => {
  for (const byHand of [false, true]) {
    assert.equal(decide(rel('1.0.0-rc.3'), live('1.0.0-rc.2'), byHand).publish, true);
    assert.equal(decide(rel('1.0.0'), live('1.0.0-rc.10'), byHand).publish, true);
    assert.equal(decide(rel('1.0.1'), live('1.0.0'), byHand).publish, true);
  }
});

test('an older release never is: automatic runs do nothing, a request by hand fails out loud', () => {
  const auto = decide(rel('1.0.0'), live('1.0.1'), false);
  assert.deepEqual([auto.publish, auto.error], [false, false]);
  const hand = decide(rel('1.0.0'), live('1.0.1'), true);
  assert.deepEqual([hand.publish, hand.error], [false, true]);
  assert.equal(decide(rel('1.0.0-rc.9'), live('1.0.0-rc.10'), true).publish, false);
});

test('the day this landed: the live build says rc.2 but is newer than the rc.2 tag, so the tag is refused', () => {
  assert.equal(decide(rel('1.0.0-rc.2', A), live('1.0.0-rc.2', '89946a4'), true).publish, false);
  // The same release, from its own commit, may be published again by hand, and is nothing to do for an automatic run.
  assert.equal(decide(rel('1.0.0-rc.2', A), live('1.0.0-rc.2', 'aaaaaaa'), true).publish, true);
  assert.equal(decide(rel('1.0.0-rc.2', A), live('1.0.0-rc.2', 'aaaaaaa'), false).publish, false);
});

test('a tag on a commit that never reached main is refused: the job that builds it holds the Cloudflare key', () => {
  for (const byHand of [false, true]) assert.equal(decide(rel('1.0.1', A, false), live('1.0.0'), byHand).publish, false);
});

test('once a release is live, candidates stay on the test address', () => {
  assert.equal(decide(rel('1.1.0-rc.1'), live('1.0.3'), false).publish, false);
  assert.equal(decide(rel('1.1.0'), live('1.0.3'), false).publish, true);
});

test('a run that released nothing publishes nothing', () => {
  assert.deepEqual(decide(null, live('1.0.0'), false).publish, false);
  assert.equal(releaseIn(['']), null);
  assert.equal(releaseIn(['@laticent/battuta@0.1.1', '@laticent/feybon@1.0.1', 'feybon@1.0.1']), null);
  assert.equal(releaseIn(['@laticent/feybon@1.0.1', 'v1.0.1']), '1.0.1');
});

test('only a whole commit or a release tag is taken', () => {
  assert.deepEqual(parseArgs(['--tag', 'v1.0.1']), { byHand: true, value: 'v1.0.1' });
  assert.deepEqual(parseArgs(['--at', A]), { byHand: false, value: A });
  for (const bad of [[], ['--tag'], ['--tag', ''], ['--tag', '1.0.1'], ['--tag', 'v1;ls'], ['--at', 'main'], ['--at', '--all'], ['--x', A], ['--at', A, 'x']]) assert.throws(() => parseArgs(bad), undefined, bad.join(' '));
});

test('the live version is read from the page, and a page that does not say it publishes nothing', async () => {
  const page = '<meta name="feybon-build" content="1.0.0-rc.2 89946a4 2027-01-02">';
  assert.deepEqual(liveBuild(page), { version: '1.0.0-rc.2', commit: '89946a4' });
  assert.equal(liveBuild('<title>down</title>'), null);
  const answer = (ok, body) => async () => ({ ok, status: ok ? 200 : 503, text: async () => body });
  assert.equal((await readLive(answer(true, page))).commit, '89946a4');
  await assert.rejects(readLive(answer(true, '<title>down</title>')), /did not say which version/);
  await assert.rejects(readLive(answer(false, page)), /status 503/);
});
