/**
 * review-screen's capture scripts (design/kit/src/review-screen/scripts/): capture.mjs and capture.py
 * are one tool in two languages, so the same arguments must give the same pages, heights, file
 * stems, flags and errors in both, and the published kit must carry both beside the skill.
 *
 * The capture itself (a browser and pdftoppm at work) is shown by the PR's evidence, not here: a
 * unit test cannot count on Chromium or poppler being installed.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const DIR = path.join(ROOT, 'design/kit/src/review-screen/scripts');
const NODE = path.join(DIR, 'capture.mjs');
const PY = path.join(DIR, 'capture.py');
const loadNode = () => import(NODE);

// One case list, run through both languages. Each is [function, args], answered as a value or as
// { error, usage } when the call refuses its input (usage: true when it exits 2, as bad usage).
const CASES = [
  ['pages', [null, 4]],
  ['pages', ['2', 9]],
  ['pages', ['5-3,1,3', 9]],
  ['pages', ['8-12', 9]],
  ['pages', ['20', 9]],
  ['pages', ['x', 9]],
  ['pages', ['0', 9]],
  ['height', [1440]],
  ['height', [1024]],
  ['height', [820]],
  ['height', [390]],
  ['isUrl', ['https://example.com/a']],
  ['isUrl', ['file:///tmp/a.html']],
  ['isUrl', ['about:blank']],
  ['isUrl', ['localhost:3000']],
  ['isUrl', ['C:\\site\\index.html']],
  ['stem', ['https://example.com/docs/intro?x=1#top']],
  ['stem', ['http://127.0.0.1:4321/']],
  ['stem', ['file:///tmp/site/index.html']],
  ['stem', ['http://x.com/a/../b']],
  ['stem', ['about:blank']],
  ['stem', ['data:text/html,hi']],
  ['stem', ['./site/index.html']],
  ['stem', ['C:\\decks\\Q3 board.pdf']],
  ['stem', ['localhost:3000']],
  ['stem', ['https://例え.jp/ページ']],
  ['shot', ['app', 1440, 'light', 1]],
  ['shot', ['app', 390, 'dark', 2]],
  ['shot', ['app', 390, 'dark', 1.125]],
  ['shot', ['app', 390, 'dark', 1.5]],
  ['viewport', [1441, 900, 2]],
  ['viewport', [820, 1180, 1.5]],
  ['viewport', [390, 844, 1.125]],
  ['tiles', [1916, 1920, 1]],
  ['tiles', [5000, 1920, 2]],
  ['tiles', [3841, 1920, 1]],
  ['batches', [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4]],
  ['batches', [[1, 2, 3, 7, 8, 12], 2]],
  ['batches', [[5], 4]],
  ['batches', [[1, 2, 3], 8]],
  ['fileUrl', ['/tmp/dir #1/a é?.html']],
  ['wrote', ['shots/app-390-dark.png', 390, 844]],
  ['args', [['web', 'u', '--widths', '1440,390', '--modes', 'dark', '--zoom', '1,2', '--full', '--wait', '#app']]],
  ['args', [['web', 'u', '--storage', 'theme=dark', '--storage', 'k=a=b', '--delay', '250', '--height', '700']]],
  ['args', [['pdf', 'a.pdf', '--pages', '1-2', '--max-edge', '1600', '--out', 'o']]],
  ['args', [['web', 'u', '--modes', 'sepia']]],
  ['args', [['web', 'u', '--modes', '']]],
  ['args', [['web', 'u', '--widths', 'abc']]],
  ['args', [['web', 'u', '--widths', '']]],
  ['args', [['web', 'u', '--widths', '820.5']]],
  ['args', [['web', 'u', '--zoom', 'abc']]],
  ['args', [['web', 'u', '--zoom', '0.1']]],
  ['args', [['web', 'u', '--max-edge', 'abc']]],
  ['args', [['web', 'u', '--max-edge', '1920.5']]],
  ['args', [['web', 'u', '--max-edge', '100']]],
  ['args', [['web', 'u', '--max-edge', '800']]],
  ['args', [['web', 'u', '--height', '2400']]],
  ['args', [['web', 'u', '--height', '2400', '--full']]],
  ['args', [['web', 'u', '--height', '0']]],
  ['args', [['web', 'u', '--delay', 'abc']]],
  ['args', [['web', 'u', '--storage', '=x']]],
  ['args', [['web', 'u', '--wait']]],
  ['args', [['web', 'u', '--bogus']]],
  ['args', [['pdf', 'a.pdf', '--engine', 'gs']]],
  ['args', [['pdf']]],
];

/** The fields both parsers share, with Node's camelCase and Python's snake_case folded together. */
function argsView(o) {
  const pick = (a, b) => (o[a] !== undefined ? o[a] : o[b]);
  const nums = (v) => (v == null ? null : v.map(Number));
  return {
    command: o.command,
    target: o.target,
    out: o.out,
    maxEdge: pick('maxEdge', 'max_edge'),
    pages: o.pages ?? null,
    widths: nums(o.widths),
    modes: o.modes ?? null,
    zoom: nums(o.zoom),
    full: o.full,
    wait: o.wait ?? null,
    height: o.height ?? null,
    delay: o.delay,
    storage: o.storage,
  };
}

