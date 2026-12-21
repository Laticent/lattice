/**
 * A title's runs and its text (lib/core/title-runs.mjs; engineering/decisions/2026-12-20-title-text-and-runs.md):
 * the marks it keeps and drops, `text` as the runs joined, Segno's inline pass as the oracle on every heading in the
 * repository and on seeded random titles, and a linear scan on hostile input, counted rather than timed (HARD RULE #32).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { charReads } = require('../../helpers/work-count.js');

const ROOT = path.join(__dirname, '..', '..', '..');
let kernel;
let oracle;
let slideTitle;
test.before(async () => {
  kernel = await import('../../../lib/core/title-runs.mjs');
  oracle = await import('./title-runs.oracle.mjs');
  slideTitle = await import('../../../lib/core/slide-title.mjs');
});

const runs = (s) => kernel.titleRuns(s);
/** Whether the kernel reads `s` as Segno does: the same runs, and the same bold and strikethrough pairs (`title-marks`). */
const agrees = (s) => {
  const f = kernel.titleForms(s);
  const p = oracle.segnoPairs(s);
  return JSON.stringify(f.runs) === JSON.stringify(oracle.segnoRuns(s)) && f.bold === p.bold && f.strike === p.strike;
};

/**
 * markdown-it's link-label lookahead leaves two caches set (its backtick cache and `skipHtmlSpecial`): with an unclosed
 * `[` ahead of a backtick or an unterminated `<!--`, `<?`, `<!X` or CDATA, it can read a later code span or comment as
 * text. The kernel does not copy that side effect (the decision note §3), so the oracle checks skip those titles.
 */
