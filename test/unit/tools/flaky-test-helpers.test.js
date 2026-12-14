/**
 * The helpers that replace sleeps and stopwatches (HARD RULE #32) see what they claim to see, and are blind where
 * they say they are. A counter that reads zero on everything would turn every test built on it into a pass.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { scanWork, charReads } = require('../../helpers/work-count');
const { virtualClock } = require('../../helpers/runtime-boot');
const { trackConnections } = require('../../helpers/request-log');
const { runNode, runNodeSync, cpuMs, treeCpu } = require('../../helpers/spawn-progress');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { EventEmitter, once } = require('node:events');

describe('scanWork', () => {
  const text = 'ab'.repeat(5000);

  test('a single pass covers the text once; a search restarted from every position covers it n / 2 times', () => {
    const once = scanWork(() => text.indexOf('zz')).scanned;
    assert.equal(once, text.length);
    const rescan = scanWork(() => { for (let i = 0; i < text.length; i += 100) text.indexOf('zz', i); }).scanned;
    assert.ok(rescan > 40 * text.length, `restarting every 100 characters covered ${rescan}`);
  });

  test('a regex reached through replace, match, test and split is counted, from lastIndex on a global one', () => {
    for (const fn of [() => text.replace(/z/g, ''), () => text.match(/z/), () => /z/.test(text), () => text.split(/z/)]) {
      assert.ok(scanWork(fn).scanned >= text.length, String(fn));
    }
    const re = /b/g;
    re.lastIndex = text.length - 2;
    assert.equal(scanWork(() => re.exec(text)).scanned, 2);
  });

  test('a wrapped search behaves as the native one: includes still refuses a regex', () => {
    assert.throws(() => scanWork(() => 'a/a/'.includes(/a/)), TypeError);
    assert.equal(scanWork(() => 'abcabc'.lastIndexOf('c', Number.NaN)).scanned, 1, 'a NaN start searches from the end');
  });

  test('the prototypes are restored, even when the work throws', () => {
    const { indexOf } = String.prototype;
    const { exec } = RegExp.prototype;
    assert.throws(() => scanWork(() => { throw new Error('x'); }));
    assert.equal(String.prototype.indexOf, indexOf);
    assert.equal(RegExp.prototype.exec, exec);
  });
});

describe('charReads', () => {
  test('a charCodeAt walk reads each character once; restarting it from every position reads n / 2 each', () => {
    const text = 'ab'.repeat(500);
    const walk = (from) => { let n = 0; for (let k = from; k < text.length; k++) n += text.charCodeAt(k); return n; };
    assert.equal(charReads(() => walk(0)).reads, text.length);
    const { reads } = charReads(() => { for (let i = 0; i < text.length; i++) walk(i); });
    assert.equal(reads, (text.length * (text.length + 1)) / 2);
  });

  test('a scan that slices off the rest at every step is charged for the copies, with no character read', () => {
    const text = 'x'.repeat(1000);
    const { reads } = charReads(() => { let rest = text; while (rest.length) rest = rest.slice(1); });
    assert.equal(reads, (text.length * (text.length - 1)) / 2);
  });

  test('an array search charges the array it walks, and the prototypes come back', () => {
    const { charCodeAt } = String.prototype;
    const { some } = Array.prototype;
    assert.equal(charReads(() => [1, 2, 3, 4].some((x) => x > 9)).reads, 4);
    assert.equal(String.prototype.charCodeAt, charCodeAt);
    assert.equal(Array.prototype.some, some);
  });
});

describe('virtualClock', () => {
  test('settle fires timers in time order, frames included, and resolves once none are queued', async () => {
    const win = new JSDOM('').window;
    const { settle, now } = virtualClock(win);
    const seen = [];
    win.setTimeout(() => seen.push('b'), 50);
    win.setTimeout(() => { seen.push('a'); win.setTimeout(() => seen.push('c'), 100); }, 10);
    win.requestAnimationFrame(() => seen.push('frame'));
    const cleared = win.setTimeout(() => seen.push('never'), 5);
    win.clearTimeout(cleared);
    assert.equal(await settle(), 4);
    assert.deepEqual(seen, ['a', 'frame', 'b', 'c']);
    assert.equal(now(), 110);
  });

  test('a window that runs scripts reads the virtual time; a plain one leaves Node\'s clock alone', async () => {
    const scripted = new JSDOM('', { runScripts: 'dangerously' }).window;
    const { settle } = virtualClock(scripted);
    scripted.setTimeout(() => {}, 110);
    await settle();
    assert.equal(scripted.performance.now(), 110, 'the window reads the virtual time');
    assert.equal(scripted.eval('Date.now()'), Date.UTC(2026, 0, 1) + 110, 'and so does its Date, from a fixed epoch');
    // A plain jsdom window shares Node's Date: pinning it would freeze Date.now() for the rest of the file.
    const plain = new JSDOM('').window;
    assert.equal(plain.Date, Date, 'precondition: this window shares Node\'s Date');
    const nodeNow = Date.now;
    virtualClock(plain);
    assert.equal(Date.now, nodeNow, 'Node\'s Date.now is untouched');
  });

  test('work that never stops is an error, not a hang', async () => {
    const win = new JSDOM('').window;
    const { settle } = virtualClock(win);
    win.setInterval(() => {}, 16);
    await assert.rejects(settle({ maxSteps: 20 }), /never settles/);
  });
});

describe('trackConnections', () => {
  // The listener is a stand-in that is told of a connection only when the test says so, so the order of events is the
  // test's, not the kernel's. Its address is a real listener's, so the probe's own connection still opens.
  test('a closed socket from an earlier client that carries our port does not end the wait; only ours does', async (t) => {
    const real = net.createServer((s) => s.on('error', () => {}));
    await new Promise((resolve) => real.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => real.close(resolve)));
    const server = Object.assign(new EventEmitter(), { address: () => real.address() });
    const { drained } = trackConnections(server);
    let mine;
    const connect = net.connect;
    t.mock.method(net, 'connect', (...args) => (mine = connect.apply(net, args)));
    const fakeSocket = (port) => Object.defineProperties(new EventEmitter(), { remotePort: { get: port }, remoteAddress: { get: () => mine?.localAddress } });
    // An earlier client, long closed, whose ephemeral port the OS hands to the probe.
    const stale = fakeSocket(() => mine?.localPort);
    server.emit('connection', stale);
    stale.emit('close');
    let done = false;
    const waiting = drained().then(() => {
      done = true;
    });
    await once(mine, 'connect');
    await new Promise((resolve) => setImmediate(resolve)); // every promise job queued so far has run
    assert.equal(done, false, 'the wait ended on a stale socket that only shares our port');
    const port = mine.localPort;
    server.emit('connection', fakeSocket(() => port));
    await waiting;
    assert.equal(done, true);
  });
});

// The deadline that replaced cli.test.js's fixed 10 s total (F4): a child fails for a hang, never for a slow machine.
// Without /proc (macOS, Windows, or `watchProc: false`) the wall-clock ceiling is the only check; this arm runs on every
// platform, so it proves a hang is still caught there.
test('failing arm: with no /proc to watch by, the ceiling alone still kills a spinning child', async () => {
  await assert.rejects(runNode('-e', ['for (;;) {}'], { watchProc: false, cpuBudgetMs: 100, stallMs: 100, ceilingMs: 1000 }), /still running after 1 s/);
});

// ci-skip: every CI unit job runs on ubuntu-24.04, where this block runs; only a macOS or Windows box (no /proc) skips it.
describe('runNode', { skip: process.platform !== 'linux' && 'watches /proc, which only Linux has; elsewhere it is a wall-clock total' }, () => {
  test('reads a process\'s own CPU time from /proc', () => {
    const t = cpuMs(process.pid);
    assert.ok(Number.isFinite(t) && t > 0, `cpu ${t}`);
    assert.equal(cpuMs(2 ** 22 + 7), null, 'a pid that does not exist reads as null');
  });

  test('a child that exits is resolved with its status and output', async () => {
    const r = await runNode('-e', ['console.log("out"); console.error("err"); process.exit(3)']);
    assert.deepEqual(r, { status: 3, stdout: 'out\n', stderr: 'err\n' });
  });

  test('failing arm: a child that spins is killed once it has used its CPU budget', async () => {
    await assert.rejects(runNode('-e', ['for (;;) {}'], { cpuBudgetMs: 500, stallMs: 60_000 }), /spun \d+ s of CPU without exiting/);
  });

  test('failing arm: a child that waits forever and uses no CPU is killed after the stall limit', async () => {
    await assert.rejects(runNode('-e', ['setInterval(() => {}, 1e9)'], { cpuBudgetMs: 60_000, stallMs: 1000 }), /used no CPU for \d+ s/);
  });

  test('failing arm: a child that polls forever, its CPU never stalling, is killed at the ceiling', async () => {
    const poller = 'setInterval(() => { const end = Date.now() + 5; while (Date.now() < end); }, 100);';
    await assert.rejects(runNode('-e', [poller], { cpuBudgetMs: 60_000, stallMs: 60_000, ceilingMs: 1500 }), /still running after 1.5 s/);
  });

  test('failing arm: a child that exits while a process it started holds its output is reported, not waited on', async () => {
    const orphan = "require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: 'inherit', detached: true }).unref();";
    await assert.rejects(runNode('-e', [orphan], { stallMs: 1000 }), /exited, but its output was still open/);
  });

  test('a slow child that keeps working is never killed, though it runs longer than the stall limit', async () => {
    // Runs about 2.3 s and never sits idle for more than 0.2 s: a starved process looks like this, a hung one does not.
    const slow = 'let n = 0; const step = () => { const end = Date.now() + 30; while (Date.now() < end); if (++n < 10) setTimeout(step, 200); else console.log("done"); }; step();';
    const r = await runNode('-e', [slow], { cpuBudgetMs: 60_000, stallMs: 1500 });
    assert.deepEqual(r, { status: 0, stdout: 'done\n', stderr: '' });
  });
  // A child waiting on a slow disk uses no CPU, yet it is working: #4162's cold export used 180 ms of CPU in 10 s while it
  // read its modules and Chromium from a CI runner's disk, and was killed as hung. Disk reads count as progress. The
  // child reads with `dd iflag=direct`, which bypasses the page cache, so every block is a real disk read (`read_bytes`),
  // and its CPU floor is set past anything it uses, so only the disk reads can keep it alive. Each `dd` it reaps folds
  // its reads into the child's own count, so no poll has to catch `dd` running. The blob sits in the repository's
  // `.scratch/`, which is on a disk: `os.tmpdir()` is tmpfs on some Linux systems, where a read never touches storage.
  // The stall window is 3 s, 15 times the 200 ms between reads, so a starved Node boot cannot outlast it.
  const DISK_READER = "const { spawnSync } = require('node:child_process'); let n = 0; const step = () => { const r = spawnSync('dd', ['if=' + process.argv[1], 'of=/dev/null', 'bs=4096', 'count=64', 'skip=' + (n % 32) * 64, 'iflag=direct']); if (r.status !== 0) { console.error(String(r.stderr)); process.exit(2); } if (++n < 25) setTimeout(step, 200); else console.log('done'); }; step();";
  function diskBlob() {
    const scratch = path.join(__dirname, '../../../.scratch');
    fs.mkdirSync(scratch, { recursive: true });
    const dir = fs.mkdtempSync(path.join(scratch, 'spawn-disk-'));
    const file = path.join(dir, 'blob');
    fs.writeFileSync(file, Buffer.alloc(8 * 1024 * 1024, 7));
    return { file, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  test('a child that only waits on disk reads is never killed, though its CPU stays under the floor', async () => {
    const blob = diskBlob();
    try {
      const r = await runNode('-e', [DISK_READER, blob.file], { cpuBudgetMs: 60_000, stallMs: 3000, stallCpuMs: 60_000, ceilingMs: 30_000 });
      assert.deepEqual(r, { status: 0, stdout: 'done\n', stderr: '' });
    } finally {
      blob.done();
    }
  });

  test('failing arm: the same disk reader is called hung when disk reads do not count', async () => {
    const blob = diskBlob();
    try {
      await assert.rejects(runNode('-e', [DISK_READER, blob.file], { cpuBudgetMs: 60_000, stallMs: 3000, stallCpuMs: 60_000, stallReadBytes: Number.POSITIVE_INFINITY, ceilingMs: 30_000 }), /no more than an idle process, and read \d+ KB from disk/);
    } finally {
      blob.done();
    }
  });

  // A child that starts processes (lattice.js starts Chromium) is judged by its whole tree, not by its own CPU alone.
  // Each grandchild below is a plain Node process, so the arms run in a unit job; the real-Chromium arms live in
  // test/integration/export/spawn-progress-chromium.test.js. Every child below is fixed source; what varies (the
  // grandchild's code, a file path) reaches it in argv, never spliced into the source text.
  const SPAWN_GRANDCHILD = "require('node:child_process').spawn(process.execPath, ['-e', process.argv[1]], { stdio: 'ignore' }); setInterval(() => {}, 1e9);";
  const grandchild = (code) => [SPAWN_GRANDCHILD, code];

  test('failing arm: a grandchild that spins while the child waits on it counts as the child spinning', async () => {
    await assert.rejects(runNode('-e', grandchild('for (;;) {}'), { cpuBudgetMs: 500, stallMs: 60_000, ceilingMs: 20_000 }), /spun \d+ s of CPU without exiting/);
  });

  test('failing arm: a tree that only ticks, under the stall floor, is stuck though its CPU never stands still', async () => {
    // 5 ms of work every 200 ms: about 25 ms per second, the shape of an idle Chromium waiting on a page that never loads.
    const ticker = 'setInterval(() => { const end = Date.now() + 5; while (Date.now() < end); }, 200);';
    await assert.rejects(runNode('-e', grandchild(ticker), { cpuBudgetMs: 60_000, stallMs: 2000, stallCpuMs: 200, ceilingMs: 20_000 }), /used \d+ ms of CPU in 2 s, no more than an idle process/);
  });

  test('a hung tree is killed whole: no grandchild outlives the test', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spawn-progress-'));
    const pidFile = path.join(dir, 'grandchild.pid');
    const code = "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e9)'], { stdio: 'ignore' }); require('node:fs').writeFileSync(process.argv[1], String(c.pid)); setInterval(() => {}, 1e9);";
    // A 2 s window: the child's own start-up, which writes the pid file, always uses CPU inside it.
    await assert.rejects(runNode('-e', [code, pidFile], { stallMs: 2000 }), /used no CPU for \d+ s/);
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    // runNode rejects only once the tree is dead, so this reads the state right after the hang, with no wait.
    let state = 'gone';
    try { state = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0]; } catch { /* reaped */ }
    assert.ok(state === 'gone' || state === 'Z', `grandchild ${pid} survived its tree's hang (state ${state})`);
  });

  test('failing arm: a process the watch saw, which left the tree before the hang, is killed too', async () => {
    // #4147: a Chromium the watch had counted outlived its tree's hang. Here the child starts A in a process group of
    // its own (as puppeteer starts Chromium); A starts B, which writes its pid, then A waits 2 s (about 100 polls at
    // 20 ms, so a walk sees B under A) and exits. Init adopts B, so the last walk before the kill no longer finds it.
    // The stall window is 4 s, so the hang comes after A has gone. Only a kill that remembers every process it saw takes
    // B down. The pid file is read in `finally`, so B is killed even when the assertion fails another way.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spawn-progress-'));
    const pidFile = path.join(dir, 'escaped.pid');
    const b = "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1e9);";
    const a = "const cp = require('node:child_process'); const fs = require('node:fs'); cp.spawn(process.execPath, ['-e', process.argv[1], process.argv[2]], { stdio: 'ignore' }); const ready = setInterval(() => { if (fs.existsSync(process.argv[2])) { clearInterval(ready); setTimeout(() => process.exit(0), 2000); } }, 20);";
    const child = "require('node:child_process').spawn(process.execPath, ['-e', process.argv[1], process.argv[2], process.argv[3]], { stdio: 'ignore', detached: true }); setInterval(() => {}, 1e9);";
    const escapedPid = () => { try { return Number(fs.readFileSync(pidFile, 'utf8')); } catch { return 0; } };
    try {
      await assert.rejects(runNode('-e', [child, a, b, pidFile], { stallMs: 4000, pollMs: 20, ceilingMs: 30_000 }), /used no CPU for \d+ s/);
      const pid = escapedPid();
      let state = 'gone';
      try { state = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0]; } catch { /* reaped */ }
      assert.ok(state === 'gone' || state === 'Z', `process ${pid}, seen in the tree and then adopted by init, survived the hang (state ${state})`);
    } finally {
      const pid = escapedPid();
      if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the tree count keeps a grandchild\'s work after it exits', async () => {
    // The grandchild works until it has used 400 ms of CPU (CPU, not wall time, so a starved box still gives it the
    // full 400) and exits; the child says "gone" once it has, then waits. The count is read every 20 ms until then,
    // and once after: it must never fall, and must still hold the grandchild's work at the end.
    const work = 'while (process.cpuUsage().user + process.cpuUsage().system < 400_000);';
    const code = "require('node:child_process').spawn(process.execPath, ['-e', process.argv[1]], { stdio: 'ignore' }).on('exit', () => console.log('gone')); setInterval(() => {}, 1e9);";
    const child = require('node:child_process').spawn(process.execPath, ['-e', code, work]);
    const reads = [];
    let sample;
    try {
      const tree = treeCpu(child.pid); // inside the try, so a helper that throws still kills the child below
      sample = setInterval(() => reads.push(tree.read()), 20);
      await once(child.stdout, 'data'); // "gone": the grandchild has exited
      clearInterval(sample);
      reads.push(tree.read());
      for (let i = 1; i < reads.length; i++) assert.ok(reads[i] >= reads[i - 1], `the count went down: ${reads[i - 1]} → ${reads[i]}`);
      assert.ok(reads.at(-1) >= 300, `the grandchild's 400 ms of work reads as ${reads.at(-1)} ms once it has exited`);
    } finally {
      clearInterval(sample);
      child.kill('SIGKILL');
    }
  });

  test('runNodeSync relays status and output, and throws, with the reason, when the child hangs', () => {
    const r = runNodeSync('-e', ['console.log("out"); console.error("err"); process.exit(3)']);
    assert.deepEqual(r, { status: 3, stdout: 'out\n', stderr: 'err\n' });
    assert.throws(() => runNodeSync('-e', ['console.error("before"); for (;;) {}'], { cpuBudgetMs: 500, stallMs: 60_000 }), /spun \d+ s of CPU without exiting[\s\S]*--- its stderr ---\nbefore/);
  });

  test('runNodeSync refuses a wall-clock timeout, the F4 shape it replaces, any option it would drop, and one JSON would flip', () => {
    assert.throws(() => runNodeSync('-e', ['0'], { timeout: 60_000 }), /takes no `timeout`/);
    assert.throws(() => runNodeSync('-e', ['0'], { input: 'x' }), /does not take `input`/);
    // JSON would carry Infinity to the watcher as null, which reads as 0: the opposite floor.
    assert.throws(() => runNodeSync('-e', ['0'], { stallReadBytes: Number.POSITIVE_INFINITY }), /finite numbers only .*`stallReadBytes`/);
  });

  test('failing arm: a grandchild that holds the pipe after the child exits is killed, and does not hold the test', () => {
    // The child starts a grandchild that inherits its output, then exits at once: before any poll can see the
    // grandchild. The grandchild writes its pid, and if it lives out 30 s it writes `finished`. runNodeSync must report
    // the orphaned pipe and leave the grandchild dead, killed rather than finished. No clock: a helper that waits on
    // the pipe sees `finished` appear; one that returns without killing finds the pid still running.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spawn-progress-'));
    const pidFile = path.join(dir, 'holder.pid');
    const finished = path.join(dir, 'finished');
    const holder = "const fs = require('node:fs'); fs.writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => fs.writeFileSync(process.argv[2], 'yes'), 30_000);";
    const code = "require('node:child_process').spawn(process.execPath, ['-e', process.argv[1], process.argv[2], process.argv[3]], { stdio: 'inherit' }).unref();";
    let pid = null;
    try {
      assert.throws(() => runNodeSync('-e', [code, holder, pidFile, finished], { stallMs: 1000 }), /exited, but its output was still open/);
      assert.equal(fs.existsSync(finished), false, 'the grandchild lived out its 30 s: runNodeSync waited on it');
      pid = Number(fs.readFileSync(pidFile, 'utf8'));
      let state = 'gone';
      try { state = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0]; } catch { /* reaped */ }
      assert.ok(state === 'gone' || state === 'Z', `the grandchild ${pid} holding the pipe survived (state ${state})`);
    } finally {
      if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } // never leak it, pass or fail
    }
  });

  test('runNodeSync says so when its watcher dies, instead of passing that off as the child\'s result', () => {
    // A watcher whose Node refuses to start (a bad NODE_OPTIONS) writes no verdict: that is the watcher dying, and it
    // must not come back as the child's own exit status and stderr.
    assert.throws(() => runNodeSync('-e', ['0'], { env: { ...process.env, NODE_OPTIONS: '--no-such-node-flag' } }), /watcher died/);
  });

  test('a test process blocked in runNodeSync still dies at once on SIGTERM, even after runNode ran in it', async () => {
    // runNode used to arm SIGTERM handlers in the test process. While runNodeSync then blocked the event loop, a
    // JavaScript handler could not run, so the signal waited for the child: up to the ceiling, then exit 1. With no
    // handler there the default action ends it, so it dies BY the signal. The signal it ends by is the assertion.
    const helper = path.join(__dirname, '..', '..', 'helpers', 'spawn-progress.js');
    const parent = "const { runNode, runNodeSync } = require(process.argv[1]); runNode('-e', ['0']).then(() => { console.log('blocking'); runNodeSync('-e', ['setInterval(() => {}, 1e9)'], { stallMs: 20_000, ceilingMs: 20_000 }); });";
    const p = require('node:child_process').spawn(process.execPath, ['-e', parent, helper]);
    try {
      await once(p.stdout, 'data'); // "blocking": runNodeSync is about to block
      p.kill('SIGTERM');
      const [code, signal] = await once(p, 'exit');
      assert.deepEqual({ code, signal }, { code: null, signal: 'SIGTERM' });
    } finally {
      p.kill('SIGKILL');
    }
  });

  test('a test\'s own runNode child stays in its process group, so Ctrl-C reaches it; a runNodeSync child gets its own', async () => {
    // The terminal's Ctrl-C goes to its foreground group. A child moved to a group of its own would miss it, and a test
    // process cannot pass it on without holding back SIGTERM during runNodeSync. So: same group under runNode, its own
    // group only under runNodeSync, whose watcher passes the signal on.
    const pgidOf = "const s = require('node:fs').readFileSync('/proc/self/stat', 'utf8'); console.log(s.slice(s.lastIndexOf(')') + 2).split(' ')[2], process.pid);";
    const ownPgid = fs.readFileSync('/proc/self/stat', 'utf8').split(') ')[1].split(' ')[2];
    const direct = (await runNode('-e', [pgidOf])).stdout.trim().split(' ');
    assert.equal(direct[0], ownPgid, 'a runNode child left the test\'s process group');
    const [pgid, pid] = runNodeSync('-e', [pgidOf]).stdout.trim().split(' ');
    assert.equal(pgid, pid, 'a runNodeSync child is not the leader of a group of its own');
  });

  test('a child cannot fake a hang by what it prints', () => {
    // The verdict travels on fd 3, which the child never has: whatever it writes is only output.
    const r = runNodeSync('-e', ['console.error("\\n[spawn-progress] boom"); console.error(JSON.stringify({ hung: "boom" })); process.exit(2)']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /boom/);
  });

  test('runNodeSync reports the signal that ended a child, as spawnSync does', () => {
    const r = runNodeSync('-e', ['process.kill(process.pid, "SIGTERM")']);
    assert.deepEqual({ status: r.status, signal: r.signal }, { status: null, signal: 'SIGTERM' });
  });

  test('output decodes whole across chunk boundaries', () => {
    // 600 KB of a three-byte character arrives in many chunks; a per-chunk decode splits some and prints U+FFFD.
    const r = runNodeSync('-e', ['process.stdout.write("\u2014".repeat(200000))']);
    assert.equal(r.stdout.length, 200000);
    assert.ok(!r.stdout.includes('\ufffd'), 'a character split across chunks decoded as U+FFFD');
  });
});
