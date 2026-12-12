/**
 * Unit: `routeWorker` (docs/src/lib/trama/worker.ts) runs the fixed-positions router off the page's thread, built from
 * the kernel's own source as live layout's worker is. A fake window stands in for the browser: its Worker runs the
 * blob's source in a function, so the test exercises the real source string, the message shape and the deadline.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { graphLayoutKernel, routeWorker } = require('@laticent/trama');

/**
 * A window whose Worker runs the blob's script. `silent` drops every message (a worker that never answers); `drop` drops
 * the first N calls posted to this window (stuck calls). `manual` holds every call in `inbox` until the test answers it
 * (`answer()`), and holds every deadline in `armed` instead of scheduling it: the test drives the worker and the clock.
 */
function fakeWindow({ silent = false, drop = 0, manual = false } = {}) {
  const blobs = new Map();
  let n = 0;
  let posted = 0;
  const inbox = [];
  const armed = new Set();
  const timers = [];
  class FakeWorker {
    constructor(url) {
      const post = (data) => setImmediate(() => this.onmessage?.({ data: structuredClone(data) }));
      this.handle = new Function('postMessage', `var onmessage;${blobs.get(url)};return onmessage;`)(post);
    }
    postMessage(data) {
      if (silent || ++posted <= drop) return;
      const run = () => this.handle({ data: structuredClone(data) });
      if (manual) inbox.push(run);
      else setImmediate(run);
    }
    terminate() {
      this.dead = true;
    }
  }
  return {
    inbox,
    armed,
    /** Answer the oldest call the worker holds, and wait for its reply to be delivered. */
    answer: () => new Promise((r) => { inbox.shift()(); setImmediate(() => setImmediate(r)); }),
    Worker: FakeWorker,
    Blob: class {
      constructor(parts) {
        this.text = parts.join('');
      }
    },
    URL: {
      createObjectURL: (b) => {
        const u = `blob:${++n}`;
        blobs.set(u, b.text);
        return u;
      },
      revokeObjectURL: () => {},
    },
    setTimeout: (fn, ms) => {
      timers.push(fn);
      if (manual) {
        const t = { fn };
        armed.add(t);
        return t;
      }
      return setTimeout(fn, Math.min(ms, 50));
    },
    clearTimeout: (t) => (manual ? armed.delete(t) : clearTimeout(t)),
  };
}

const shapes = [{ id: 'a' }, { id: 'b' }];
const sizes = { a: { w: 100, h: 40 }, b: { w: 100, h: 40 } };
const positions = { a: { x: 100, y: 100 }, b: { x: 400, y: 200 } };
const args = [{ shapes, edges: [{ from: 'a', to: 'b' }] }, sizes, positions, {}];

test('the worker answers with the drawing the kernel draws on the page', async () => {
  const w = routeWorker(fakeWindow(), graphLayoutKernel);
  assert.ok(w);
  const geo = await w.route(args);
  assert.deepEqual(geo.routes.map((r) => r.points), graphLayoutKernel().route(...args).routes.map((r) => r.points));
  assert.equal(w.dead, false);
});

test('a worker that never answers: each call resolves null, and three in a row stop it for good', async () => {
  const w = routeWorker(fakeWindow({ silent: true }), graphLayoutKernel, { deadline: 20 });
  assert.equal(await w.route(args), null);
  assert.equal(w.dead, false, 'one miss replaces the worker, it does not stop routing');
  assert.equal(await w.route(args), null);
  assert.equal(await w.route(args), null);
  assert.equal(w.dead, true);
  assert.equal(await w.route(args), null);
});

// A deck's calls queue behind each other. Each call's clock starts when the worker starts it: the worker holds one call
// at a time and one deadline is armed, so a long queue never times out a call that has not started (#32: how many slides
// route never depends on how many came before). FALSIFIABLE: with every call posted at once, five deadlines are armed
// together and the queue's tail would expire while it waits.
test('calls run one at a time, each on its own clock: a long queue still routes every call', async () => {
  const win = fakeWindow({ manual: true });
  const w = routeWorker(win, graphLayoutKernel, { deadline: 1000 });
  const all = Promise.all(Array.from({ length: 5 }, () => w.route(args)));
  for (let k = 5; k > 0; k--) {
    assert.equal(win.inbox.length, 1, `the worker holds ${win.inbox.length} calls with ${k} left; one at a time`);
    assert.equal(win.armed.size, 1, `${win.armed.size} deadlines armed with ${k} left; only the running call's`);
    await win.answer();
  }
  const routed = (await all).filter(Boolean).length;
  assert.equal(routed, 5, `routed ${routed} of 5`);
  assert.equal(win.armed.size, 0);
  assert.equal(w.dead, false);
});

test('one stuck call resolves null alone; a fresh worker answers the next', async () => {
  const w = routeWorker(fakeWindow({ drop: 1 }), graphLayoutKernel, { deadline: 20 });
  const [stuck, next] = await Promise.all([w.route(args), w.route(args)]);
  assert.equal(stuck, null);
  assert.ok(next, 'the call after a stuck one is routed');
  assert.equal(w.dead, false);
});

test('no Worker, no worker: the host falls back', () => {
  assert.equal(routeWorker(null, graphLayoutKernel), null);
  assert.equal(routeWorker({ ...fakeWindow(), Worker: undefined }, graphLayoutKernel), null);
});