async function nodeAnswers() {
  const m = await loadNode();
  const fn = {
    pages: m.parsePages,
    height: m.defaultHeight,
    isUrl: m.isUrl,
    stem: m.stemOf,
    shot: m.shotName,
    viewport: m.viewportFor,
    tiles: m.tiles,
    fileUrl: m.fileUrl,
    batches: m.popplerBatches,
    wrote: m.wroteLine,
    args: (a) => argsView(m.parseArgs(a)),
  };
  return CASES.map(([name, args]) => {
    try {
      return fn[name](...args);
    } catch (err) {
      return { error: err.message.split('\n')[0], usage: err instanceof m.UsageError };
    }
  });
}

function pythonAnswers() {
  const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(DIR)})
import capture as c
fn = {"pages": c.parse_pages, "height": c.default_height, "isUrl": c.is_url, "stem": c.stem_of,
      "shot": c.shot_name, "viewport": c.viewport_for, "tiles": c.tiles, "fileUrl": c.file_url, "batches": c.poppler_batches,
      "wrote": c.wrote_line, "args": c.parse_args}
out = []
for name, args in json.loads(sys.stdin.read()):
    try:
        out.append(fn[name](*args))
    except Exception as e:
        out.append({"error": str(e).splitlines()[0], "usage": isinstance(e, c.UsageError)})
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-I', '-B', '-c', script], { input: JSON.stringify(CASES), encoding: 'utf8' });
  assert.equal(r.error, undefined, 'python3 must be on PATH: the Python capture script is tested here');
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).map((v, i) => (CASES[i][0] === 'args' && !v.error ? argsView(v) : v));
}

test('capture.mjs and capture.py answer every case the same way', async () => {
  const node = await nodeAnswers();
  const py = pythonAnswers();
  for (let i = 0; i < CASES.length; i++) assert.deepEqual(py[i], node[i], `case ${JSON.stringify(CASES[i])}`);
});

