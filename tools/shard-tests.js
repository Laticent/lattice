#!/usr/bin/env node
/**
 * Run one time-balanced shard of a test glob set with `node --test`.
 *
 * Why this exists: `node --test --test-shard=K/N` deals files out by COUNT, so a leg that
 * draws three of the slowest files finishes minutes after one that draws none. On the first
 * real runs of the four-way integration matrix the test steps took 9:43 / 5:42 / 7:05 / 3:51,
 * so the slowest leg was 1.49x the mean and set the whole run's length. This script deals the
 * files out by recorded duration instead (longest-processing-time-first: each file, slowest
 * first, goes to the currently lightest shard), so the legs finish together.
 *
 * Weights are seconds per file in a committed JSON map (`--weights`). A file with no weight
 * gets the median weight, so a new test is never dropped or double-counted, just roughly
 * placed until the next `--bless`. The split is a pure function of (file list, weights, N),
 * so every leg computes the same plan and no file lands in two shards or none.
 *
 * Usage:
 *   node tools/shard-tests.js --weights W.json [--shard K/N] <glob>...   run shard K of N (all if omitted)
 *   node tools/shard-tests.js --weights W.json --shard K/N --list <glob>... print the plan, run nothing
 *   node tools/shard-tests.js --weights W.json --bless TIMES.tsv       rewrite W.json from "file<TAB>seconds" lines
 *                     (time each file alone with the render cache off, as CI runs: CI=true FEYBON_TEST_NO_CACHE=1)
 *   --reporter NAME   pass `--test-reporter=NAME` to node (the unit suite runs `dot`, as `npm test` does). With none,
 *                     node picks its own default, and that changed: TAP to a pipe on node 22, spec everywhere from
 *                     node 23. Nothing parses this output but people, so the tool passes the default through rather
 *                     than overriding a local terminal's spec; a caller that reads the summary passes `--reporter tap`.
 *   --idle-timeout S  fail when node prints nothing for S seconds, naming the test files still running (below)
 *   --file-timeout F,FLOOR,UNWEIGHTED   with --idle-timeout, also fail when one test file has run longer than
 *                     max(FLOOR, F x its weight) seconds, or UNWEIGHTED seconds when it has no weight (below)
 *
 * `--shard` can also come from the SHARD env var, so a CI matrix sets one variable.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

/**
 * Longest-processing-time-first. Returns N arrays of file paths. Pure and deterministic.
 * `seed` (optional) is each bin's starting load, for a caller that deals several groups into the same bins
 * one after another (docs/e2e/shard-plan.mjs deals each Playwright project into the legs' running totals).
 */
function plan(files, weights, n, seed = []) {
  const known = Object.values(weights).filter((w) => Number.isFinite(w)).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1;
  const w = (f) => (Number.isFinite(weights[f]) ? weights[f] : median);
  const bins = Array.from({ length: n }, (_, i) => ({ load: Number(seed[i]) || 0, files: [] }));
  const order = [...files].sort((a, b) => w(b) - w(a) || a.localeCompare(b));
  for (const f of order) {
    let best = bins[0];
    for (const b of bins) if (b.load < best.load) best = b;
    best.files.push(f);
    best.load += w(f);
  }
  return bins.map((b) => ({ load: b.load, files: b.files.sort() }));
}

function parseShard(spec) {
  const m = /^(\d+)\/(\d+)$/.exec(spec || '');
  if (!m) return null;
  const k = Number(m[1]);
  const n = Number(m[2]);
  if (k < 1 || k > n) throw new Error(`--shard ${spec}: K must be 1..N`);
  return { k, n };
}

/**
 * Expand globs without a dependency: `*` matches within one path segment, in any segment
 * (`test/unit/*\/*.test.js` lists every area's tests). Matches come back sorted, so the plan is
 * the same on every machine. No `**`: a deeper tree is spelled out one level per segment.
 */
