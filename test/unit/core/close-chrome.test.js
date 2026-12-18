// lib/core/close-chrome: a Chrome that stops answering is closed in a bounded time, its whole process group with it.
// A real detached child stands in for Chromium (its own process group, with a grandchild in it, as Chromium's
// renderers are); a `close()` that never settles stands in for `Browser.close` to a frozen browser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { closeChrome, CLOSE_MS } = require('../../../lib/core/close-chrome.js');

/** Whether `pid` still runs: present and not a zombie. */
function running(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0] !== 'Z';
  } catch {
    return false;
  }
}

test('the polite close is used when it answers', async () => {
  let closed = false;
  const outcome = await closeChrome({ close: async () => { closed = true; }, process: () => null });
  assert.equal(outcome, 'closed');
  assert.equal(closed, true);
});

test('a browser with no process of ours is given up on after the bound, not waited on', async () => {
  const outcome = await closeChrome({ close: () => new Promise(() => {}), process: () => null }, 50);
  assert.equal(outcome, 'abandoned');
});

// ci-skip: every CI unit job runs on ubuntu-24.04, which has /proc, so this arm always runs there; only a machine
// without /proc (macOS, Windows) skips it, where the renderer check would pass on nothing.
test('failing arm: a close that never answers kills the browser and every process in its group', { skip: !fs.existsSync('/proc/self/stat') && 'reads /proc, which only Linux has; elsewhere the renderer check would pass on nothing' }, async () => {
  // The "browser" starts a "renderer" in its own group, prints both pids once the renderer runs, then waits forever.
  const code = "const r = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e9)'], { stdio: 'ignore' }); console.log(process.pid + ' ' + r.pid); setInterval(() => {}, 1e9);";
  const browser = spawn(process.execPath, ['-e', code], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const [line] = await once(browser.stdout, 'data');
  const [main, renderer] = String(line).trim().split(' ').map(Number);
  try {
    const outcome = await closeChrome({ close: () => new Promise(() => {}), process: () => browser }, 200);
    assert.equal(outcome, 'killed');
    await once(browser, 'exit'); // the main process's own exit: a signal, not a sleep
    // The renderer is not our child; init reaps it. Read it until it is gone, with a deadline of the loop's own: a
    // node:test timeout fails a test but does not stop its body, so a kill that missed the renderer would spin here
    // forever and hold the whole run open.
    for (const end = Date.now() + 10_000; running(renderer) && Date.now() < end; ) await new Promise((r) => setImmediate(r)); // flaky-ok: a hang guard's deadline and a yield between /proc reads, not a sleep
    assert.equal(running(main), false, 'the browser process is dead');
    assert.equal(running(renderer), false, 'its renderer, in its process group, is dead');
  } finally {
    try { process.kill(-browser.pid, 'SIGKILL'); } catch { /* already gone */ }
  }
});

test('the bound is 15 s', () => {
  assert.equal(CLOSE_MS, 15000);
});
