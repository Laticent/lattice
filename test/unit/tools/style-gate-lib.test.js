const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// The loader gate's live comparison (tools/style-gate-lib.mjs `compareLive`), on synthetic sessions. A session is
// `{ live, keys }`: per-element style hashes and each element's stable key and group, as `pageFingerprint` and
// `pageKeys` read them in the page.
const session = (groups, hashOf = () => 1, extras = []) => {
  const keys = [];
  const live = [];
  for (const [g, ks] of groups) {
    for (const k of ks) {
      keys.push({ k, g });
      live.push(hashOf(k));
    }
  }
  return { keys, live: [...live, ...extras] };
};
const range = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}/${i + 1}`);
const SLIDE = ['slide 1', range('s1/p', 6)];
const FIGURE = ['slide 2 flowchart 1', range('s2/svg/path', 40)];
const AFTER = ['slide 3', range('s3/li', 30)];
// The same figure, drawn with four more elements at its start: what `examples/flowchart.md` did across loads.
const SHIFTED = ['slide 2 flowchart 1', [...range('s2/svg/g', 4), ...range('s2/svg/path', 40)]];

// The comparison this replaces, by index, kept here as the failing arm.
const byIndex = (a, a2, b) => {
  const n = Math.min(a.live.length, b.live.length);
  let d = a.live.length === b.live.length ? 0 : Math.abs(a.live.length - b.live.length);
  for (let i = 0; i < n; i++) if (a.live[i] === a2.live[i] && a.live[i] !== b.live[i]) d++;
  return d;
};

describe('compareLive: the loader gate matches live elements by key', async () => {
  const { compareLive } = await import('../../../tools/style-gate-lib.mjs');
  const distinct = (k) => [...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

  it('a figure that drew more elements is ONE named difference, where the index comparison counted every shift', () => {
    const a = session([SLIDE, FIGURE, AFTER], distinct);
    const b = session([SLIDE, SHIFTED, AFTER], distinct);
    assert.ok(byIndex(a, a, b) > 30, `the old comparison counts the shift (${byIndex(a, a, b)})`);
    const r = compareLive(a, a, b);
    assert.equal(r.differing, 1);
    assert.deepEqual(r.structural, ['slide 2 flowchart 1 drew a different structure']);
    assert.deepEqual(r.noisy, []);
  });

  it('the slide around a figure that drew differently goes with it, as the same one difference', () => {
    // The figure's own slide: its other elements resize with it (measured: 50 more elements on one slide, under load).
    const MATES = ['slide 2', range('s2/p', 6)];
    const a = session([SLIDE, MATES, FIGURE, AFTER], distinct);
    const b = session([SLIDE, MATES, SHIFTED, AFTER], (k) => (k.startsWith('s2/p/') ? 0 : distinct(k)));
    const r = compareLive(a, a, b);
    assert.equal(r.differing, 1);
    assert.deepEqual(r.structural, ['slide 2 flowchart 1 drew a different structure']);
    // A loader difference on another slide is still counted beside it.
    const c = session([SLIDE, MATES, SHIFTED, AFTER], (k) => (k.startsWith('s2/p/') || k === 's3/li/1' ? 0 : distinct(k)));
    assert.equal(compareLive(a, a, c).differing, 2);
  });

  it('a figure the two whole-sheet loads already disagree on is noise, not a difference', () => {
    const a = session([SLIDE, FIGURE, AFTER], distinct);
    const a2 = session([SLIDE, SHIFTED, AFTER], distinct);
    const r = compareLive(a, a2, a2);
    assert.equal(r.differing, 0);
    assert.deepEqual(r.noisy, ['slide 2 flowchart 1']);
  });

  it('still counts each element whose style the loader changed, and nothing the two loads disagree on', () => {
    const a = session([SLIDE, FIGURE, AFTER], distinct);
    const b = session([SLIDE, FIGURE, AFTER], (k) => (k === 's3/li/7' ? 0 : distinct(k)));
    const a2 = session([SLIDE, FIGURE, AFTER], (k) => (k === 's1/p/2' ? 0 : distinct(k)));
    const changed = session([SLIDE, FIGURE, AFTER], (k) => (k === 's3/li/7' || k === 's1/p/2' ? 0 : distinct(k)));
    assert.equal(compareLive(a, a, b).differing, 1, 'one element the loader changed');
    assert.equal(compareLive(a, a2, changed).differing, 1, 'the element the two loads disagree on is not counted');
  });

  it('compares the entries past the keys (the animation names) as before', () => {
    const a = session([SLIDE], distinct, ['fade|slide']);
    const b = session([SLIDE], distinct, ['']);
    assert.equal(compareLive(a, a, b).differing, 1);
  });
});
