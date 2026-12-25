/**
 * Unit: shell completion (lib/cli/complete.js) offers what the CLI accepts, and the real
 * scripts deliver it.
 *
 *   1. DRIFT — every option the parsers accept (the render command's table in
 *      lib/cli/options.js, `feybon packages`' and `feybon video`'s if-chains, and the known-flag
 *      lists of `feybon lint`, `feybon fmt` and both `feybon migrate` forms) is a Tab
 *      candidate, and Tab offers no option its parser refuses. Tab lists every verb feybon.js
 *      dispatches and no verb it does not. `parseArgs` carries no flag of its own outside the
 *      options table. Each check has a failing arm, so a green run means the check ran.
 *   2. VALUES — closed-set values, the palettes, plugins and installed package names.
 *   3. THE SCRIPTS — the bash script is sourced in a real bash and driven the way bash drives
 *      it (COMP_WORDS, COMP_CWORD, COMP_LINE, COMP_POINT → COMPREPLY). fish (`complete -C`) and
 *      PowerShell (`TabExpansion2`) run through their own completion engines where the shell
 *      is installed.
 *   4. INTERACTIVE — bash, zsh and fish run in a pty: a line is typed, Tab pressed, and the line read
 *      back, so the shell's own word splitting, quoting and insertion are under test too.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const C = require('../../../lib/cli/complete.js');
const O = require('../../../lib/cli/options.js');
const { skipUnlessCI } = require('../../helpers/chrome');

/**
 * Every child in this file has a budget, and a call past it fails with its own message, so a stall anywhere is named
 * here instead of running into the unit shard's 120 s file limit, where the watchdog stops the file and names nothing
 * (job 150463265701). Sizes (F4 in engineering/decisions/2026-11-06-flaky-tests.md), measured 2026-12-12 over 36
 * runs of this file, 12 at a time beside 4 CPU burners on 4 cores, more load than a unit shard puts on one file:
 *   - SPAWN_BUDGET_MS, 5 s: the slowest test that spawns node or bash here took 1.1 s in all, for several calls.
 *   - PWSH_BUDGET_MS, 30 s: PowerShell took 8.6 s at the slowest (1.1 s alone); it starts a runtime per call.
 *   - LOOKUP_BUDGET_MS, 2 s: `command -v`, a shell builtin.
 *   - DRIVE_BUDGET_S, the pty drives: in the note above PTY_DRIVER.
 * A test stops at its first stalled call. On CI the file holds five lookups (bash, fish, zsh, python3, pwsh), five
 * tests that run node or bash here, the PowerShell test and three pty drives, so even if every one of them stalled the
 * file ends by 5 x 2 + 5 x 5 + 30 + 3 x 17 = 116 s.
 */
const SPAWN_BUDGET_MS = 5_000;
const PWSH_BUDGET_MS = 30_000;
const LOOKUP_BUDGET_MS = 2_000;
function run(cmd, args, opts = {}, budgetMs = SPAWN_BUDGET_MS) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts, timeout: budgetMs, killSignal: 'SIGKILL' });
  if (r.error?.code === 'ETIMEDOUT') {
    const tail = String(r.stdout ?? '').slice(-300);
    throw new Error(`${path.basename(cmd)} ${String(args[0] ?? '')} did not finish within ${budgetMs / 1000} s; its output ended ${JSON.stringify(tail)}`);
  }
  return r;
}

const FLAG = /'(--?[A-Za-z][\w-]*)'/g;
/** Flags parseArgs may still name itself: the retired ones it refuses with a pointer. */
const PARSEARGS_OWN = new Set(['--strip-captions', '--fonts']);

function between(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `could not find ${start}; the parser moved, so update this test`);
  return src.slice(from, src.indexOf(end, from));
}
const literals = (s) => new Set([...s.matchAll(FLAG)].map((m) => m[1]));
const offered = (prev, cur) => new Set(C.complete(prev, cur).candidates.map(([c]) => c));

/** Flags in `accepted` that Tab never offers under `prevs` (any of them). */
function missing(accepted, prevs) {
  const all = new Set(prevs.flatMap((p) => [...offered(p, '-')]));
  return [...accepted].filter((f) => !all.has(f));
}
/** Flag literals in a parseArgs body that bypass the options table. */
const strayInParseArgs = (body) => [...literals(body)].filter((f) => !PARSEARGS_OWN.has(f));

