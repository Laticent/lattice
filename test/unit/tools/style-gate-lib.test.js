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

describe('loader gate: keys and hashes describe the same elements', () => {
  // `pageKeys` runs in the page; jsdom stands in for it. A literal section nested in a slide (the engine allows one)
  // used to be listed twice by the keys and once by the hashes, so every key after it read another element's hash.
  const { JSDOM, VirtualConsole } = require('jsdom');
  // jsdom has no pseudo-element styles and says so on every read; the base element's styles are what these tests use.
  const pageOf = (html) => new JSDOM(html, { runScripts: 'outside-only', virtualConsole: new VirtualConsole() }).window;
  const keysOf = async (html) => {
    const { pageKeys, pageFingerprint } = await import('../../../tools/style-gate-lib.mjs');
    const w = pageOf(html);
    const keys = JSON.parse(w.eval(`JSON.stringify((${pageKeys})())`));
    return { keys, hashed: w.eval(`(${pageFingerprint})()`).length };
  };
  const hashesOf = async (html) => {
    const { pageFingerprint } = await import('../../../tools/style-gate-lib.mjs');
    return JSON.parse(pageOf(html).eval(`JSON.stringify((${pageFingerprint})())`));
  };

  it('a nested section: one key per hashed element, and slides numbered by the top-level sections', async () => {
    const { keys, hashed } = await keysOf('<section><p></p><section><p></p></section></section><section><p></p></section>');
    assert.equal(keys.length, hashed);
    assert.deepEqual(keys.map((x) => x.k), ['s1/', 's1/p:1', 's1/section:1', 's1/section:1/p:1', 's2/', 's2/p:1']);
    assert.deepEqual([...new Set(keys.map((x) => x.g))], ['slide 1', 'slide 2']);
  });

  it('a Mermaid id number is not style: the same drawing under another id offset hashes the same', async () => {
    // The Playground draws a diagram once or twice depending on timing, so its ids run 1-4 on one load, 5-8 on another.
    const at = (n, fill = `url(#lattice-mmd-${n}-grad)`) => `<section><svg id="lattice-mmd-${n}"><path style="fill:${fill}"></path></svg></section>`;
    assert.deepEqual(await hashesOf(at(1)), await hashesOf(at(5)));
    assert.notDeepEqual(await hashesOf(at(1)), await hashesOf(at(1, 'red')), 'a real style change still reads');
  });

  it("a mounted Anima scene's drawing is left out of keys and hashes alike; its stage and svg box are kept", async () => {
    const scene = (d) => `<section><figure class="anima-live"><div class="scene-live"><svg><path style="fill:red" d="${d}"></path></svg></div><svg class="poster"></svg></figure></section>`;
    const { keys, hashed } = await keysOf(scene('M0 0L1 1'));
    assert.equal(keys.length, hashed);
    assert.deepEqual(keys.map((x) => x.k), ['s1/', 's1/figure:1', 's1/figure:1/div:1', 's1/figure:1/div:1/svg:1', 's1/figure:1/svg:1']);
    const other = await keysOf('<section><figure class="anima-live"><div class="scene-live"><svg><path></path><path></path></svg></div><svg class="poster"></svg></figure></section>');
    assert.deepEqual(other.keys, keys, 'a frame with more paths lists the same keys');
    // The stage itself is styled only by the live rules (scene.styles.css), which no other pass sees: it stays gated.
    const stage = (display) => `<section><figure class="anima-live"><div class="scene-live" style="display:${display}"><svg></svg></div></figure></section>`;
    assert.notDeepEqual(await hashesOf(stage('flex')), await hashesOf(stage('block')), "a change to the stage's own style still reads");
  });

  it('keys out of step with hashes are reported as a failure, never compared', async () => {
    const { compareLive } = await import('../../../tools/style-gate-lib.mjs');
    const a = session([SLIDE], () => 1, ['fade']);
    const b = { keys: a.keys, live: a.live.slice(0, -2) };
    const r = compareLive(a, a, b);
    assert.equal(r.differing, 1);
    assert.match(r.structural[0], /keys out of step with hashes \(loader\)/);
  });
});

describe('loader gate: animations settle to a state that does not depend on when they are read', () => {
  // `pageSettleAnimations` runs in the page; a stand-in document carries stub animations. A fade paused at its start read
  // `opacity: 0` in a slow session and 1 in a session where it had ended (the Add-Slide desk's 2-of-68 on an image deck).
  const stub = (endTime) => {
    const log = [];
    return {
      log,
      effect: { getComputedTiming: () => ({ endTime }) },
      pause: () => log.push('pause'),
      finish: () => log.push('finish'),
      set currentTime(t) {
        log.push(`at ${t}`);
      },
    };
  };
  const settle = async (anims) => {
    const { pageSettleAnimations } = await import('../../../tools/style-gate-lib.mjs');
    const saved = globalThis.document;
    globalThis.document = { getAnimations: () => anims };
    try {
      pageSettleAnimations();
    } finally {
      globalThis.document = saved;
    }
  };

  it('a finite animation (an entrance fade) is finished, where a later read already finds it', async () => {
    const fade = stub(400);
    await settle([fade]);
    assert.deepEqual(fade.log, ['finish']);
  });

  it('an endless animation (a spinner) is paused at its start', async () => {
    const spin = stub(Number.POSITIVE_INFINITY);
    await settle([spin]);
    assert.deepEqual(spin.log, ['pause', 'at 0']);
  });

  it('an animation at playbackRate 0, whose finish() throws, does not stop the rest', async () => {
    // Chromium: "Cannot finish Animation with a playbackRate of 0" (InvalidStateError).
    const stalled = { ...stub(400), finish: () => { throw new Error('InvalidStateError'); } };
    const fade = stub(400);
    await settle([stalled, fade]);
    assert.deepEqual(fade.log, ['finish']);
  });
});