const lookaheadLeak = (s) => s.includes('[') && /<[!?]|`/.test(s);

test('the owner\'s example: italic words keep their mark', () => {
  assert.deepEqual(runs('Revenue grew; *costs* grew faster'), [{ t: 'Revenue grew; ' }, { t: 'costs', m: ['em'] }, { t: ' grew faster' }]);
});

test('marks kept: em, s, code, u, sup, sub, mark', () => {
  assert.deepEqual(runs('_a_ ~~b~~ `c` <u>d</u> e<sup>2</sup> H<sub>2</sub>O <mark>f</mark>'), [
    { t: 'a', m: ['em'] },
    { t: ' ' },
    { t: 'b', m: ['s'] },
    { t: ' ' },
    { t: 'c', m: ['code'] },
    { t: ' ' },
    { t: 'd', m: ['u'] },
    { t: ' e' },
    { t: '2', m: ['sup'] },
    { t: ' H' },
    { t: '2', m: ['sub'] },
    { t: 'O ' },
    { t: 'f', m: ['mark'] },
  ]);
});

test('bold is dropped and its words stay; bold italic keeps only the italic', () => {
  assert.deepEqual(runs('**Revenue** grew'), [{ t: 'Revenue grew' }]);
  assert.deepEqual(runs('__Revenue__ grew'), [{ t: 'Revenue grew' }]);
  assert.deepEqual(runs('***all***'), [{ t: 'all', m: ['em'] }]);
});

test('bold and strike report whether the source pairs `**`/`__` or `~~`, for the title-marks lint', () => {
  const pairs = (s) => {
    const f = kernel.titleForms(s);
    return [f.bold, f.strike];
  };
  assert.deepEqual(pairs('Revenue **grew**'), [true, false]);
  assert.deepEqual(pairs('Revenue __grew__'), [true, false]);
  assert.deepEqual(pairs('***both***'), [true, false]);
  assert.deepEqual(pairs('Churn ~~8%~~ 5%'), [false, true]);
  assert.deepEqual(pairs('**a** ~~b~~'), [true, true]);
  // Not a pair: in code, escaped, unclosed, a single tilde, or plain.
  for (const s of ['`**x**`', '\\*\\*x\\*\\*', '**open', 'a ~b~', '*italic*', 'Plain']) assert.deepEqual(pairs(s), [false, false], s);
});

test('marks nest, and a run lists them in a fixed order', () => {
  assert.deepEqual(runs('*a `b` ~~c~~*'), [{ t: 'a ', m: ['em'] }, { t: 'b', m: ['em', 'code'] }, { t: ' ', m: ['em'] }, { t: 'c', m: ['em', 's'] }]);
  assert.deepEqual(runs('<mark>*x*</mark>'), [{ t: 'x', m: ['em', 'mark'] }]);
});

test('any other tag is dropped and its words stay; a tag nested in itself closes once per open', () => {
  assert.deepEqual(runs('<span class="x">Revenue</span> <b>grew</b><br>fast'), [{ t: 'Revenue grew fast' }]);
  assert.deepEqual(runs('<u><u>a</u>b</u>c'), [{ t: 'ab', m: ['u'] }, { t: 'c' }]);
  assert.deepEqual(runs('<script>x</script>'), [{ t: 'x' }]);
});

test('u, sup, sub and mark come only from raw HTML: markdown has no syntax for them', () => {
  assert.deepEqual(runs('==a== ^b^ ~c~'), [{ t: '==a== ^b^ ~c~' }]);
});

test('a link keeps its words, an image gives its alt text plain, an autolink its address', () => {
  assert.deepEqual(runs('[Revenue *grew*](https://x.test) today'), [{ t: 'Revenue ' }, { t: 'grew', m: ['em'] }, { t: ' today' }]);
  assert.deepEqual(runs('![a *chart* `x`](c.png) here'), [{ t: 'a chart x here' }]);
  // Plain even inside a pair: a pair around the image marks the words beside it, never the alt text (markdown-it).
  assert.deepEqual(runs('*see ![a](b) here*'), [{ t: 'see ', m: ['em'] }, { t: 'a' }, { t: ' here', m: ['em'] }]);
  assert.deepEqual(runs('~~![chart](c.png)~~'), [{ t: 'chart' }]);
  assert.deepEqual(runs('see <https://x.test/a>'), [{ t: 'see https://x.test/a' }]);
  // A destination markdown-it refuses is not a link: its brackets stay as written.
  assert.deepEqual(runs('[a](javascript:alert)'), [{ t: '[a](javascript:alert)' }]);
});

test('a code span keeps what it holds: tags, stars, brackets and pipes', () => {
  assert.deepEqual(runs('The `<figure>` conversion'), [{ t: 'The ' }, { t: '<figure>', m: ['code'] }, { t: ' conversion' }]);
  assert.deepEqual(runs('`lib/<name>.js` and `**x**`'), [{ t: 'lib/<name>.js', m: ['code'] }, { t: ' and ' }, { t: '**x**', m: ['code'] }]);
  assert.deepEqual(runs('`--palette <path|name>`'), [{ t: '--palette <path|name>', m: ['code'] }]);
});

test('delimiters that never pair stay as text', () => {
  assert.deepEqual(runs('Split-* family'), [{ t: 'Split-* family' }]);
  assert.deepEqual(runs('Recommendation: **A, as a'), [{ t: 'Recommendation: **A, as a' }]);
  assert.deepEqual(runs('snake_case_name'), [{ t: 'snake_case_name' }]);
  assert.deepEqual(runs('a ~ b'), [{ t: 'a ~ b' }]);
});

test('escapes read as their character; a table pipe outside code reads as a space; whitespace collapses', () => {
  assert.deepEqual(runs('\\*not em\\* a | b'), [{ t: '*not em* a b' }]);
  assert.deepEqual(runs('  a \t  *b*   '), [{ t: 'a ' }, { t: 'b', m: ['em'] }]);
  assert.deepEqual(runs(''), []);
  assert.deepEqual(runs('**'), [{ t: '**' }]);
});

test('text is the runs joined, and a title with no syntax is one run read without the scan', () => {
  for (const s of ['Revenue grew 40%', 'a *b* `c` <u>d</u>', '**x**', '  ', 'α β | γ']) {
    const f = kernel.titleForms(s);
    assert.equal(f.text, f.runs.map((r) => r.t).join(''));
  }
  assert.deepEqual(runs('Revenue grew 40% | in Q3'), [{ t: 'Revenue grew 40% in Q3' }]);
});

test('runs are frozen and cached on the raw string', () => {
  const a = kernel.titleForms('Cached *title*');
  assert.equal(kernel.titleForms('Cached *title*'), a);
  assert.ok(Object.isFrozen(a.runs) && Object.isFrozen(a.runs[1]) && Object.isFrozen(a.runs[1].m));
});

test('slideTitles carries runs beside the plain text, for the slide and each pane', () => {
  const md = '## Revenue grew; *costs* grew faster\n\n<!-- @meta{pane=chart} -->\n\n### The *chart*\n\nx\n\n<!-- @meta{pane=chart, title=Plain ~~old~~} -->\n\ny\n';
  const t = slideTitle.slideTitles(md);
  assert.equal(t.title, 'Revenue grew; costs grew faster');
  assert.deepEqual(t.runs, [{ t: 'Revenue grew; ' }, { t: 'costs', m: ['em'] }, { t: ' grew faster' }]);
  assert.deepEqual(t.panes, ['The chart', 'Plain old']);
  assert.deepEqual(t.paneRuns, [[{ t: 'The ' }, { t: 'chart', m: ['em'] }], [{ t: 'Plain ' }, { t: 'old', m: ['s'] }]]);
  const none = slideTitle.slideTitles('just words');
  assert.equal(none.title, null);
  assert.equal(none.runs, null);
});

/** Every distinct ATX heading in the repository's tracked Markdown. */
function repoHeadings() {
  const files = execFileSync('git', ['ls-files', '*.md'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  const heads = new Set();
  for (const f of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    } catch {
      continue; // a file git lists but the checkout lacks (a sparse checkout)
    }
    for (const line of text.split('\n')) {
      const m = /^ {0,3}#{1,6} (.+)$/.exec(line);
      if (m) heads.add(m[1].replace(/ #+\s*$/, '').trim());
    }
  }
  return [...heads];
}

test('Segno is the oracle: the same runs on every heading in the repository', () => {
  const heads = repoHeadings();
  assert.ok(heads.length > 1000, `expected the repository's headings, found ${heads.length}`);
  const differ = heads.filter((h) => !lookaheadLeak(h) && !agrees(h));
  assert.deepEqual(differ.slice(0, 5), [], `${differ.length} heading(s) read differently from Segno`);
});