const PARSE_ARGS = between(read('feybon.js'), 'function parseArgs(argv)', 'return { flags, positional };');
const RENDER = new Set([...O.VALUE_OPTIONS, ...O.SWITCHES, ...O.EARLY_FLAGS].flatMap((r) => r.flags));
const PACKAGES = literals(between(read('lib/cli/packages.js'), 'function parse(argv)', 'return { flags, pos };'));
// video-cli.mjs tests each option with `a === '…'`, and help with `argv.includes('…')`.
const VIDEO = new Set([...read('lib/export/video-cli.mjs').matchAll(/(?:a === |argv\.includes\()'(--?[A-Za-z][\w-]*)'/g)].map((m) => m[1]));
// lint and fmt: each parser names its known flags in one list, and both take -h and --help. `--all` is
// only in the list when a caller passes `discover` (the repo's `npm run lint:deck`); `feybon lint` refuses it.
const LINT = new Set([...literals(between(read('lib/cli/lint-deck.js'), 'const KNOWN = [', ']')), '-h', '--help']);
LINT.delete('--all');
const FMT = new Set([...literals(between(read('lib/authoring/code-format/fmt-cli.mjs'), "if (!['--check'", '.includes(f)')), '-h', '--help']);
// migrate: each form's parser names its known flags in one list after `!['--check'`; both take -h and --help.
const migrateFlags = (rel) => new Set([...literals(between(read(rel), "a.startsWith('--') && ![", '.includes(a)')), '-h', '--help']);
const MIGRATE = { meta: migrateFlags('lib/cli/migrate-meta.mjs'), notes: migrateFlags('lib/cli/migrate-notes.mjs') };
// layouts: its list parser reads each option as `a === '--x'` (lib/cli/layouts.js); --help and -h are read before it.
const LAYOUTS = new Set([...read('lib/cli/layouts.js').matchAll(/a === '(--?[A-Za-z][\w-]*)'/g)].map((m) => m[1]));
// The verbs feybon.js dispatches on its first word: an `argv[2] === '<verb>'` test, or a key of its CHILD_COMMANDS table
// (the subcommands that run their own script). `__complete` is the hidden protocol command, never offered.
const FEYBON_JS = read('feybon.js');
const CHILD_TABLE = FEYBON_JS.slice(FEYBON_JS.indexOf('const CHILD_COMMANDS = {'), FEYBON_JS.indexOf('\n};', FEYBON_JS.indexOf('const CHILD_COMMANDS = {')));
const DISPATCHED = new Set(
  [...[...FEYBON_JS.matchAll(/process\.argv\[2\] === '([\w-]+)'/g)].map((m) => m[1]), ...[...CHILD_TABLE.matchAll(/^ {2}([\w-]+): /gm)].map((m) => m[1])].filter((v) => v !== '__complete'),
);
const LISTED = new Set(C.SUBCOMMANDS.map(([name]) => name));
const PACKAGES_PREVS = [['packages'], ...C.PACKAGES_COMMANDS.map(([c]) => ['packages', c])];

describe('drift: PARSEARGS_OWN holds no stale entry', () => {
  test('names only flags parseArgs still refuses itself, so deleting a guard fails here too', () => {
    const named = literals(PARSE_ARGS);
    assert.deepEqual([...PARSEARGS_OWN].filter((f) => !named.has(f)), []);
  });
});

describe('drift: Tab offers every option the CLI accepts', () => {
  test('the render command: every row of the options table', () => {
    assert.ok(RENDER.size >= 45, `only ${RENDER.size} render options read; the table moved`);
    assert.deepEqual(missing(RENDER, [[]]), []);
  });

  test('parseArgs takes its options from the table, not its own if-chain', () => {
    assert.deepEqual(strayInParseArgs(PARSE_ARGS), []);
  });

  test('feybon packages and feybon video', () => {
    assert.ok(PACKAGES.size >= 8 && VIDEO.size >= 8, 'the subcommand parsers moved');
    assert.deepEqual(missing(PACKAGES, PACKAGES_PREVS), []);
    assert.deepEqual(missing(VIDEO, [['video']]), []);
  });

  test('feybon lint and feybon fmt', () => {
    assert.ok(LINT.size >= 6 && FMT.size >= 5, 'the lint or fmt parser moved');
    assert.deepEqual(missing(LINT, [['lint']]), []);
    assert.deepEqual(missing(FMT, [['fmt']]), []);
    // Failing arm: a render flag is not a lint flag, so Tab under lint must not reach the render table.
    assert.ok(!offered(['lint'], '--').has('--palette'), 'lint offers render flags');
    // A switch already typed is not offered again (the render command's rule).
    assert.ok(offered(['lint'], '--').has('--fix'));
    assert.ok(!offered(['lint', '--fix'], '--').has('--fix'), 'lint re-offers --fix');
    // `--rule` takes a rule id: Tab after it must not offer deck files, which the parser would read as a rule.
    assert.equal(C.complete(['lint', '--fix', '--rule'], '').directive, ':values', 'lint --rule offers files');
    assert.equal(C.complete(['lint', '--fix'], '').directive, ':files md');
    assert.deepEqual(missing(new Set([...FMT, '--not-a-fmt-flag']), [['fmt']]), ['--not-a-fmt-flag']);
  });

  test('feybon migrate meta and feybon migrate notes', () => {
    assert.ok(MIGRATE.meta.size >= 4 && MIGRATE.notes.size >= 5, 'a migrate parser moved');
    for (const form of ['meta', 'notes']) assert.deepEqual(missing(MIGRATE[form], [['migrate', form]]), [], form);
    // Failing arm: --back is a notes flag only.
    assert.ok(!offered(['migrate', 'meta'], '--').has('--back'), 'meta offers --back');
    assert.ok(!offered(['migrate', 'notes', '--back', 'a.md'], '--').has('--back'), 'migrate re-offers --back');
  });

  test('feybon layouts', () => {
    assert.ok(LAYOUTS.size >= 6 && LAYOUTS.has('--charts'), 'the layouts parser moved');
    assert.deepEqual(missing(LAYOUTS, [['layouts'], ['layouts', 'list']]), []);
    assert.deepEqual(missing(new Set([...LAYOUTS, '--not-a-layouts-flag']), [['layouts']]), ['--not-a-layouts-flag']);
    // The commands, then the names each takes: a layout for skeleton, any docs name for docs.
    assert.deepEqual([...offered(['layouts'], '')], C.LAYOUTS_COMMANDS.map(([c]) => c));
    assert.ok(offered(['layouts', 'skeleton'], 'cards-').has('cards-grid'));
    assert.ok(!offered(['layouts', 'skeleton'], 'plugin/').size, 'skeleton offers plugins');
    assert.ok(offered(['layouts', 'docs'], 'plugin/').has('plugin/mermaid'));
    assert.ok(offered(['layouts', 'docs'], '').has('registers'));
    assert.ok(offered(['layouts', '--purpose'], '').has('comparison'));
    assert.ok(offered(['layouts'], '--purpose=comp').has('--purpose=comparison'));
    // --charts and --no-charts exclude each other.
    assert.ok(!offered(['layouts', 'list', '--charts'], '-').has('--no-charts'), 'offers --no-charts after --charts');
    // One name only: nothing after it.
    assert.equal(offered(['layouts', 'docs', 'quote'], '').size, 0);
  });

  test('Tab lists every verb feybon.js dispatches, and no verb it does not', () => {
    assert.ok(DISPATCHED.size >= 7, `only ${DISPATCHED.size} verbs read; the dispatch moved`);
    const notListed = (dispatched, listed) => [...dispatched].filter((v) => !listed.has(v));
    assert.deepEqual(notListed(DISPATCHED, LISTED), [], 'dispatched but not in SUBCOMMANDS');
    assert.deepEqual(notListed(LISTED, DISPATCHED), [], 'in SUBCOMMANDS but not dispatched');
    // Failing arms, one per direction.
    assert.deepEqual(notListed(new Set([...DISPATCHED, 'serve']), LISTED), ['serve']);
    assert.deepEqual(notListed(new Set([...LISTED, 'serve']), DISPATCHED), ['serve']);
  });

  test('Tab offers no option the parser refuses', () => {
    /** Flags Tab offers under `prevs` (any of them) that `accepted` does not hold. */
    const refused = (accepted, prevs) => [...new Set(prevs.flatMap((p) => [...offered(p, '-')]))].filter((f) => !accepted.has(f));
    assert.deepEqual(refused(RENDER, [[]]), [], 'render');
    assert.deepEqual(refused(PACKAGES, PACKAGES_PREVS), [], 'packages');
    assert.deepEqual(refused(VIDEO, [['video']]), [], 'video');
    assert.deepEqual(refused(LINT, [['lint']]), [], 'lint');
    assert.deepEqual(refused(FMT, [['fmt']]), [], 'fmt');
    for (const form of ['meta', 'notes']) assert.deepEqual(refused(MIGRATE[form], [['migrate', form]]), [], form);
    // Failing arm: a flag the parser drops is reported.
    const lint = new Set(LINT);
    lint.delete('--fit');
    assert.deepEqual(refused(lint, [['lint']]), ['--fit']);
  });

  test('failing arms: an option Tab does not offer, and a flag parseArgs adds on its own', () => {
    assert.deepEqual(missing(new Set([...RENDER, '--not-an-option']), [[]]), ['--not-an-option']);
    const sneaky = PARSE_ARGS.replace('for (let i = 0;', "if (a === '--sneaky') flags.sneaky = true;\n  for (let i = 0;");
    assert.deepEqual(strayInParseArgs(sneaky), ['--sneaky']);
  });

  test('a switch already typed is not offered again; a repeatable value option is', () => {
    const o = offered(['--print', '--disable-plugin', 'math'], '--');
    assert.ok(!o.has('--print'));
    assert.ok(o.has('--disable-plugin') && o.has('--raster'));
  });
});

describe('robustness', () => {
  test('a word named after an Object.prototype member is just a word', () => {
    for (const w of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      for (const prev of [[w], ['packages', w], ['video', w], ['packages', 'export', w], ['-p', w]]) {
        assert.doesNotThrow(() => C.protocolOutput([...prev, '']), `${prev.join(' ')}`);
      }
      assert.equal(O.VALUE_BY_FLAG[w], undefined);
      assert.equal(O.SWITCH_BY_FLAG[w], undefined);
    }
    // A deck named `constructor` is still the first positional, so the output comes next.
    assert.equal(C.complete(['constructor'], '').directive, ':files pdf,pptx,odp,png,zip,html,feybon,css');
  });

  test('the store Tab reads is the store packagesRoot resolves', () => {
    const { packagesRoot } = require('../../../lib/packages/home.js');
    const saved = process.env.FEYBON_HOME;
    // A temp HOME, so the unset case resolves (and would move) a home of its own, never the real one (#32).
    const savedHome = process.env.HOME;
    process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-home-'));
    try {
      for (const home of [undefined, '/tmp/lh']) {
        if (home === undefined) delete process.env.FEYBON_HOME;
        else process.env.FEYBON_HOME = home;
        assert.equal(C.storeRoot([]), packagesRoot());
        assert.equal(C.storeRoot(['--packages', 'rel/dir']), packagesRoot({ flag: 'rel/dir' }));
        assert.equal(C.storeRoot(['--packages=/abs']), packagesRoot({ flag: '/abs' }));
      }
      assert.equal(C.storeRoot(['--packages', '~/store']), path.join(os.homedir(), 'store'));
    } finally {
      if (saved === undefined) delete process.env.FEYBON_HOME;
      else process.env.FEYBON_HOME = saved;
      fs.rmSync(process.env.HOME, { recursive: true, force: true });
      process.env.HOME = savedHome;
    }
  });
});

describe('values', () => {
  let home;
  before(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-complete-'));
    for (const d of ['packages/palette/my-brand', 'packages/component/kpi-strip', 'other/palette/elsewhere']) {
      fs.mkdirSync(path.join(home, d), { recursive: true });
    }
    process.env.FEYBON_HOME = home;
  });
  after(() => {
    delete process.env.FEYBON_HOME;
    fs.rmSync(home, { recursive: true, force: true });
  });

  test('palettes: shipped and installed, by -p, --palette= and the third positional', () => {
    const p = offered(['-p'], '');
    for (const name of ['indaco', 'cuoio', 'onyx-dark', 'my-brand']) assert.ok(p.has(name), name);
    assert.deepEqual([...offered([], '--palette=ind')], ['--palette=indaco', '--palette=indaco-dark']);
    assert.deepEqual([...offered(['deck.md', 'out.pdf'], 'my')], ['my-brand']);
    assert.deepEqual([...offered(['deck.md', 'x.css', 'out.pdf'], 'my')], ['my-brand']);
  });

  test('--packages DIR on the line picks the store Tab reads', () => {
    const p = offered(['--packages', path.join(home, 'other'), '-p'], 'e');
    assert.deepEqual([...p], ['elsewhere']);
  });

  test('closed sets come from the modules that validate them', () => {
    assert.deepEqual([...offered(['--paper'], '')], O.PAPER_CHOICES);
    assert.deepEqual([...offered(['--overflow-marker'], '')], ['author', 'reader', 'off']);
    assert.deepEqual([...offered(['--image-format'], '')], require('../../../lib/export/image-set.js').IMAGE_FORMATS);
    assert.ok(offered(['--size'], '').has('4K') && offered(['video', '--size'], '').has('story'));
    assert.deepEqual([...offered(['video', '--mode'], '')], ['light', 'dark', 'system']);
  });

  test('a comma list completes its last item and skips the ones typed', () => {
    const o = [...offered(['--disable-plugin'], 'mermaid,m')];
    assert.deepEqual(o, ['mermaid,math']);
    assert.ok(offered(['--default-plugins'], '').has('none'));
  });

  test('paths are left to the shell, with the extensions that fit', () => {
    assert.equal(C.complete([], '').directive, ':files md,feybon');
    assert.equal(C.complete(['deck.md'], '').directive, ':files pdf,pptx,odp,png,zip,html,feybon,css');
    assert.equal(C.complete(['--packages'], '').directive, ':dirs');
    assert.equal(C.complete(['--image-quality'], '').directive, ':values');
    assert.equal(C.complete(['video'], '').directive, ':files md,html');
    assert.equal(C.complete(['packages', 'add'], '').directive, ':files zip');
    // lint and fmt take any number of decks, and never an output file or a palette after one.
    for (const verb of ['lint', 'fmt']) {
      assert.equal(C.complete([verb], '').directive, ':files md', verb);
      assert.equal(C.complete([verb, 'a.md', '--strict'], '').directive, ':files md', `${verb} after a deck`);
    }
  });

  test('subcommands and installed package names', () => {
    assert.deepEqual([...offered([], 'pa')], ['packages']);
    assert.deepEqual([...offered(['packages'], 'ex')], ['export']);
    assert.deepEqual([...offered(['packages', 'remove'], '')], ['palette/my-brand', 'component/kpi-strip']);
    assert.deepEqual([...offered(['packages', 'trust'], '')], ['component/kpi-strip']);
    assert.ok(offered(['packages', 'export'], 'palette/').has('palette/indaco'), 'export also takes shipped packages');
    assert.deepEqual([...offered(['packages', '--type'], '')], require('../../../lib/packages/kinds.js').TYPES);
    assert.deepEqual([...offered(['completion'], '')], ['bash', 'zsh', 'fish', 'powershell']);
    assert.deepEqual([...offered([], 'mi')], ['migrate']);
    assert.deepEqual([...offered(['migrate'], '')], ['meta', 'notes']);
    assert.equal(C.complete(['migrate', 'notes'], '').directive, ':files md');
    assert.equal(C.complete(['migrate', 'nope'], '').directive, ':values');
  });

  test('the protocol: the last word is the current one, or --feybon-cur= carries it', () => {
    assert.equal(C.protocolOutput(['--pal']), ':values\n--palette\tColor palette\n');
    assert.equal(C.protocolOutput(['--feybon-cur=--pal']), ':values\n--palette\tColor palette\n');
    assert.equal(C.protocolOutput(['--feybon-cur=', 'completion']), ':values\nbash\nzsh\nfish\npowershell\n');
  });

  test('feybon completion: a script per shell, an error for any other', () => {
    for (const s of C.SHELLS) assert.match(C.script(s), /feybon __complete/);
    assert.equal(C.script('cmd'), null);
    const ok = run(process.execPath, [path.join(ROOT, 'feybon.js'), 'completion', 'bash']);
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /complete -F _feybon_complete feybon/);
    // `fey` is the short bin (package.json). Each shell's script registers it beside `feybon`,
    // or tab-complete silently does nothing for the command people type most.
    assert.ok(require('../../../packages/feybon/package.json').bin.fey, 'packages/feybon/package.json ships the `fey` bin');
    assert.match(C.script('bash'), /complete -F _feybon_complete feybon fey\n/);
    assert.match(C.script('zsh'), /^#compdef feybon fey\n/);
    assert.match(C.script('zsh'), /compdef _feybon feybon fey\n/);
    assert.match(C.script('fish'), /complete -c fey -f -a/);
    assert.match(C.script('powershell'), /-CommandName feybon, fey /);
    const bad = run(process.execPath, [path.join(ROOT, 'feybon.js'), 'completion', 'cmd']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /pick one of bash, zsh, fish, powershell/);
  });
});

