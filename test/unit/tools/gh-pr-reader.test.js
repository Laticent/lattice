/**
 * Unit: tools/gh-pr-reader.mjs, the shared PR reader, driven with a fake `gh` (no network).
 * The 304 path is the one that matters: `gh api` exits 1 on a 304 and prints the headers, and the
 * reader must reuse its cached page rather than fail or re-download it.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let r;
before(async () => {
  r = await import(path.join(__dirname, '..', '..', '..', 'tools', 'gh-pr-reader.mjs'));
});

const row = (number, extra = {}) => ({ number, title: `t${number}`, draft: false, user: { type: 'User' }, head: { sha: `s${number}`, ref: `b${number}` }, base: { ref: 'main' }, created_at: 'c', updated_at: 'u', ...extra });
const ok = (body, etag = 'W/"e1"') => ({ stdout: `HTTP/2.0 200 OK\r\nEtag: ${etag}\r\n\r\n${JSON.stringify(body)}` });

/** A fake exec that answers from a script of responses and records each call's args. */
function fake(responses) {
  const calls = [];
  const exec = async (_cmd, args) => {
    calls.push(args);
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { exec, calls };
}

describe('openPrs', () => {
  test('a first read keeps the ETag and slims each row', async () => {
    const f = fake([ok([row(1), row(2, { user: { type: 'Bot' } })])]);
    const reader = r.createReader({ exec: f.exec });
    const got = await reader.openPrs('o/r');
    assert.deepEqual(got.prs.map((p) => [p.number, p.bot]), [[1, false], [2, true]]);
    assert.equal(got.pages[0].etag, 'W/"e1"');
    assert.equal(reader.calls, 1);
  });

  test('a 304 (gh exits 1) reuses the cached page and sends If-None-Match', async () => {
    const saved = [{ etag: 'W/"e1"', body: [r.slim(row(7))] }];
    const err = Object.assign(new Error('gh: HTTP 304'), { stdout: 'HTTP/2.0 304 Not Modified\r\nEtag: W/"e1"\r\n\r\n' });
    const f = fake([err]);
    const got = await r.createReader({ exec: f.exec }).openPrs('o/r', saved);
    assert.deepEqual(got.prs.map((p) => p.number), [7]);
    assert.ok(f.calls[0].includes('If-None-Match: W/"e1"'));
  });

  test('a 304 with nothing cached is an error, and any other failure is thrown', async () => {
    const e304 = Object.assign(new Error('x'), { stdout: 'HTTP/2.0 304 Not Modified\r\n\r\n' });
    await assert.rejects(r.createReader({ exec: fake([{ stdout: e304.stdout }]).exec }).openPrs('o/r'), /nothing cached/);
    await assert.rejects(r.createReader({ exec: fake([new Error('HTTP 403')]).exec }).openPrs('o/r', [{ etag: 'x', body: [] }]), /403/);
  });

  test('a full page fetches the next; a PR on two pages counts once', async () => {
    const page1 = Array.from({ length: r.PER_PAGE }, (_, i) => row(i + 1));
    const f = fake([ok(page1), ok([row(100), row(101)], 'W/"e2"')]);
    const got = await r.createReader({ exec: f.exec }).openPrs('o/r');
    assert.equal(got.prs.length, 101);
    assert.equal(got.pages.length, 2);
  });
});

describe('pages and pool', () => {
  test('pages walks until a short page', async () => {
    const full = Array.from({ length: r.PER_PAGE }, (_, i) => i);
    const f = fake([{ stdout: JSON.stringify(full) }, { stdout: '[]' }]);
    const reader = r.createReader({ exec: f.exec });
    assert.equal((await reader.pages('x/y')).length, r.PER_PAGE);
    assert.deepEqual(f.calls.map((a) => a[1]), [`x/y?per_page=${r.PER_PAGE}&page=1`, `x/y?per_page=${r.PER_PAGE}&page=2`]);
  });

  test('pool keeps input order and never runs more than the limit at once', async () => {
    let live = 0;
    let peak = 0;
    const out = await r.pool([5, 1, 3, 2, 4, 6, 7], 3, async (x) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((done) => setImmediate(done));
      live--;
      return x * 10;
    });
    assert.deepEqual(out, [50, 10, 30, 20, 40, 60, 70]);
    assert.ok(peak <= 3, `peak ${peak}`);
  });
});