test('the shared cases hold what the skill promises', async () => {
  const answers = await nodeAnswers();
  const at = (fn, ...args) => answers[CASES.findIndex(([n, a]) => n === fn && JSON.stringify(a) === JSON.stringify(args))];
  assert.deepEqual(at('pages', '5-3,1,3', 9), [1, 3, 4, 5]);
  assert.deepEqual(at('pages', '8-12', 9), [8, 9], 'a range past the end stops at the last page');
  assert.equal(at('stem', 'file:///tmp/site/index.html'), 'tmp-site-index-html');
  assert.equal(at('stem', 'C:\\decks\\Q3 board.pdf'), 'Q3-board', 'a Windows path is a file name too');
  assert.equal(at('shot', 'app', 390, 'dark', 1.125), 'app-390-dark-zoom113', 'half rounds up, in both');
  assert.deepEqual(at('viewport', 1441, 900, 2), { width: 720, height: 450 }, 'rounded down: the image is never wider than asked');
  assert.deepEqual(at('tiles', 5000, 1920, 2), [[0, 960], [960, 960], [1920, 960], [2880, 960], [3840, 960], [4800, 200]], 'each tile is at most 1920 device pixels');
  // A bad value is bad usage (exit 2), never an empty run that exits 0.
  for (const bad of [['--widths', 'abc'], ['--widths', ''], ['--modes', ''], ['--zoom', 'abc'], ['--delay', 'abc'], ['--height', '0']]) {
    const r = at('args', ['web', 'u', ...bad]);
    assert.equal(r.usage, true, `${bad.join(' ')} → ${JSON.stringify(r)}`);
  }
  assert.match(at('args', ['web', 'u', '--height', '2400']).error, /over --max-edge 1920/, 'a viewport over the cap is refused');
  assert.equal(at('args', ['web', 'u', '--height', '2400', '--full']).error, undefined, 'with --full the tiles keep under the cap, so a tall viewport is allowed');
  const m = await loadNode();
  assert.deepEqual(m.DEFAULTS.widths, [1440, 820, 390], 'the three widths review-screen names');
  assert.equal(m.DEFAULTS.maxEdge, 1920, 'the long edge review-screen names');
});

// The scripts as processes, on argument lists that never reach a browser: --help, no arguments, and
// usage errors. Same stdout, same stderr, same exit code.
const RUNS = [[], ['--help'], ['pdf'], ['pdf', 'missing.pdf'], ['web', 'missing.html'], ['web', 'localhost:3000'], ['web', 'http://x', '--widths', '2560'], ['web', 'http://x', '--zoom', ''], ['pdf', 'a.pdf', '--engine', 'gs'], ['bogus', 'x']];

// Run from an empty temp folder, never the scripts' own (published) folder.
const RUN_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-runs-'));
test.after(() => fs.rmSync(RUN_DIR, { recursive: true, force: true }));

function runBoth(args) {
  const opts = { encoding: 'utf8', cwd: RUN_DIR };
  const node = spawnSync(process.execPath, [NODE, ...args], opts);
  const py = spawnSync('python3', ['-I', '-B', PY, ...args], opts);
  return [node, py].map((r) => ({ status: r.status, stdout: r.stdout, stderr: r.stderr }));
}

test('both scripts, run as commands, print the same text and exit the same way', () => {
  for (const args of RUNS) {
    const [node, py] = runBoth(args);
    assert.deepEqual(py, node, `capture ${args.join(' ')}`);
  }
  const [help] = runBoth(['--help']);
  assert.equal(help.status, 0);
  const [bad] = runBoth(['web', 'missing.html']);
  assert.equal(bad.status, 2, 'a missing file is bad usage, exit 2');
  assert.match(bad.stderr, /^capture: no such file: missing\.html/);
  assert.deepEqual(fs.readdirSync(RUN_DIR), [], 'a bad target makes no output folder');
});

/** The flags a script's usage text names. */
const flagsOf = (file) => new Set(/USAGE = (`|""")([\s\S]*?)\1/.exec(fs.readFileSync(file, 'utf8'))[2].match(/--[a-z-]+/g));

test('both scripts name the same flags, and the skill declares every one', () => {
  const node = flagsOf(NODE);
  assert.deepEqual([...flagsOf(PY)].sort(), [...node].sort());
  const skill = fs.readFileSync(path.join(ROOT, 'design/kit/src/review-screen.md'), 'utf8');
  const declared = new Set(/<!--\s*kit:flags\s+([^>]*?)\s*-->/.exec(skill)[1].split(/\s+/));
  for (const f of node) assert.ok(declared.has(f), `review-screen's kit:flags lacks ${f}`);
});