const found = new Map();
/** Whether `bin` is on PATH, asked once per name so the lookups stay a fixed few in the file's budget. */
const has = (bin) => {
  if (!found.has(bin)) found.set(bin, run('sh', ['-c', 'command -v "$1"', 'sh', bin], {}, LOOKUP_BUDGET_MS).status === 0);
  return found.get(bin);
};
/**
 * The shells to drive: the one on PATH, plus any binaries named in COMPLETION_TEST_BASH /
 * COMPLETION_TEST_FISH (colon lists), e.g. a bash 3.2 build, macOS's default, or fish 4.
 */
const shells = (name, envVar) => [...(has(name) ? [name] : []), ...(process.env[envVar] || '').split(':').filter(Boolean)];

describe('the real scripts', () => {
  let dir;
  let script;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-complete-sh-'));
    for (const f of ['deck.md', 'notes.txt', 'talk.html', 'my deck.md', 'out.pdf', 'style.css', "it's.pdf"]) fs.writeFileSync(path.join(dir, f), '');
    fs.mkdirSync(path.join(dir, 'decks'));
    fs.mkdirSync(path.join(dir, 'sp dir'));
    fs.mkdirSync(path.join(dir, 'packages'));
    script = (shell, opts) => {
      // PowerShell dot-sources only a .ps1.
      const file = path.join(dir, `feybon${opts ? '-alt' : ''}.${shell === 'powershell' ? 'ps1' : shell}`);
      fs.writeFileSync(file, C.script(shell, opts));
      return file;
    };
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  /**
   * COMPREPLY for `line` in a real bash with `file` sourced. `words` is COMP_WORDS exactly as an
   * interactive bash splits that line (at COMP_WORDBREAKS: `--palette=in` is three words, and a
   * quoted or escaped space stays inside its word); each split below was recorded from one.
   */
  function bash(bin, file, line, words, env = process.env) {
    const drive = `source "$1"
COMP_LINE="$2"; COMP_POINT=\${#COMP_LINE}
shift 2; COMP_WORDS=("$@"); COMP_CWORD=$((\${#COMP_WORDS[@]}-1))
_feybon_complete
for c in "\${COMPREPLY[@]}"; do printf '%s\\n' "$c"; done`;
    const r = run(bin, ['--norc', '--noprofile', '-c', drive, 'drive', file, line, ...words], { cwd: dir, env });
    assert.equal(r.status, 0, r.stderr);
    // bash 3.2 has no compopt, so the script escapes file replies and ends each reply with a
    // space or '/' itself; bash 4+ leaves that to readline. Compare the bare names.
    return r.stdout.split('\n').filter(Boolean)
      .map((c) => c.replace(/ $/, '').replace(/\/$/, '').replace(/\\(.)/g, '$1')).sort();
  }

  for (const bin of shells('bash', 'COMPLETION_TEST_BASH')) {
    test(`bash (${bin}): options, values, subcommands and paths`, () => {
      const f = script('bash');
      const t = (line, words) => bash(bin, f, line, words);
      assert.deepEqual(t('feybon --pa', ['feybon', '--pa']), ['--packages', '--palette', '--paper']);
      const p = t('feybon -p ', ['feybon', '-p', '']);
      assert.ok(p.includes('indaco') && p.includes('cuoio') && p.length >= 30, p.join(' '));
      assert.deepEqual(t('feybon pack', ['feybon', 'pack']), ['packages']);
      assert.deepEqual(t('feybon ', ['feybon', '']), ['completion', 'css', 'deck.md', 'decks', 'facts', 'fmt', 'layouts', 'lint', 'mcp', 'migrate', 'my deck.md', 'packages', 'sp dir', 'video']);
      assert.deepEqual(t('feybon video ', ['feybon', 'video', '']), ['deck.md', 'decks', 'my deck.md', 'packages', 'sp dir', 'talk.html']);
    });

    test(`bash (${bin}): a word bash splits at '=' or ':' is rejoined, and only the piece it replaces comes back`, () => {
      const f = script('bash');
      const t = (line, words) => bash(bin, f, line, words);
      assert.deepEqual(t('feybon --palette=ind', ['feybon', '--palette', '=', 'ind']), ['indaco', 'indaco-dark']);
      // The cursor right after the break: bash inserts after it, so the reply is the bare value.
      assert.ok(t('feybon --palette=', ['feybon', '--palette', '=']).includes('indaco'));
      assert.deepEqual(t('feybon --size 16:', ['feybon', '--size', '16', ':']), ['9']);
      assert.deepEqual(t('feybon --output=o', ['feybon', '--output', '=', 'o']), ['out.pdf']);
      assert.deepEqual(t('feybon --output=', ['feybon', '--output', '=']), ['decks', "it's.pdf", 'out.pdf', 'packages', 'sp dir', 'talk.html']);
      assert.deepEqual(t('feybon --css=', ['feybon', '--css', '=']), ['decks', 'packages', 'sp dir', 'style.css']);
      assert.deepEqual(t('feybon --packages=s', ['feybon', '--packages', '=', 's']), ['sp dir']);
    });

    test(`bash (${bin}): a quoted or escaped space stays inside its word`, () => {
      const f = script('bash');
      const t = (line, words) => bash(bin, f, line, words);
      // One positional (the deck) is typed, so the next is the output, not a palette.
      assert.deepEqual(t('feybon my\\ deck.md ', ['feybon', 'my\\ deck.md', '']), ['decks', "it's.pdf", 'out.pdf', 'packages', 'sp dir', 'style.css', 'talk.html']);
      assert.deepEqual(t("feybon 'my deck.md' out.pdf ind", ['feybon', "'my deck.md'", 'out.pdf', 'ind']), ['indaco', 'indaco-dark']);
      assert.deepEqual(t('feybon my\\ d', ['feybon', 'my\\ d']), ['my deck.md']);
    });

    test(`bash (${bin}): falls back to \`feybon __complete\` when the install moved`, () => {
      // Outside `dir`, so the fake `feybon` never shows up as a path candidate in another arm.
      const bin2 = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-complete-bin-'));
      fs.writeFileSync(path.join(bin2, 'feybon'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'feybon.js')}" "$@"\n`, { mode: 0o755 });
      const moved = script('bash', { node: path.join(dir, 'gone', 'node'), self: path.join(dir, 'gone', 'complete.js') });
      const env = { ...process.env, PATH: `${bin2}:${process.env.PATH}` };
      try {
        assert.deepEqual(bash(bin, moved, 'feybon --pa', ['feybon', '--pa'], env), ['--packages', '--palette', '--paper']);
      } finally {
        fs.rmSync(bin2, { recursive: true, force: true });
      }
    });
  }

  for (const bin of shells('fish', 'COMPLETION_TEST_FISH')) {
    test(`fish (${bin}): through fish's own engine`, () => {
      const f = script('fish');
      const complete = (line) => {
        const r = run(bin, ['--no-config', '-c', 'source $argv[1]; complete -C$argv[2]', f, line], { cwd: dir });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.split('\n').filter(Boolean).map((l) => l.split('\t')[0]).sort();
      };
      assert.deepEqual(complete('feybon --pa'), ['--packages', '--palette', '--paper']);
      assert.deepEqual(complete('feybon --palette=indaco'), ['--palette=indaco', '--palette=indaco-dark']);
      assert.deepEqual(complete('feybon de'), ['deck.md', 'decks/']);
      assert.deepEqual(complete('feybon --output=o'), ['--output=out.pdf']);
      assert.deepEqual(complete('feybon my\\ deck.md out.pdf ind'), ['indaco', 'indaco-dark']);
      assert.deepEqual(complete('feybon packages un'), ['untrust']);
    });
  }

  test('PowerShell: through TabExpansion2', { skip: skipUnlessCI(!has('pwsh'), 'pwsh is not installed') }, () => {
    const f = script('powershell');
    const lines = [
      'feybon --pa', 'feybon --palette=indaco', 'feybon --disable-plugin mermaid,m', 'feybon packages un',
      'feybon --output=o', 'feybon --css=st', "feybon 'my deck.md' out.pdf ind",
      'feybon --output=it', 'feybon pack',
    ];
    // A fixed script, with the completion script's path and each line passed as arguments, so no value is spliced into
    // a command string (a temp folder with a quote in it would otherwise break the quoting).
    const drive = path.join(dir, 'drive.ps1');
    fs.writeFileSync(drive, "param($f)\n. $f\nforeach ($l in $args) { (TabExpansion2 -inputScript $l -cursorColumn $l.Length).CompletionMatches.CompletionText -join ' ' }\n");
    const r = run('pwsh', ['-NoProfile', '-NonInteractive', '-File', drive, f, ...lines], { cwd: dir }, PWSH_BUDGET_MS);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split(/\r?\n/), [
      '--palette --paper --packages',
      '--palette=indaco --palette=indaco-dark',
      'math',
      'untrust',
      '--output=out.pdf',
      '--css=style.css',
      'indaco indaco-dark',
      "'--output=it''s.pdf'",
      'packages',
    ]);
  });
});