test('Segno is the oracle: the same runs on 50,000 seeded random titles built from inline syntax', () => {
  // Whole links and images too, so a pair can wrap one (the checker's second review found alt text took a pair's mark).
  const parts = ['![a](b)', '[a](b)', '*', '_', '~', '`', '<', '>', '[', ']', '(', ')', '!', '\\', 'a', 'b', ' ', '|', '<u>', '</u>', '<sup>', '</sup>', '<br>', 'http:', 'x@y.z', '"', 'é', '.', '-', '&amp;', '<!--', '-->', '<?', '?>', 'javascript:', '**', '~~', '__', '\n', '<mark>', '</mark>', '<a href="x">', '</a>', '<!x>', '😀', '<sub>', '</sub>', '\u00a0', ':'];
  let seed = 20261220;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed / 4294967296;
  };
  const differ = [];
  let checked = 0;
  // Draws until 50,000 titles outside the lookahead class are checked (seeded, so the same 50,000 every run).
  for (let n = 0; checked < 50000 && n < 120000; n++) {
    let s = '';
    const len = 1 + Math.floor(rnd() * 16);
    for (let k = 0; k < len; k++) s += parts[Math.floor(rnd() * parts.length)];
    if (lookaheadLeak(s)) continue;
    checked++;
    if (!agrees(s)) differ.push(s);
  }
  assert.equal(checked, 50000);
  assert.deepEqual(differ.slice(0, 5), [], `${differ.length} of ${checked} titles read differently from Segno`);
});

test('the scan is linear on hostile input: 10x the input costs about 10x the work', () => {
  const shapes = {
    stars: (n) => '*a '.repeat(n),
    unders: (n) => '_a '.repeat(n),
    ticks: (n) => '`a``'.repeat(n),
    unclosedTicks: (n) => `${'`'.repeat(n)}a`,
    // Runs of distinct lengths never close, so only markdown-it's backtick cache keeps each from rescanning the rest.
    distinctTicks: (n) => {
      let out = '';
      for (let k = 1; out.length < n; k++) out += `a${'`'.repeat(k)}`;
      return out;
    },
    brackets: (n) => '['.repeat(n),
    links: (n) => '[a]('.repeat(n),
    linkTitles: (n) => '[a](b ('.repeat(n),
    tags: (n) => '<a b="'.repeat(n),
    comments: (n) => '<!--'.repeat(n),
    processing: (n) => '<?'.repeat(n),
    mixed: (n) => '*_~`<[\\'.repeat(n),
    strongEm: (n) => '**a*'.repeat(n),
    // Brackets that never close over delimiters, and links under open brackets: a copy per bracket, or a walk over
    // every open bracket per link, made these quadratic (the checker's review of the first cut).
    bracketStars: (n) => '[*a '.repeat(n),
    openThenStars: (n) => `${'['.repeat(n)}${'*a '.repeat(n)}`,
    openThenLinks: (n) => `${'['.repeat(n)}${'[a](b)'.repeat(n)}`,
    nestedImages: (n) => `${'![a'.repeat(n)}${'](x)'.repeat(n)}`,
  };
  // A salt per call keeps each string out of the cache, so the scan runs.
  let salt = 0;
  // The helpers' reads and searches, plus the module's own count of its loop steps, tokens and delimiters: the second
  // sees the work no string search shows (test/helpers/work-count.js says what it cannot see).
  const cost = (s) => {
    const st = kernel.titleStats;
    const before = st.steps + st.tokens + st.delims;
    const c = charReads(() => kernel.titleRuns(`${s}${salt++}`));
    return { ...c, own: st.steps + st.tokens + st.delims - before };
  };
  const total = (c) => c.reads + c.scanned + c.own;
  for (const [name, shape] of Object.entries(shapes)) {
    const small = total(cost(shape(1000)));
    const big = total(cost(shape(10000)));
    assert.ok(big < small * 20, `${name}: 1k cost ${small}, 10k cost ${big} (ratio ${(big / small).toFixed(1)})`);
  }
});

test('a deep nest of brackets neither throws nor recurses', () => {
  assert.deepEqual(runs(`[${'*'.repeat(130000)}`), [{ t: `[${'*'.repeat(130000)}` }]);
});