test('the published kit carries both scripts beside the review-screen skill', async () => {
  const { bundledFiles } = await import(path.join(ROOT, 'tools/build-design-kit.mjs'));
  assert.deepEqual(bundledFiles('review-screen'), ['scripts/capture.mjs', 'scripts/capture.py']);
  assert.deepEqual(bundledFiles('design-taste'), [], 'a skill with no folder bundles nothing');
});

// A fake poppler on PATH: pdfinfo reports 8 pages; pdftoppm does what FAKE_PDFTOPPM says.
function fakePoppler() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-fake-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pdfinfo'), '#!/bin/sh\necho "Pages:          8"\n', { mode: 0o755 });
  // fail: print pdftoppm's own error. slow: mark the start in the temp folder, then hang.
  // Only a render call (-png) acts; the scripts' `pdftoppm -v` probe just succeeds.
  const toppm = '#!/bin/sh\ncase " $* " in *" -png "*) ;; *) exit 0 ;; esac\nfor a; do prefix=$a; done\nif [ "$FAKE_PDFTOPPM" = fail ]; then echo "Syntax Error: boom" >&2; exit 1; fi\n: > "$prefix-started.png"\nexec sleep 30\n';
  fs.writeFileSync(path.join(bin, 'pdftoppm'), toppm, { mode: 0o755 });
  const out = path.join(dir, 'out');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(dir, 'a.pdf'), '%PDF-1.4\n');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const leftovers = () => fs.readdirSync(out).filter((f) => f.startsWith('.capture-'));
  return { dir, out, env, leftovers };
}

test('a pdftoppm failure prints its own words from both scripts, exits 1 and leaves no temp folder', () => {
  const f = fakePoppler();
  try {
    const args = ['pdf', path.join(f.dir, 'a.pdf'), '--engine', 'poppler', '--out', f.out];
    const env = { ...f.env, FAKE_PDFTOPPM: 'fail' };
    const node = spawnSync(process.execPath, [NODE, ...args], { encoding: 'utf8', env });
    const py = spawnSync('python3', ['-I', '-B', PY, ...args], { encoding: 'utf8', env });
    for (const r of [node, py]) {
      assert.equal(r.status, 1);
      assert.equal(r.stderr, 'capture: Syntax Error: boom\n');
    }
    assert.deepEqual(f.leftovers(), []);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

/** Resolves once `check()` is true, polling a file-system condition; rejects after `ms`. */
function until(check, ms = 15000) {
  const end = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tick = () => (check() ? resolve() : Date.now() > end ? reject(new Error('timed out waiting')) : setTimeout(tick, 20));
    tick();
  });
}

for (const [name, cmd, pre] of [
  ['capture.mjs', process.execPath, [NODE]],
  ['capture.py', 'python3', ['-I', '-B', PY]],
]) {
  test(`Ctrl-C during a PDF capture leaves no temp folder in the output folder (${name})`, async () => {
    const f = fakePoppler();
    try {
      const child = spawn(cmd, [...pre, 'pdf', path.join(f.dir, 'a.pdf'), '--engine', 'poppler', '--out', f.out], { env: f.env, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d));
      const exited = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
      // Wait until a worker is writing into the temp folder, then interrupt the script alone.
      await until(() => f.leftovers().some((d) => fs.readdirSync(path.join(f.out, d)).length > 0));
      child.kill('SIGINT');
      // The fake pdftoppm hangs 30s: a script that waited for its workers would miss this deadline.
      const late = new Promise((_, reject) =>
        setTimeout(() => {
          child.kill('SIGKILL'); // a red run must not leave the script behind
          reject(new Error('still running 15s after Ctrl-C: it waited for its workers'));
        }, 15000).unref(),
      );
      const { code, signal } = await Promise.race([exited, late]);
      assert.equal(code, 130, `exits 130 on the interrupt (signal ${signal})`);
      assert.equal(stderr, '', 'a quiet stop, no traceback');
      assert.deepEqual(f.leftovers(), []);
    } finally {
      fs.rmSync(f.dir, { recursive: true, force: true });
    }
  });
}