/**
 * A pty driver for an INTERACTIVE shell: for each case it types the line and a Tab, waits for the
 * completion function to say it is done (a TABDONE the setup's wrapper writes to the tty; zsh
 * drops keys typed while a completion runs, which a loaded CI box makes likely), then wraps
 * whatever the line now holds in a printf (Ctrl-A, Ctrl-E) and reads it back. This is the real
 * completion path end to end: the shell's own word splitting, quoting and insertion.
 *
 * Every wait in one drive shares ONE deadline, `budget` (DRIVE_BUDGET_S), and the driver enforces it itself, so a shell
 * that stops answering fails here with the case, the awaited token and the screen's tail, not with a kill that says
 * nothing. The spawn's own `timeout` is only a backstop, just above it. Size (F4 in
 * engineering/decisions/2026-11-06-flaky-tests.md): its weight in test/unit/shard-weights.json is 2.1 s, timed in a
 * sandbox with neither pwsh nor zsh (2026-12-23), so its time on CI is not measured; its limit is the 120 s floor. The slowest of 108 clean drives took 2.9 s (zsh; 12 copies at once beside 4 CPU burners on 4 cores, 2026-12-12),
 * so 15 s is five times the slowest run seen, under more load than a unit shard puts on its files. The backstop sits
 * 2 s above it. Before, a drive could take 60 s and CI's three 180 s, so a stalled shell outran the shard's watchdog,
 * which stopped the file at 124 s and named nothing (job 150463265701). The whole file's sum is in the note at `run`.
 */
