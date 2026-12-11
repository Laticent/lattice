/**
 * Unit: `routeWorker` (docs/src/lib/trama/worker.ts) runs the fixed-positions router off the page's thread, built from
 * the kernel's own source as live layout's worker is. A fake window stands in for the browser: its Worker runs the
 * blob's source in a function, so the test exercises the real source string, the message shape and the deadline.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { graphLayoutKernel, routeWorker } = require('@laticent/trama');

/** A window whose Worker runs the blob's script; `silent` drops every message (a worker that never answers). */
function fakeWindow({ silent = false } = {}) {
  const blobs = new Map();
  let n = 0;
  const timers = [];
  class FakeWorker {
    constructor(url) {
      const post = (data) => setImmediate(() => this.onmessage?.({ data: structuredClone(data) }));
      this.handle = new Function('postMessage', `var onmessage;${blobs.get(url)};return onmessage;`)(post);
    }
    postMessage(data) {
      if (!silent) setImmediate(() => this.handle({ data: structuredClone(data) }));
    }
    terminate() {
      this.dead = true;
    }
  }
  return {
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
      return setTimeout(fn, Math.min(ms, 50));
    },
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

test('a worker that misses its deadline is stopped: that call and every later one resolve null', async () => {
  const w = routeWorker(fakeWindow({ silent: true }), graphLayoutKernel, { deadline: 20 });
  assert.equal(await w.route(args), null);
  assert.equal(w.dead, true);
  assert.equal(await w.route(args), null);
});

test('no Worker, no worker: the host falls back', () => {
  assert.equal(routeWorker(null, graphLayoutKernel), null);
  assert.equal(routeWorker({ ...fakeWindow(), Worker: undefined }, graphLayoutKernel), null);
});