function expand(patterns) {
  const segRe = (seg) => new RegExp(`^${seg.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  const out = [];
  for (const p of patterns) {
    if (!p.includes('*')) { out.push(p); continue; }
    // An absolute pattern keeps its root; `join` never doubles the slash after it. Each path
    // carries whether a wildcard picked any part of it (`wild`). Under a wildcard, a path that is
    // missing or a plain file is simply no match: `test/unit/*` also matches shard-weights.json,
    // which has no children. On a fully literal path the folder was named by the author.
    let paths = [{ p: p.startsWith('/') ? '/' : '', wild: false }];
    const join = (base, name) => (!base ? name : base.endsWith('/') ? `${base}${name}` : `${base}/${name}`);
    for (const seg of p.split('/').filter(Boolean)) {
      const next = [];
      for (const base of paths) {
        if (!seg.includes('*')) { next.push({ p: join(base.p, seg), wild: base.wild }); continue; }
        let names;
        try {
          names = fs.readdirSync(base.p || '.').sort();
        } catch (err) {
          // A literal folder that is missing, or now a file, is a renamed or mistyped glob: it
          // stops the run rather than silently skipping its tests.
          if (base.wild && (err.code === 'ENOTDIR' || err.code === 'ENOENT')) continue;
          throw err;
        }
        const re = segRe(seg);
        for (const n of names) if (re.test(n)) next.push({ p: join(base.p, n), wild: true });
      }
      paths = next;
    }
    for (const { p: f } of paths) if (fs.existsSync(f) && fs.statSync(f).isFile()) out.push(f);
  }
  return [...new Set(out)];
}

function main(argv) {
  const opt = { weights: null, shard: process.env.SHARD || null, list: false, bless: null, reporter: null, idle: 0, fileLimit: null, globs: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--weights') opt.weights = argv[++i];
    else if (a === '--shard') opt.shard = argv[++i];
    else if (a === '--list') opt.list = true;
    else if (a === '--bless') opt.bless = argv[++i];
    else if (a === '--reporter') opt.reporter = argv[++i];
    else if (a === '--idle-timeout') opt.idle = /^\d+(\.\d+)?$/.test(argv[i + 1] || '') ? Number(argv[++i]) : Number.NaN;
    else if (a === '--file-timeout') opt.fileLimit = parseFileLimit(argv[++i]);
    else opt.globs.push(a);
  }
  if (!opt.weights) throw new Error('--weights <file.json> is required');
  if (!(Number.isFinite(opt.idle) && opt.idle >= 0)) throw new Error('--idle-timeout takes a number of seconds');
  if (opt.fileLimit && !opt.idle) throw new Error('--file-timeout needs --idle-timeout: the silence check is its backstop');

  if (opt.bless) {
    const next = {};
    for (const line of fs.readFileSync(opt.bless, 'utf8').split('\n')) {
      const [file, secs] = line.split('\t');
      if (file && Number.isFinite(Number(secs))) next[file] = Math.round(Number(secs) * 10) / 10;
    }
    const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(opt.weights, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`[shard-tests] wrote ${Object.keys(sorted).length} weights to ${opt.weights}`);
    return 0;
  }

  const files = expand(opt.globs);
  if (!files.length) throw new Error('no test files matched');
  const weights = fs.existsSync(opt.weights) ? JSON.parse(fs.readFileSync(opt.weights, 'utf8')) : {};
  const shard = parseShard(opt.shard);
  if (opt.shard && !shard) throw new Error(`SHARD/--shard "${opt.shard}" is not K/N (for example 2/4)`);
  const mine = shard ? plan(files, weights, shard.n)[shard.k - 1] : { load: 0, files: files.sort() };
  const tag = shard ? `shard ${shard.k}/${shard.n}` : 'all files';
  console.log(`[shard-tests] ${tag}: ${mine.files.length} of ${files.length} files, planned ${mine.load.toFixed(0)}s`);
  // `node --test` with no file arguments discovers every test under the cwd, so an empty
  // leg (more shards than files) must return here and never reach the spawn below.
  if (!mine.files.length) { console.log('[shard-tests] nothing to run in this shard'); return 0; }
  if (opt.list) { for (const f of mine.files) console.log(f); return 0; }
  const args = ['--test', ...(opt.reporter ? [`--test-reporter=${opt.reporter}`] : []), ...mine.files];
  if (opt.idle > 0) return runWatched(args, opt.idle, opt.fileLimit && fileLimitFor(opt.fileLimit, weights), mine.files);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  return r.status ?? 1;
}

/**
 * `ps`'s elapsed time, `[[dd-]hh:]mm:ss` (the `etime` keyword, which Linux and macOS both have), as seconds, or NaN for
 * anything else: an age it cannot read is never a reason to kill.
 */
function etimeSeconds(t) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(t).trim());
  if (!m) return Number.NaN;
  const [, dd = 0, hh = 0, mm, ss] = m;
  return Number(dd) * 86400 + Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
}

/**
 * Every live process under `root`, with seconds alive and command line, read from `ps`. `node --test` runs each file
 * in a child whose command line names the file, so this names the test file that is still running.
 *
 * `maxSecs` is how long `root` has been alive. No process under it can be older, so a larger age is a `ps` misreading
 * and comes back as NaN. procps-ng 4.0.4 (Ubuntu 24.04) reads the clock once, then computes each process's age as
 * `boot_tics - start_time` in unsigned 64-bit (`library/pids.c`): a process born during the scan wraps to ~2^64 ticks,
 * 2^64 / 100 Hz = 184467440737095520 s, which `pr_etime` prints with its days truncated to 32 bits as
 * `441077234-00:18:40` (38109073018720 s, run 48079610029), a well-formed etime that no parser can refuse.
 */