/** One drive's whole budget, in seconds: every wait in it shares this deadline. Sized in the note above. */
const DRIVE_BUDGET_S = 15;
const PTY_DRIVER = String.raw`import json, os, pty, re, select, sys, time
cfg = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.chdir(cfg['cwd'])
    os.execvpe(cfg['argv'][0], cfg['argv'], dict(os.environ, TERM='dumb', **cfg.get('env', {})))
buf = b''
deadline = time.time() + cfg['budget']
step = 'setup'
def until(token):
    global buf
    why = 'did not answer within the %d s drive budget' % cfg['budget']
    while time.time() < deadline:
        if token in buf:
            i = buf.index(token) + len(token); out = buf[:i]; buf = buf[i:]; return out
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: buf += os.read(fd, 65536)
            except OSError: why = 'exited'; break
    try: os.kill(pid, 9)
    except OSError: pass
    raise SystemExit('the shell %s: at %s, waiting for %r; the screen ended %r' % (why, step, token, buf[-400:]))
def send(s): os.write(fd, s.encode())
for line in cfg['setup']:
    send(line + '\r')
send("PS1=READY'> '\r"); until(b'READY> ')
results = []
for typed in cfg['cases']:
    step = 'case %r' % typed
    send(typed + '\t')
    if cfg.get('marker'):
        until(b'TABDONE')
    # Wrap whatever the line now holds in a printf, run it, and read it back.
    send("\x01printf '%s%s%s\\n' '@''@' '\x05' '@''@'\r")
    out = until(b'@@\r\n')
    s = out.decode('utf-8', 'replace')
    m = re.findall(r'(?:^|\n)\r?@@(.*?)@@\r\n', s)
    results.append(m[-1] if m else s[-300:])
os.kill(pid, 9)
print(json.dumps(results))
`;