function descendants(root, maxSecs = Number.POSITIVE_INFINITY) {
  return processTree(spawnSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,args='], { encoding: 'utf8' }).stdout, root, maxSecs);
}

/** `descendants`, pure: the rows of `ps -o pid=,ppid=,etime=,args=` output `text` under `root`. */
function processTree(text, root, maxSecs = Number.POSITIVE_INFINITY) {
  const rows = (text || '').split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .map(([, pid, ppid, etime, args]) => {
      const secs = etimeSeconds(etime);
      return { pid: Number(pid), ppid: Number(ppid), secs: secs <= maxSecs ? secs : Number.NaN, args };
    });
  const out = [];
  const walk = (pid) => { for (const row of rows.filter((x) => x.ppid === pid)) { out.push(row); walk(row.pid); } };
  walk(root);
  return out;
}

/** A process's last argument: `node --test` starts each file as `node … <file>`, the file last, as it was given. */
const lastArg = (p) => p.args.split(/\s+/).pop();

/**
 * The test files `node --test` (pid `root`) is running, from `rows` (`descendants(root)`): its DIRECT children whose
 * last argument is a file of this shard's plan. A process a test spawns is a grandchild, so a fixture that runs
 * `node tool.js x.test.js` is never judged as a test file (run 48079610029 killed a leg for exactly that).
 */
function testFilesOf(rows, root, files) {
  const planned = new Set(files.map((f) => path.resolve(f)));
  return rows.filter((p) => p.ppid === root && planned.has(path.resolve(lastArg(p))));
}

/** The test files in `rows` past their own limit. An unknown age (NaN) is never past it. */
function overLimit(rows, root, files, limitOf) {
  return testFilesOf(rows, root, files).filter((p) => p.secs > limitOf(lastArg(p)));
}

/** `F,FLOOR,UNWEIGHTED`, three positive numbers, as `{ factor, floor, unweighted }`. */
function parseFileLimit(text) {
  const n = String(text || '').split(',').map(Number);
  if (n.length !== 3 || !n.every((x) => Number.isFinite(x) && x > 0)) throw new Error('--file-timeout takes F,FLOOR,UNWEIGHTED (three positive numbers, e.g. 6,120,600)');
  return { factor: n[0], floor: n[1], unweighted: n[2] };
}

/**
 * Seconds one test file may run: max(floor, factor x its recorded weight), or `unweighted` when it has none. Weights
 * are each file timed alone; measured against them, the files' real lives in a full local shard run (2026-12-06, both
 * unit shards) were at most 2.8x the weight above 30 s, 8.4x a 1.9 s weight, and 19 s for an unweighted file.
 */
function fileLimitFor({ factor, floor, unweighted }, weights) {
  const limitOf = (file) => (Number.isFinite(weights[file]) ? Math.max(floor, factor * weights[file]) : unweighted);
  limitOf.floor = floor; // the shortest limit any file gets, which sets how often the watchdog looks
  return limitOf;
}

/**
 * Run `node --test` with a watchdog. A hung test file used to hold the unit leg silent until the job's 20-minute cap
 * cancelled it, naming nothing (run 47700526578: the dots stopped 47 s in, the cap fired 16 min later). `node --test`
 * reports files in order, so one hung file holds back every result after it; its own `--test-timeout` runs inside the
 * hung file's process, where a synchronous freeze stops it too.
 *
 * This parent fails the leg when, for `idleS` seconds, EITHER the test runner sends no output OR the output cannot be
 * delivered (a write is still waiting on `'drain'`: whoever reads this process stopped reading); and, given `limitOf`,
 * when one test file has run longer than its own limit. The silence check alone fires only after `idleS`, so a hang late
 * in a long leg still met the job cap; a file's own limit fires wherever in the leg it hangs. On any of the three it
 * names the test files still running and how long each has run, kills the runner's whole process group and exits 1. Output passes
 * through `process.stdout`/`process.stderr`, which queue a write a full pipe refuses and never drop it.
 */
function runWatched(args, idleS, limitOf = null, files = []) {
  return new Promise((resolve) => {
    // Its own process group, so the kill reaches every file and helper under it on Linux and macOS alike. Being
    // detached, it no longer gets the terminal's Ctrl-C or hangup, so those are passed on below. (No FORCE_COLOR to
    // keep a local run's colors: it would reach every test file and every node child they spawn.)
    const child = spawn(process.execPath, args, { stdio: ['inherit', 'pipe', 'pipe'], detached: true });
    // The runner's age in whole seconds, plus one for `ps` and this clock rounding apart: the oldest any process under
    // it can be. A monotonic clock, so a wall-clock step back never shrinks the bound below the files' real ages.
    const born = performance.now();
    const scan = () => descendants(child.pid, Math.ceil((performance.now() - born) / 1000) + 1);
    const killGroup = (signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
    let relayed = null;
    const relays = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => {
      // A file frozen in synchronous code never acts on the signal, so whatever is left gets SIGKILL 5 s on (and again at
      // close, below): the group outlives its leader while any member is alive.
      const on = () => { relayed = signal; killGroup(signal); setTimeout(() => killGroup('SIGKILL'), 5000).unref(); };
      process.on(signal, on);
      return [signal, on];
    });
    let last = Date.now();
    let waitingSince = 0; // when a write was refused and its 'drain' has not come yet
    let verdict = null;
    let closed = false;
    const pass = (from, to) => {
      to.on('drain', () => { if (!process.stdout.writableNeedDrain && !process.stderr.writableNeedDrain) waitingSince = 0; });
      from.on('data', (chunk) => {
        last = Date.now();
        if (!to.write(chunk) && !waitingSince) waitingSince = Date.now();
      });
    };
    pass(child.stdout, process.stdout);
    pass(child.stderr, process.stderr);
    const finish = (code) => {
      clearInterval(timer);
      for (const [signal, on] of relays) process.off(signal, on);
      // A run stopped by a relayed signal exits as the shell expects of it: 128 + the signal's number (Ctrl-C: 130).
      resolve(relayed ? 128 + os.constants.signals[relayed] : code);
    };
    const timer = setInterval(() => {
      const limit = idleS * 1000;
      const blocked = waitingSince && Date.now() - waitingSince >= limit;
      const quiet = !closed && Date.now() - last >= limit;
      const rows = limitOf && !closed ? scan() : null;
      const over = rows ? overLimit(rows, child.pid, files, limitOf) : [];
      if (!blocked && !quiet && !over.length) return;
      clearInterval(timer);
      verdict = 1;
      const live = rows || scan();
      const running = testFilesOf(live, child.pid, files);
      const lines = [
        blocked
          ? `[shard-tests] the test output could not be delivered for ${idleS} s: whoever reads this process stopped reading.`
          : over.length
            ? over.map((p) => `[shard-tests] ${lastArg(p)} has run ${p.secs} s, past its limit of ${Math.round(limitOf(lastArg(p)))} s, so it is hung (or its recorded weight is stale: if it now does more work, re-bless the weights).`).join('\n')
            : `[shard-tests] no test output for ${idleS} s, so a test file is hung.`,
        live.length ? 'Still running:' : 'No process is left under the test runner.',
        ...(running.length ? running : live).map((p) => `  pid ${p.pid}, ${Number.isNaN(p.secs) ? '?' : p.secs} s: ${p.args}`),
      ];
      process.stderr.write(`\n${lines.join('\n')}\n`);
      killGroup('SIGKILL');
      // And each process by pid: a helper a test detached into a session of its own is outside the group.
      for (const p of live) { try { process.kill(p.pid, 'SIGKILL'); } catch { /* already gone */ } }
      // A reader that stopped reading never drains what is queued, and queued writes would hold this process open
      // forever: exit now (the report above may be lost with them, but no reader is left to see it).
      if (blocked) { finish(1); setImmediate(() => process.exit(1)); }
    }, Math.min(5000, idleS * 250, limitOf ? limitOf.floor * 250 : 5000));
    child.on('close', (code) => {
      closed = true;
      if (relayed) killGroup('SIGKILL');
      if (verdict) return finish(verdict);
      // Everything the runner printed is queued in this process; exit only once it is delivered, or the timer's
      // `blocked` arm ends the wait.
      const drained = () => !process.stdout.writableNeedDrain && !process.stderr.writableNeedDrain;
      if (drained()) return finish(code ?? 1);
      const check = () => { if (drained()) finish(code ?? 1); };
      process.stdout.on('drain', check);
      process.stderr.on('drain', check);
    });
  });
}

if (require.main === module) {
  let result;
  try { result = main(process.argv.slice(2)); }
  catch (err) { console.error(`[shard-tests] ${err.message}`); process.exit(2); }
  // Exit only once stderr has taken the watchdog's report (a pipe write is queued, not done, when it returns).
  Promise.resolve(result).then((code) => { process.exitCode = code; });
}

module.exports = { plan, parseShard, expand, etimeSeconds, descendants, processTree, overLimit };