describe('interactive shells, through a pty', () => {
  let dir;
  let file;
  const python = has('python3');
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-complete-pty-'));
    for (const f of ['deck.md', 'my deck.md', 'out.pdf', 'style.css', 'c:d.pdf']) fs.writeFileSync(path.join(dir, f), '');
    fs.mkdirSync(path.join(dir, 'sp dir'));
    fs.mkdirSync(path.join(dir, 'packages'));
    // HOME for the shells: a folder under ~/ must complete like any other.
    fs.mkdirSync(path.join(dir, 'home', 'talks', 'q3'), { recursive: true });
    file = (shell) => {
      const f = path.join(dir, `.feybon.${shell}`);
      fs.writeFileSync(f, C.script(shell));
      return f;
    };
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // [typed, the line after one Tab (or the lines any one of which is right)]. Trailing space and a folder's '/' are trimmed, since zsh
  // shows both as removable suffixes rather than putting them in the line.
  const CASES = [
    ['feybon --pale', 'feybon --palette'],
    ['feybon --palette=cuoio-d', 'feybon --palette=cuoio-dark'],
    ['feybon --size 16:', 'feybon --size 16:9'],
    ['feybon --output=ou', 'feybon --output=out.pdf'],
    ['feybon --css=st', 'feybon --css=style.css'],
    ['feybon --packages=sp', 'feybon --packages=sp\\ dir'],
    ['feybon my\\ d', 'feybon my\\ deck.md'],
    ['feybon my\\ deck.md out.pdf indaco-d', 'feybon my\\ deck.md out.pdf indaco-dark'],
    ['feybon "my deck.md" st', 'feybon "my deck.md" style.css'],
    ['feybon --overflow-marker=re', 'feybon --overflow-marker=reader'],
    ['feybon --disable-plugin mermaid,ma', 'feybon --disable-plugin mermaid,math'],
    ['feybon packages unt', 'feybon packages untrust'],
    // A folder named like the subcommand does not turn it into a path.
    ['feybon pack', 'feybon packages'],
    // An escaped ':' is part of the name, not a break. bash 5 keeps the escape, bash 3.2 and zsh
    // drop it; ':' is not special to the shell, so both name the same file.
    ['feybon deck.md c\\:d.p', ['feybon deck.md c\\:d.pdf', 'feybon deck.md c:d.pdf']],
    ['feybon ~/ta', 'feybon ~/talks'],
    ['feybon --packages ~/talks/q', 'feybon --packages ~/talks/q3'],
  ];

  /** Each line matches its case; a case with several right answers takes whichever came back. */
  function expectLines(got) {
    assert.deepEqual(got, CASES.map(([, want], i) => (Array.isArray(want) && want.includes(got[i]) ? got[i] : want)));
  }

  function drive(argv, setup, cases = CASES, marker = true) {
    const cfg = JSON.stringify({ argv, cwd: dir, setup, marker, budget: DRIVE_BUDGET_S, env: { HOME: path.join(dir, 'home') }, cases: cases.map(([typed]) => typed) });
    const r = spawnSync('python3', ['-c', PTY_DRIVER, cfg], { encoding: 'utf8', timeout: (DRIVE_BUDGET_S + 2) * 1000 });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return JSON.parse(r.stdout).map((line) => line.replace(/\s+$/, '').replace(/\/$/, ''));
  }

  for (const bin of shells('bash', 'COMPLETION_TEST_BASH')) {
    test(`bash (${bin}), interactive`, { skip: skipUnlessCI(!python, 'python3 is not installed') }, () => {
      const setup = [
        'set -o emacs',
        `source ${file('bash')}`,
        // A user's nounset must not cost them the line they typed.
        'set -u',
        `eval "$(declare -f _feybon_complete | sed '1s/_feybon_complete/_feybon_complete_inner/')"`,
        '_feybon_complete() { _feybon_complete_inner "$@"; local r=$?; printf TABDONE > /dev/tty; return $r; }',
      ];
      expectLines(drive([bin, '--norc', '--noprofile', '-i'], setup));
    });
  }
  test('failing arm: with no script loaded, the same Tab leaves the line as typed', { skip: skipUnlessCI(!has('bash') || !python, 'bash or python3 is not installed') }, () => {
    assert.deepEqual(drive(['bash', '--norc', '--noprofile', '-i'], ['complete -r feybon 2>/dev/null; :'], CASES.slice(0, 2), false), ['feybon --pale', 'feybon --palette=cuoio-d']);
  });
  for (const bin of shells('fish', 'COMPLETION_TEST_FISH')) {
    test(`fish (${bin}), interactive`, { skip: skipUnlessCI(!python, 'python3 is not installed') }, () => {
      expectLines(drive([bin, '--no-config', '-i'], [
        'function fish_prompt; printf "READY> "; end',
        `source ${file('fish')}`,
        'functions -c __feybon_complete __feybon_inner',
        'function __feybon_complete; __feybon_inner; printf TABDONE > /dev/tty; end',
      ]));
    });
  }
  // zsh under oh-my-zsh, the framework most zsh users run: its completion styles (case- and
  // hyphen-insensitive and substring matchers, menu select) and its own compinit. Opt-in, since
  // it needs a checkout: COMPLETION_TEST_OMZ=/path/to/ohmyzsh.
  const omz = process.env.COMPLETION_TEST_OMZ;
  // ci-skip: opt-in; no CI job sets COMPLETION_TEST_OMZ (an oh-my-zsh checkout), and the plain zsh test below runs in CI.
  test('zsh under oh-my-zsh, interactive', { skip: (!omz && 'set COMPLETION_TEST_OMZ to an oh-my-zsh checkout') || skipUnlessCI(!has('zsh'), 'zsh is not installed') || skipUnlessCI(!python, 'python3 is not installed') }, () => {
    const got = drive(['zsh', '-f', '-i'], [
      `export ZSH=${omz} ZSH_THEME= DISABLE_AUTO_UPDATE=true ZSH_COMPDUMP=${path.join(dir, '.zcompdump')}`,
      'plugins=(git)',
      'source $ZSH/oh-my-zsh.sh',
      'bindkey -e',
      `source ${file('zsh')}`,
      'setopt nounset',
      'functions[_feybon_inner]=$functions[_feybon]',
      '_feybon() { _feybon_inner "$@"; local r=$?; print -n TABDONE > /dev/tty; return r; }',
    ]);
    expectLines(got);
  });
  test('zsh, interactive', { skip: skipUnlessCI(!has('zsh') || !python, 'zsh or python3 is not installed') }, () => {
    const got = drive(['zsh', '-f', '-i'], [
      // zsh picks vi keys when $EDITOR or $VISUAL names vi (npm sets EDITOR); the driver uses emacs keys.
      'bindkey -e',
      'autoload -Uz compinit && compinit -u',
      `source ${file('zsh')}`,
      'setopt nounset',
      'functions[_feybon_inner]=$functions[_feybon]',
      '_feybon() { _feybon_inner "$@"; local r=$?; print -n TABDONE > /dev/tty; return r; }',
    ]);
    expectLines(got);
  });
});
