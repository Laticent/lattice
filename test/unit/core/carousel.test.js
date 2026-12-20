/**
 * Unit: lib/core/carousel.js — the read-across SPLIT move (the cover carousel family).
 *
 * Every read-across layout shares ONE accent cover→content finish (the split-panel
 * treatment set as the fidelity bar): compare-prose (cover-sides), split-panel
 * (feature-cover), list-tabular (cover-rows), decision (cover-decision), compare-code
 * (cover-code). Each strategy parses the REAL rendered DOM (driven against committed
 * fixtures so the parser can't drift from the engine) and re-emits role sections;
 * an unparseable shape returns null so the caller leaves it for the ring.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const katex = require('katex');
const { carouselize, readSubjects, readFeature, readRows, CAROUSEL_STRATEGIES, MEMBER_CLAIM_STRATEGIES } = require('../../../lib/core/carousel');
const { splitSections } = require('@laticent/ordito');
// The content-cell reader + depth-aware top-level walk the engine itself uses to place
// trailing material — the rule-6 gate below appends its sentinels at the SAME position
// rather than guessing one (HARD RULE #15).
const { extractStage } = require('../../../lib/core/below-note');
const { transformSection: journeyTransform } = require('../../../lib/plugins/chart-family/kinds/journey/journey.transform');
const { buildKanbanBoard } = require('../../../lib/plugins/chart-family/kinds/kanban/kanban.transform');
const { topLevelElements } = require('../../../lib/core/split-envelope');
// The engine's own beat ORDER — the sentinels below are assembled from it, not typed in an
// order someone remembered (HARD RULE #15).
const { BEATS, rendersBeat } = require('../../../lib/core/coda');

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/compare-prose.rendered.html'), 'utf8');
const [section] = splitSections(fixture).filter((p) => p.type === 'section');
const recipe = { strategy: 'cover-sides' };

const spFixture = fs.readFileSync(path.join(__dirname, 'fixtures/split-panel.rendered.html'), 'utf8');
const [spSection] = splitSections(spFixture).filter((p) => p.type === 'section');
const clsOf = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];

const ltFixture = fs.readFileSync(path.join(__dirname, 'fixtures/list-tabular.rendered.html'), 'utf8');
const [ltSection] = splitSections(ltFixture).filter((p) => p.type === 'section');

const dcFixture = fs.readFileSync(path.join(__dirname, 'fixtures/decision.rendered.html'), 'utf8');
const [dcSection] = splitSections(dcFixture).filter((p) => p.type === 'section');

const ccFixture = fs.readFileSync(path.join(__dirname, 'fixtures/compare-code.rendered.html'), 'utf8');
const [ccSection] = splitSections(ccFixture).filter((p) => p.type === 'section');

// split-compare is READ-ACROSS, so this is a committed RENDERED fixture rather than a
// hand-authored shape — the whole reason it needs a strategy is that its transform leaves no
// top-level list to slice, and only the real output shows that. Hand-authoring it would
// certify a shape the engine does not produce.
const scFixture = fs.readFileSync(path.join(__dirname, 'fixtures/split-compare.rendered.html'), 'utf8');
const [scSection] = splitSections(scFixture).filter((p) => p.type === 'section');

describe('core: carousel — readSubjects', () => {
  test('extracts exactly two label/body subjects from the real compare-prose DOM', () => {
    const subjects = readSubjects(section.inner);
    assert.equal(subjects.length, 2);
    assert.equal(subjects[0].label, 'Before Calibration');
    assert.equal(subjects[1].label, 'After Calibration');
    assert.match(subjects[0].body, /Equal weights/);
    assert.match(subjects[1].body, /historical accuracy/);
  });

  test('returns null when the slide is not a two-subject list', () => {
    assert.equal(readSubjects('<h2>x</h2><ul><li><strong>only one</strong><ul><li>b</li></ul></li></ul>'), null);
  });
});

describe('core: carousel — cover-sides (compare-prose, the fidelity finish)', () => {
  const parts = carouselize(section.openTag, section.inner, recipe);

  test('emits cover → one subject page each → the shared CLOSING page', () => {
    // The fourth page used to be this strategy's OWN `compare-split-verdict` frame, built from
    // the slide's trailing `.below-note`. That consumed the note, so a slide carrying a note AND
    // a key insight ended `… body(the verdict) · insight` — the two beats on separate pages,
    // which is the retired 2026-07-26 placement. The run closes on the kernel's one closing page
    // now (2026-09-01), and the note rides its coda cell.
    assert.equal(parts.length, 4);
    assert.match(clsOf(parts[0]), /compare-split-cover/);
    assert.match(clsOf(parts[1]), /compare-split-points/);
    assert.match(clsOf(parts[2]), /compare-split-points/);
    assert.match(clsOf(parts[3]), /lat-split-closing/);
    assert.match(parts[3], /\sdata-split-role="closing"/);
  });

  test('every frame carries the Form chrome (header + footer)', () => {
    for (const p of parts) {
      assert.match(p, /<header\b/);
      assert.match(p, /<footer\b/);
    }
  });

  test('the cover carries the comparison question on the accent field', () => {
    assert.match(parts[0], /split-feat-h">Scoring model: before and after the calibration loop</);
  });

  test('each subject page is one side: label + body in the shared point finish', () => {
    assert.match(parts[1], /split-pt-t">Before Calibration/);
    assert.match(parts[1], /split-pt-b">Equal weights/);
    assert.match(parts[2], /split-pt-t">After Calibration/);
  });

  test('NO editorial finish — drop-cap / kicker / pull-quote-cover are gone', () => {
    for (const p of parts) {
      assert.doesNotMatch(p, /split-art\b|split-kicker|split-cover-q|split-ord/);
    }
  });

  test('the synthesis line closes the run, in the closing page\'s coda cell', () => {
    // Its own `.below-note` wrapper, inside `.cell-coda` — which is where the hairline footnote
    // treatment attaches (lib/forms/cell/coda/coda.css). It used to be re-authored as a
    // `.split-pullq`, which meant compare-prose owned a second copy of "where trailing material
    // goes" (HARD RULE #1).
    assert.match(parts[3], /<div class="cell-coda"[^>]*>[\s\S]*below-note[\s\S]*The shift from equal to calibrated weights/);
  });

  test('only the cover keeps the engine id; continuations drop it (no duplicate ids)', () => {
    assert.match(parts[0], /\sid="/);
    for (const p of parts.slice(1)) assert.doesNotMatch(p, /\sid="/);
  });

  test('no synthesis → cover + subject pages only (no verdict frame)', () => {
    const noNote = section.inner.replace(/<div class="below-note">[\s\S]*?<\/div>/, '');
    const out = carouselize(section.openTag, noNote, recipe);
    assert.equal(out.length, 3);
    assert.equal(out.filter((p) => /compare-split-verdict/.test(p)).length, 0);
  });

  test('an absent / unknown recipe is a no-op (null → caller leaves it alone)', () => {
    assert.equal(carouselize(section.openTag, section.inner, null), null);
    assert.equal(carouselize(section.openTag, section.inner, { strategy: 'paginate-rows' }), null);
  });

  test('an unparseable section returns null (→ the ring, never a broken sequence)', () => {
    assert.equal(carouselize('<section class="compare-prose">', '<h2>no subjects here</h2>', recipe), null);
  });
});

describe('core: carousel — feature-cover (split-panel)', () => {
  const cvRecipe = { strategy: 'feature-cover', perPage: 2 };
  const clsOfSp = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];

  test('readFeature extracts watermark, eyebrow, heading, lede, and points from the real DOM', () => {
    const f = readFeature(spSection.inner);
    assert.equal(f.watermark, 'S');
    assert.equal(f.heading, 'Scoring Model Deep Dive');
    assert.match(f.eyebrow, /Section 01/);
    assert.match(f.lede, /most configurable component/);
    assert.equal(f.points.length, 3);
    assert.equal(f.points[0].title, 'Confidence');
    assert.doesNotMatch(f.points[0].body, /<\/?li/); // multi-bullet join is clean
  });

  test('emits a feature cover then the points paginated perPage at a time', () => {
    const parts = carouselize(spSection.openTag, spSection.inner, cvRecipe); // 3 points, perPage 2 → 1+1 pages? 2+1
    assert.equal(parts.length, 3); // cover + ceil(3/2)=2 point pages
    assert.match(clsOfSp(parts[0]), /split-panel-cover/);
    assert.match(clsOfSp(parts[1]), /split-panel-points/);
    assert.match(clsOfSp(parts[2]), /split-panel-points/);
  });

  test('the cover carries the feature; the watermark sits in a bleed container', () => {
    const [cover] = carouselize(spSection.openTag, spSection.inner, cvRecipe);
    assert.match(cover, /split-feat-h">Scoring Model Deep Dive</);
    assert.match(cover, /split-feat-bleed"[^>]*><div class="split-feat-wm">S</);
  });

  test('every point page repeats the feature heading as a running header', () => {
    const parts = carouselize(spSection.openTag, spSection.inner, cvRecipe);
    for (const p of parts.slice(1)) assert.match(p, /split-runhead">Scoring Model Deep Dive</);
  });

  test('only the cover keeps the engine id; point pages drop it', () => {
    const parts = carouselize(spSection.openTag, spSection.inner, cvRecipe);
    assert.match(parts[0], /\sid="/);
    for (const p of parts.slice(1)) assert.doesNotMatch(p, /\sid="/);
  });

  test('default variant: eyebrow (span.panel-eyebrow) + lede (panel-LEFT <p>) survive on the cover', () => {
    // The default/metric/steps variants render the eyebrow as <span class="panel-eyebrow">
    // and move the lede <p> into panel-left — not the <code>/right-panel shape of watermark.
    const inner =
      '<div class="panel-left"><span class="panel-eyebrow">Q2 board review</span><h2>Renewals held.</h2><p>The quarter closed on plan.</p></div>' +
      '<div class="panel-right"><ul><li><span class="lat-label">One</span><ul><li>Body one.</li></ul></li><li><span class="lat-label">Two</span><ul><li>Body two.</li></ul></li></ul></div>';
    const f = readFeature(inner);
    assert.equal(f.eyebrow, 'Q2 board review');
    assert.equal(f.lede, 'The quarter closed on plan.');
    assert.equal(f.heading, 'Renewals held.');
    const [cover] = carouselize('<section data-lattice-slide="1" class="split-panel form">', inner, cvRecipe);
    assert.match(cover, /split-feat-eye">Q2 board review</);
    assert.match(cover, /split-feat-lede">The quarter closed on plan.</);
  });

  test('a point title with its own bold run emits BALANCED markup (followup 2953-p2)', () => {
    // split-panel's transform wraps each label in the engine's label, so `- **6** again` arrives
    // with the author's bold inside it. A lazy regex once read the title as `<strong>6`, and the
    // unclosed <strong> swallowed every later slide in the browser.
    const inner =
      '<div class="panel-left"><h2>Three groups.</h2></div>' +
      '<div class="panel-right"><ul><li><span class="lat-label"><strong>15</strong> first</span><ul><li><strong>Stable</strong></li><li>Body one.</li></ul></li>' +
      '<li><span class="lat-label"><strong>6</strong> again</span><ul><li><strong>Themeable</strong></li><li>Body two.</li></ul></li></ul></div>';
    const f = readFeature(inner);
    assert.equal(f.points[1].title, '<strong>6</strong> again');
    const parts = carouselize('<section data-lattice-slide="1" class="split-panel form">', inner, cvRecipe);
    for (const p of parts) {
      const opens = (p.match(/<strong\b/g) || []).length;
      const closes = (p.match(/<\/strong>/g) || []).length;
      assert.equal(opens, closes, `unbalanced <strong> in ${p}`);
    }
    assert.match(parts.join(''), /split-pt-t"><strong>6<\/strong> again<\/span>/);
  });

  test('no points (or no panel-right) → null, left for the ring', () => {
    assert.equal(carouselize('<section class="split-panel">', '<div class="panel-left"><h2>x</h2></div>', cvRecipe), null);
  });

  test('the editorial recipe does not match a split-panel section (strategy-gated)', () => {
    assert.equal(carouselize(spSection.openTag, spSection.inner, { strategy: 'editorial' }), null);
  });
});

describe('core: carousel — cover-rows (list-tabular)', () => {
  const cvRecipe = { strategy: 'cover-rows', perPage: 1 };
  const clsOfLt = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];

  test('readRows reads the leading-text label and the nested body of each row', () => {
    const rows = readRows(ltSection.inner);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].title, 'Confidence');
    assert.match(rows[0].body, /Independent corroborating sources/);
    assert.match(rows[0].body, /enterprise counts as one/); // both nested bullets joined
    assert.doesNotMatch(rows[0].body, /<\/?li/);
  });

  // ── A ROW WITH NO CLAUSE IS STILL A ROW ────────────────────────────────────────────────
  //
  // `readRows` required a nested body (`.filter(r => r.title && r.body)`), so a FLAT register —
  // `1. Coverage \`98.4% of policies\``, chip and no clause — yielded zero rows and the strategy
  // declined. Measured on `list-tabular`'s own gallery at portrait: 5 of its 14 variants
  // (metric, register, metric+solid, register+outline, fit-meta) never split at all, while
  // their nested-clause siblings did. The MIXED case is the sharper one, and it is arm 2: the
  // flat rows were dropped from the member set while the strategy still succeeded on the rest,
  // so the page count was right and the content was not.
  test('a flat row — chip, no nested clause — is a member', () => {
    const flat = (t) => `<li>${t}</li>`;
    const inner = `<div class="cell-stage"><ol>${flat('Coverage <code>98.4%</code>')}${flat('Backlog <code>31 open</code>')}${flat('Cadence <code>fortnightly</code>')}</ol></div>`;
    const rows = readRows(inner);
    assert.equal(rows.length, 3, 'a bodyless row was dropped from the member set');
    assert.equal(rows[0].body, null);
  });

  test('a MIXED list keeps its flat rows beside its nested ones', () => {
    const inner = '<div class="cell-stage"><ol>'
      + '<li>Coverage <code>98.4%</code></li>'
      + '<li>Backlog<ul><li>Thirty-one findings are open.</li></ul></li>'
      + '<li>Cadence <code>fortnightly</code></li>'
      + '</ol></div>';
    const rows = readRows(inner);
    assert.equal(rows.length, 3, 'the flat rows were silently dropped beside the nested one');
    assert.deepEqual(rows.map((r) => Boolean(r.body)), [false, true, false]);
  });

  // The title used to be flattened with `.replace(/<[^>]+>/g, '')`, which threw away the
  // `<code>` chip that IS the register's second column: a `def` row authored `1. Label \`Term\``
  // reached its split page as the bare word "Label". The body span never flattened, so one
  // member's two halves were held to different standards.
  test("the title keeps its inline markup — the chip is the register's second column", () => {
    const rows = readRows('<div class="cell-stage"><ol><li>Label <code>Term</code><ul><li>One clause.</li></ul></li></ol></div>');
    assert.match(rows[0].title, /<code>Term<\/code>/, 'the chip was flattened out of the title');
  });

  // …AND A LOOSE LIST'S `<p>` WRAPPER IS NOT INLINE MARKUP. Blank lines between items is
  // ordinary authoring, and markdown-it then wraps each item's content in `<p>`. Title and body
  // both land inside a `<span>` (`.split-pt-t`, `.split-pt-b` / `.split-pt-line`), where a
  // block-level `<p>` computes `display: block` and breaks the line the span exists to hold
  // together.
  //
  // THIS COMMENT USED TO SAY the browser closes the span and reparents the paragraph. It does
  // not — measured in real Chromium, the `<p>` stays inside the span and the label stays in its
  // row. The markup is invalid per spec (a `<p>` is not phrasing content) and Chromium's parser
  // does not act on it here. The layout reason above is the whole reason. Found by the
  // HARD RULE #25 checker, which also found that the first fix did the TITLE only.
  test('a LOOSE list drops the <p> wrapper from BOTH halves of a member', () => {
    const rows = readRows('<div class="cell-stage"><ol>'
      + '<li><p>Label <code>Term</code></p><ul><li><p>One clause.</p></li></ul></li>'
      + '<li><p>Second <em>row</em></p></li>'
      + '</ol></div>');
    assert.equal(rows.length, 2);
    for (const r of rows) assert.doesNotMatch(r.title, /<\/?p\b/, `a <p> reached the title: ${r.title}`);
    assert.match(rows[0].title, /<code>Term<\/code>/, 'unwrapping the <p> also stripped the chip');
    assert.match(rows[1].title, /<em>row<\/em>/, 'unwrapping the <p> also stripped the emphasis');
    assert.doesNotMatch(rows[0].body, /<\/?p\b/, `a <p> reached the body: ${rows[0].body}`);
  });

  // A MULTI-bullet body is the shape that actually ships loose, and each line is its own span.
  test('a loose MULTI-bullet body unwraps every line, not just the first', () => {
    const rows = readRows('<div class="cell-stage"><ol><li><p>Coverage</p><ul>'
      + '<li><p>What it <strong>measures</strong>.</p></li>'
      + '<li><p>How it scores.</p></li>'
      + '</ul></li></ol></div>');
    assert.doesNotMatch(rows[0].body, /<\/?p\b/, `a <p> reached the body: ${rows[0].body}`);
    assert.equal((rows[0].body.match(/split-pt-line/g) || []).length, 2, 'the two lines were fused');
    assert.match(rows[0].body, /<strong>measures<\/strong>/, 'unwrapping stripped the inline markup');
  });

  // A title that holds TWO paragraphs is not a wrapper to unwrap — it is a title with a
  // paragraph in it, and flattening the pair would silently join two blocks into one line.
  // The unwrap fires only on a single paragraph that spans the whole title.
  test('a title holding two paragraphs is left alone', () => {
    const rows = readRows('<div class="cell-stage"><ol><li><p>One</p><p>Two</p></li></ol></div>');
    assert.match(rows[0].title, /<p>One<\/p><p>Two<\/p>/);
  });

  // `<pre>` IS NOT A SECOND `<p>`. The "only one paragraph" test was `indexOf('<p', 1)`, a
  // SUBSTRING search, so `<pre>`, `<picture>` and `<param>` all read as a second paragraph and
  // the wrapper was silently left on. A fenced sample inside a list item is authorable.
  test('a title containing <pre> still unwraps its lone <p>', () => {
    const rows = readRows('<div class="cell-stage"><ol><li><p>Label <pre>z</pre></p></li></ol></div>');
    assert.doesNotMatch(rows[0].title, /^<p\b/, `the <p> wrapper survived: ${rows[0].title}`);
    assert.match(rows[0].title, /<pre>z<\/pre>/, 'unwrapping ate the sample');
  });

  // AN EMPTY WRAPPER IS LEFT ALONE, because peeling it turns a member that SURVIVED into one
  // that is dropped: `readPoints` and `readSubjects` filter on `title && body`, and `''` is
  // falsy. Conservation beats tidiness.
  test('an empty <p> body is not peeled into nothing', () => {
    const rows = readRows('<div class="cell-stage"><ol>'
      + '<li>Label<ul><li><p></p></li></ul></li>'
      + '</ol></div>');
    assert.equal(rows.length, 1, 'the member was dropped');
    assert.ok(rows[0].body, `the body was peeled away: ${JSON.stringify(rows[0].body)}`);
  });

  // A bodyless member must not print the string "null" where its body span would go.
  test('a bodyless member renders without a body span', () => {
    const inner = '<div class="cell-masthead"><div class="masthead-lede"><h2>The register.</h2></div></div>'
      + '<div class="cell-stage"><ol><li>Coverage <code>98.4%</code></li><li>Backlog <code>31</code></li></ol></div>';
    const parts = carouselize(ltSection.openTag, inner, cvRecipe);
    assert.ok(parts, 'the strategy declined a flat register');
    const body = parts.slice(1).join('');
    assert.doesNotMatch(body, /null/, 'a null body was interpolated onto the page');
    assert.doesNotMatch(body, /split-pt-b/, 'an empty body span was emitted');
    assert.match(body, /split-pt-t/);
  });

  test('emits a title cover then the rows windowed perPage at a time', () => {
    const parts = carouselize(ltSection.openTag, ltSection.inner, cvRecipe); // 2 rows, perPage 1 → 2 pages
    assert.equal(parts.length, 3); // cover + 2 row pages
    assert.match(clsOfLt(parts[0]), /list-tabular-cover/);
    assert.match(clsOfLt(parts[1]), /list-tabular-points/);
    assert.match(clsOfLt(parts[2]), /list-tabular-points/);
  });

  test('the cover carries the table title (no watermark — a table has none)', () => {
    const [cover] = carouselize(ltSection.openTag, ltSection.inner, cvRecipe);
    assert.match(cover, /split-feat-h">The six signal dimensions/);
    assert.doesNotMatch(cover, /split-feat-wm/);
  });

  test('shares the split-panel row finish (running header + split-pt classes)', () => {
    const parts = carouselize(ltSection.openTag, ltSection.inner, cvRecipe);
    assert.match(parts[1], /split-runhead">The six signal dimensions/);
    assert.match(parts[1], /split-pt-t">Confidence/);
  });

  test('only the cover keeps the engine id; row pages drop it', () => {
    const parts = carouselize(ltSection.openTag, ltSection.inner, cvRecipe);
    assert.match(parts[0], /\sid="/);
    for (const p of parts.slice(1)) assert.doesNotMatch(p, /\sid="/);
  });

  test('no rows or no heading → null, left for the ring', () => {
    assert.equal(carouselize('<section class="list-tabular">', '<h2>only a title</h2>', cvRecipe), null);
  });
});

describe('core: carousel — cover-decision (decision)', () => {
  const r = { strategy: 'cover-decision', perPage: 1 };
  const cls = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  const parts = carouselize(dcSection.openTag, dcSection.inner, r);

  test('the verdict heading is the cover; justifications window beneath', () => {
    assert.ok(parts.length >= 2);
    assert.match(cls(parts[0]), /decision-cover/);
    for (const p of parts.slice(1)) assert.match(cls(p), /decision-points/);
    assert.match(parts[0], /split-feat-h">We are building, not buying</);
    assert.match(parts[1], /split-pt-t">Build/);
  });

  test('only the cover keeps the engine id', () => {
    assert.match(parts[0], /\sid="/);
    for (const p of parts.slice(1)) assert.doesNotMatch(p, /\sid="/);
  });

  test('no justification list → null (left for the ring)', () => {
    assert.equal(carouselize('<section class="decision">', '<h2>verdict only</h2>', r), null);
  });
});

describe('core: carousel — cover-code (compare-code)', () => {
  const r = { strategy: 'cover-code' };
  const cls = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  const parts = carouselize(ccSection.openTag, ccSection.inner, r);

  test('emits a title cover then one code block per page (full width)', () => {
    assert.equal(parts.length, 3); // cover + 2 blocks
    assert.match(cls(parts[0]), /compare-code-cover/);
    assert.match(cls(parts[1]), /compare-code-block/);
    assert.match(cls(parts[2]), /compare-code-block/);
  });

  test('each block page carries its label as a running header and the <pre> verbatim', () => {
    assert.match(parts[1], /split-runhead">Before · The Spreadsheet/);
    assert.match(parts[1], /<pre>[\s\S]*<\/pre>/);
    assert.match(parts[2], /split-runhead">After · The Framework/);
  });

  test('fewer than two code blocks → null (left for the ring)', () => {
    assert.equal(carouselize('<section class="compare-code">', '<h2>t</h2><div class="code-cols"><div class="code-col"><pre>x</pre></div></div>', r), null);
  });
});

describe('core: carousel — cover-paginate (dense lists / legal batch)', () => {
  const cls = (sec) => (sec.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  // A statute-stack-shaped section: heading + a leading <code> eyebrow + a native item list.
  const openTag = '<section data-lattice-slide="1" id="s1" class="statute-stack form">';
  const item = (label) => `<li><strong>${label}</strong><ul><li><code>cite</code></li><li>obligation prose</li></ul></li>`;
  // The eyebrow renders BEFORE the title and the subtitle immediately AFTER it — the
  // shape masthead-lift builds (lib/forms/cell/masthead/masthead.transform.js), which is
  // what the shared cover reader keys on. (The old fixture put the eyebrow after the
  // heading, where a real render puts the SUBTITLE; the cover grabbed the first <code>
  // anywhere and so mislabeled a subtitle as the mono-caps kicker.)
  const inner = `<header>H</header><p><code>Scope eyebrow</code></p><h2>Heading</h2><p><code>Seven jurisdictions</code></p><ul>${item('A')}${item('B')}${item('C')}${item('D')}</ul><footer>F</footer>`;
  const recipe = { strategy: 'cover-paginate', axis: 'item', perPage: 2, intro: 'Item by item' };

  test('emits an accent cover then the layout\'s OWN native pages (never flattened)', () => {
    const parts = carouselize(openTag, inner, recipe);
    assert.equal(parts.length, 3); // cover + [2,2]
    assert.match(cls(parts[0]), /lat-split-cover/);
    // body pages keep the NATIVE class + the re-split guard marker, and the native <ul>
    assert.match(cls(parts[1]), /statute-stack/);
    assert.match(cls(parts[1]), /lat-split-native/);
    assert.match(parts[1], /<strong>A<\/strong>/);
    assert.match(parts[2], /<strong>C<\/strong>/);
  });

  test('the cover carries the whole masthead — eyebrow · title · subtitle — and the lead-in', () => {
    const [cover] = carouselize(openTag, inner, recipe);
    assert.match(cover, /split-feat-h">Heading/);
    assert.match(cover, /split-feat-eye">Scope eyebrow/);
    assert.match(cover, /split-feat-sub">Seven jurisdictions/); // §0a: subtitle rides the cover
    assert.match(cover, /split-cover-lead">Item by item/);
  });

  test('only the cover keeps the engine id — body pages never duplicate it', () => {
    const parts = carouselize(openTag, inner, recipe);
    assert.equal(parts[0].match(/\sid="s1"/) ? 1 : 0, 1);
    assert.equal(parts.filter((p) => /\sid="s1"/.test(p)).length, 1);
  });

  test('the measured ratio cuts denser than perPage, never looser', () => {
    // ratio 3 over 4 items → floor(4/3*0.82)=1 per page → cover + 4 pages
    const parts = carouselize(openTag, inner, recipe, 3);
    assert.equal(parts.length, 5);
  });

  test('a single member (can\'t split) → null, left for the ring', () => {
    const one = `<header>H</header><h2>Heading</h2><ul>${item('Solo')}</ul><footer>F</footer>`;
    assert.equal(carouselize(openTag, one, recipe), null);
  });
});

describe('core: carousel — cover-cards (table portrait RESHAPE)', () => {
  // The engine renders table as <h2> + a <table> (thead/tbody). In a portrait box the
  // table can't paginate out of horizontal overflow, so cover-cards TRANSPOSES each row to a
  // card (column headers → field labels) and cover-paginates the cards.
  const ctTag = '<section id="s1" class="content table form" data-lattice-slide="1">';
  const ctInner =
    '<header>H</header>' +
    '<h2>Build versus buy versus delay.</h2>' +
    '<table><thead><tr><th></th><th>Build</th><th>Buy</th><th>Delay</th></tr></thead>' +
    '<tbody>' +
    '<tr><td>Up-front cost</td><td>$1.2M</td><td>$400k</td><td>$0</td></tr>' +
    '<tr><td>Time to value</td><td>9 months</td><td>6 weeks</td><td>None</td></tr>' +
    '<tr><td>Switching risk</td><td>Low</td><td>High</td><td>Rising</td></tr>' +
    '<tr><td>Fit to need</td><td>Exact</td><td>Approximate</td><td>Unknown</td></tr>' +
    '</tbody></table>' +
    '<footer>F</footer>';
  const ctRecipe = { strategy: 'cover-cards', axis: 'row', perPage: 2, intro: 'The full comparison' };
  const parts = carouselize(ctTag, ctInner, ctRecipe, 2, 'table');

  test('emits an accent cover → card pages (perPage groups the rows)', () => {
    assert.equal(parts.length, 3); // 4 rows, perPage 2 → cover + 2 card pages
    assert.match(parts[0], /lat-split-cover/);
    assert.ok(parts.slice(1).every((p) => /lat-split-cards/.test(p)));
  });

  test('the cover carries the table tell marker + heading + intro lead', () => {
    assert.match(parts[0], /split-cover-table/);
    assert.match(parts[0], /split-feat-h">Build versus buy versus delay\./);
    assert.match(parts[0], /split-cover-lead">The full comparison/);
  });

  test('each ROW becomes a card: first cell is the title, columns are labeled fields', () => {
    assert.match(parts[1], /ct-card-title">Up-front cost</);
    assert.match(parts[1], /<dt>Build<\/dt><dd>\$1\.2M<\/dd>/);
    assert.match(parts[1], /<dt>Buy<\/dt><dd>\$400k<\/dd>/);
    assert.match(parts[1], /<dt>Delay<\/dt><dd>\$0<\/dd>/);
  });

  test('no datum is dropped — every cell survives the transpose (axiom 4)', () => {
    const all = parts.join('');
    for (const v of ['$1.2M', '$400k', '$0', '9 months', '6 weeks', 'Rising', 'Approximate', 'Unknown']) {
      assert.ok(all.includes(v), `transpose dropped ${v}`);
    }
  });

  test('only the cover keeps the engine id; card pages drop it (no duplicate ids)', () => {
    assert.equal(parts.filter((p) => /\sid="s1"/.test(p)).length, 1);
    assert.match(parts[0], /\sid="s1"/);
  });

  test('every frame carries the Form chrome (header + footer)', () => {
    assert.ok(parts.every((p) => /<header>H<\/header>/.test(p) && /<footer>F<\/footer>/.test(p)));
  });

  test('a table with <2 rows → null, left for the ring', () => {
    const one = '<h2>X</h2><table><thead><tr><th></th><th>A</th></tr></thead><tbody><tr><td>r</td><td>v</td></tr></tbody></table>';
    assert.equal(carouselize(ctTag, one, ctRecipe, 2, 'table'), null);
  });

  // A trailing key-insight / below-note used to vanish entirely: cover-cards built its
  // pages from the parsed <table> alone, so anything after </table> in the source never
  // reached ANY emitted page (found on a real render — both a blockquote and a note
  // disappeared). `coverCardsSections` now runs the SAME `splitRegions` extraction
  // `splitEnvelope` uses, so this shape gets the identical envelope treatment.
  const ctWithTrailing = ctInner.replace(
    '</table>',
    '</table><blockquote><p>Build only wins if we actually staff it.</p></blockquote>' +
      '<div class="below-note"><p>Source: procurement review.</p></div>',
  );
  const trailingParts = carouselize(ctTag, ctWithTrailing, ctRecipe, 2, 'table');

  // `cover-cards` re-authors its own body from a transposed table, so it never goes through
  // `splitEnvelope` — which is why it kept the retired 2026-07-26 placement (note on the last
  // card page, insight on a page of its own) for one change longer than every other path. It
  // now calls the SAME `closingPage` builder (HARD RULE #1).
  test('the note and the key insight close the run TOGETHER, on one page', () => {
    assert.equal(trailingParts.length, 4); // cover + 2 card pages + closing
    const closing = trailingParts.at(-1);
    assert.match(closing, /lat-split-closing/);
    assert.match(closing, /Build only wins if we actually staff it\./);
    assert.match(closing, /Source: procurement review\./);
    // Neither beat may appear on a card page.
    assert.ok(trailingParts.slice(1, -1).every((p) => !p.includes('Build only wins')));
    assert.ok(trailingParts.slice(1, -1).every((p) => !p.includes('procurement review')));
    // …and the note is at full size, not the compact step it took while sharing a page.
    assert.ok(!trailingParts.some((p) => /lat-split-note/.test(p)));
  });

  // The density figure is a CEILING, so chunking `i += per` by it left a runt last page —
  // 4 three-field rows at cap 3 came out 3+1, the same "jarring uneven slides" §0b rejects
  // and that `balancedPerPage` fixes on the plain + cover-paginate paths. The suite's other
  // cover-cards cases use perPage 2, where balanced and greedy agree (2+2), which is why
  // this escaped: it needs a cap that does NOT divide the row count evenly. Caught by
  // looking at the re-rendered demo deck.
  test('card pages are BALANCED against the density ceiling, not greedily chunked (no runt page)', () => {
    const per3 = { ...ctRecipe, perPage: 3 };
    const parts3 = carouselize(ctTag, ctInner, per3, 2, 'table');
    const cardPages = parts3.slice(1);
    assert.equal(cardPages.length, 2, '4 rows at a ceiling of 3 → 2 balanced pages, not 3+1');
    const counts = cardPages.map((p) => (p.match(/class="ct-card"/g) || []).length);
    assert.deepEqual(counts, [2, 2], `expected an even 2+2 cut, got ${counts.join('+')}`);
    // …and the ceiling is still respected — balancing never grows a page past the density cap.
    assert.ok(Math.max(...counts) <= 3, 'a balanced page must not exceed the density ceiling');
  });

  test('a note with NO insight still earns the closing page — trailing material is trailing material', () => {
    const noteOnly = ctInner.replace('</table>', '</table><div class="below-note"><p>Source only.</p></div>');
    const parts2 = carouselize(ctTag, noteOnly, ctRecipe, 2, 'table');
    assert.equal(parts2.length, 4); // cover + 2 card pages + closing
    assert.match(parts2.at(-1), /lat-split-closing/);
    assert.match(parts2.at(-1), /Source only\./);
    assert.ok(!parts2.slice(1, -1).some((p) => p.includes('Source only')));
  });
});

describe('core: carousel — redline-blocks (redline portrait SPLIT)', () => {
  // When a collapsed redline still overflows, each block gets its own slide: OLD on one, NEW
  // (with the note riding) on the next, heading + citation repeated, OLD/NEW identity on
  // explicit rl-old/rl-new classes.
  const rlTag = '<section id="r1" class="redline split" data-orientation="portrait" data-lattice-slide="2">';
  const rlInner =
    '<header>H</header>' +
    '<h2>SB-362 rewrote the rule.</h2>' +
    '<p><code>Cal. Civ. Code §1798.135</code></p>' +
    '<blockquote><p>Provide two or more methods to opt out of the sale.</p></blockquote>' +
    '<blockquote><p>Provide at least one method, including a homepage link.</p></blockquote>' +
    '<ul><li><strong>Why this matters.</strong> One duty now.</li></ul>' +
    '<footer>F</footer>';
  const rlRecipe = { strategy: 'redline-blocks' };
  const parts = carouselize(rlTag, rlInner, rlRecipe);
  // THE RUN OPENS ON A COVER (owner's call, 2026-09-13). `redline`'s two pages are the same
  // clause before and after, so the masthead belongs on a page of its own rather than being
  // met already inside the "before" page.
  const blocks = parts.slice(1);

  test('the run opens on the shared accent cover', () => {
    assert.match(parts[0], /data-split-role="cover"/);
    assert.match(parts[0], /split-feat-h">SB-362 rewrote the rule\./);
    assert.doesNotMatch(parts[0], /rl-old|rl-new/);
  });

  test('OLD → its own slide, NEW (+ note) → the next', () => {
    assert.equal(blocks.length, 2);
    assert.match(blocks[0], /blockquote class="rl-old"/);
    assert.match(blocks[0], /two or more methods/);
    assert.doesNotMatch(blocks[0], /<ul\b/); // the note rides NEW, not OLD
    assert.match(blocks[1], /blockquote class="rl-new"/);
    assert.match(blocks[1], /at least one method/);
    assert.match(blocks[1], /Why this matters/); // note rides the NEW slide
  });

  test('the heading + citation repeat on both slides; the 2nd is marked (cont.)', () => {
    assert.ok(blocks.every((p) => /SB-362 rewrote the rule\./.test(p) && /Cal\. Civ\. Code/.test(p)));
    assert.match(blocks[1], /lat-cont/);
  });

  test('exactly one page keeps the engine id; the wide variant class is dropped', () => {
    assert.equal(parts.filter((p) => /\sid="r1"/.test(p)).length, 1);
    assert.match(parts[0], /\sid="r1"/, 'the cover should hold the id it took from the source');
    const tokens = (p) => p.match(/class="([^"]*)"/)[1].split(/\s+/);
    assert.ok(blocks.every((p) => !tokens(p).includes('split') && tokens(p).includes('redline')));
    assert.ok(blocks.every((p) => tokens(p).includes('lat-split-native')));
  });

  test('every frame carries the Form chrome (header + footer)', () => {
    assert.ok(blocks.every((p) => /<header>H<\/header>/.test(p) && /<footer>F<\/footer>/.test(p)));
    assert.match(parts[0], /<header>H<\/header>/);
  });

  test('a single-passage redline (1 blockquote) → null, left for the ring', () => {
    const one = '<h2>X</h2><p><code>cite</code></p><blockquote><p>one passage</p></blockquote>';
    assert.equal(carouselize(rlTag, one, rlRecipe), null);
  });

  test('a THIRD blockquote is redline\'s own passage, not a beat — it rides page 2, printed ONCE', () => {
    // FM-2 by another route, and the one the rule-6 conservation gate structurally cannot see:
    // a third top-level blockquote was in neither drop-set, so it survived on BOTH pages, and
    // the hoist's containment check then found its text already emitted and stood down. The
    // result was two body pages each carrying the takeaway, and no closing page at all.
    const withInsight = rlInner.replace(
      '<footer>F</footer>',
      '<blockquote><p>One duty is cheaper to audit than two.</p></blockquote><footer>F</footer>',
    );
    const out = carouselize(rlTag, withInsight, rlRecipe);
    const copies = out.join('').split('One duty is cheaper to audit').length - 1;
    assert.equal(copies, 1, 'the extra blockquote appears exactly once across the run');
    // IT DOES NOT GET A CLOSING PAGE, and that changed on 2026-09-02 for a reason worth keeping.
    // `redline` declares `coda.claims: ["blockquote"]` — it renders blockquotes as its OWN
    // passages, which is why the coda harvest steps over them and why an author's `> …` on a
    // redline slide is a passage rather than a KEY INSIGHT panel. Promoting a third one to a
    // closing page invented a beat the unsplit slide never had, and the same shape-only
    // classification was simultaneously moving BOTH passages off their pages when the optional
    // why-list was absent. It rides the last body page instead: present, once, in its own
    // component's treatment.
    assert.equal(out.filter((p) => /\sdata-split-role="closing"/.test(p)).length, 0,
      'a claimed blockquote must not be promoted to a closing page');
    assert.match(out.at(-1), /One duty is cheaper to audit/);
    // …and the two passages are still where they belong, after the run's cover.
    assert.match(out[1], /blockquote class="rl-old"/);
    assert.match(out[2], /blockquote class="rl-new"/);
  });

  test('a NON-trailing third blockquote rides the last body page — never dropped', () => {
    // The first fix for the duplication above cut every extra blockquote from both pages and
    // relied on the conservation hoist to rescue it. The hoist only sees a CONTIGUOUS TRAILING
    // run, so a third blockquote followed by the why-list was rescued by nothing and landed on
    // NO page — trading a visible duplication for a silent drop, which is strictly worse. Only
    // what the hoist will actually rescue may be cut from both pages.
    const stranded = rlInner.replace(
      '<ul><li><strong>Why this matters.</strong>',
      '<blockquote><p>One duty is cheaper to audit than two.</p></blockquote><ul><li><strong>Why this matters.</strong>',
    );
    const out = carouselize(rlTag, stranded, rlRecipe);
    const joined = out.join('');
    assert.equal(joined.split('One duty is cheaper to audit').length - 1, 1, 'exactly one copy — not two, not zero');
    assert.match(out.at(-1), /One duty is cheaper to audit/, 'it rides the LAST body page');
    // Neither passage nor the why-list is disturbed by carrying it.
    assert.equal(joined.split('two or more methods').length - 1, 1);
    assert.equal(joined.split('at least one method').length - 1, 1);
    assert.equal(joined.split('One duty now').length - 1, 1);
  });
});

describe('core: carousel — kanban-lanes (kanban portrait, one lane per slide)', () => {
  // The chart family renders kanban as chart-header → chart-body → .kanban-board with one
  // .kanban-column per lane. In portrait each lane gets its own slide: the board re-emits
  // holding a single column, the chart-header repeats.
  const kbTag = '<section id="k1" class="kanban" data-lattice-slide="2">';
  const col = (name, ...cards) =>
    `<div class="kanban-column"><div class="kanban-column-header">${name}</div>` +
    `<div class="kanban-cards">${cards.map((c) => `<div class="kanban-card"><div class="kanban-card-title">${c}</div></div>`).join('')}</div></div>`;
  const kbInner =
    '<div class="chart-header"><p class="chart-eyebrow"><code>Sprint 14</code></p><h2>Where work stands.</h2></div>' +
    '<div class="chart-body"><div class="kanban-board">' +
    col('Backlog', 'A', 'B') + col('In progress', 'C') + col('Done', 'D', 'E') +
    '</div></div>' +
    '<footer>F</footer>';
  const parts = carouselize(kbTag, kbInner, { strategy: 'kanban-lanes' });
  // A NATIVE-SLICE RUN NOW OPENS ON A COVER (owner's call, 2026-09-13), so the lanes start at
  // index 1. Before that the run opened straight into "Backlog" while a `content` slide beside
  // it in the same deck opened on the shared accent field.
  const lanes = parts.slice(1);

  test('the run opens on the shared accent cover', () => {
    assert.match(parts[0], /data-split-role="cover"/);
    assert.match(parts[0], /lat-split-cover/);
    assert.match(parts[0], /split-feat-h">Where work stands\./);
    assert.ok(!/kanban-column"/.test(parts[0]), 'the cover carried a lane');
  });

  test('one slide per lane, each holding a single column', () => {
    assert.equal(lanes.length, 3);
    assert.ok(lanes.every((p) => (p.match(/kanban-column"/g) || []).length === 1));
    assert.match(lanes[0], /kanban-column-header">Backlog</);
    assert.match(lanes[1], /kanban-column-header">In progress</);
    assert.match(lanes[2], /kanban-column-header">Done</);
  });

  test('each lane keeps only its own cards', () => {
    assert.equal((lanes[0].match(/kanban-card"/g) || []).length, 2); // Backlog: A, B
    assert.equal((lanes[1].match(/kanban-card"/g) || []).length, 1); // In progress: C
    assert.equal((lanes[2].match(/kanban-card"/g) || []).length, 2); // Done: D, E
    assert.doesNotMatch(lanes[0], />C</); // no cross-lane bleed
  });

  test('the chart-header repeats; the COVER keeps the id, lanes are id-less and later ones (cont.)', () => {
    assert.ok(lanes.every((p) => /Where work stands\./.test(p)));
    // Exactly one element carries the engine id, and it is the cover — the page that now opens
    // the run. Two elements with one id is the defect this arm has always been about.
    assert.equal(parts.filter((p) => /\sid="k1"/.test(p)).length, 1);
    assert.match(parts[0], /\sid="k1"/);
    assert.doesNotMatch(lanes[0], /lat-cont/);
    assert.ok(lanes.slice(1).every((p) => /lat-cont/.test(p) && /lat-split-native/.test(p)));
  });

  test('a single-lane board → null (nothing to split between)', () => {
    const one = '<div class="chart-header"><h2>X</h2></div><div class="chart-body"><div class="kanban-board">' + col('Only', 'A', 'B') + '</div></div>';
    assert.equal(carouselize(kbTag, one, { strategy: 'kanban-lanes' }), null);
  });
});

describe('core: carousel — code-cards (code: by block, then by line-run)', () => {
  // `code` was the one component in the catalog with a §0c treatment and NO processor: the
  // treatment read "code-cards (by line / block — PROPOSED)" and nothing was ever built, so a
  // listing past the component's own stated wall rang at every presentation @size while its own
  // docs told authors "fourteen is the wall … split it".
  const cdTag = '<section id="c1" class="code form" data-lattice-slide="2">';
  const mast = '<div class="cell-masthead"><div class="masthead-lede"><h2>The endpoint.</h2></div></div>';
  const pre = (...lines) => `<pre><code class="language-js">\n${lines.join('\n')}\n</code></pre>`;
  const wrap = (...pres) => `${mast}<div class="cell-stage">${pres.join('')}</div>`;
  const recipe = { strategy: 'code-cards', axis: 'line', perPage: 12 };
  const bodies = (parts) => parts.filter((x) => /\sdata-split-role="body"/.test(x));

  test('MORE THAN ONE fenced block → one block per page, source-sliced', () => {
    const parts = carouselize(cdTag, wrap(pre('const a = 1;'), pre('const b = 2;'), pre('const c = 3;')), recipe);
    const body = bodies(parts);
    assert.equal(body.length, 3, 'one page per fenced block');
    assert.ok(body.every((p) => (p.match(/<pre\b/g) || []).length === 1), 'a page carried more than one block');
    assert.match(body[0], /const a = 1;/);
    assert.doesNotMatch(body[0], /const b = 2;/);
    assert.match(body[2], /const c = 3;/);
    // Source-sliced, not re-authored: the component's own stage cell and masthead survive, which
    // is what keeps `code.styles.css` applying to the page.
    assert.ok(body.every((p) => /cell-stage/.test(p) && /The endpoint\./.test(p)));
  });

  test('ONE block inside the budget → null, left whole', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `const a${i} = ${i};`);
    assert.equal(carouselize(cdTag, wrap(pre(...lines)), recipe), null);
  });

  test('ONE block over the budget → line-runs of perPage lines', () => {
    const lines = Array.from({ length: 27 }, (_, i) => `const a${i} = ${i};`);
    const body = bodies(carouselize(cdTag, wrap(pre(...lines)), recipe));
    assert.equal(body.length, 3, '27 lines at 12 per page is 12 + 12 + 3');
    const counts = body.map((p) => (p.match(/const a\d+ = /g) || []).length);
    assert.deepEqual(counts, [12, 12, 3]);
    // Conservation: every line reaches exactly one page, in order.
    const seen = body.flatMap((p) => [...p.matchAll(/const a(\d+) = /g)].map((m) => Number(m[1])));
    assert.deepEqual(seen, lines.map((_, i) => i));
  });

  // A MEASURED plan sets the runs (fit-everywhere-model.md §23): on a phone every line wraps, so the
  // plan's line count a page, read from the lines' measured heights, replaces the count of 12.
  test('a measured plan sets the line runs, every line once, in order', () => {
    const lines = Array.from({ length: 7 }, (_, i) => `const a${i} = ${i};`);
    const body = bodies(carouselize(cdTag, wrap(pre(...lines)), { ...recipe, plan: [3, 4] }));
    assert.deepEqual(body.map((p) => (p.match(/const a\d+ = /g) || []).length), [3, 4]);
    const seen = body.flatMap((p) => [...p.matchAll(/const a(\d+) = /g)].map((m) => Number(m[1])));
    assert.deepEqual(seen, lines.map((_, i) => i));
  });

  test('one planned page with a heading → a cover and one body page', () => {
    const lines = Array.from({ length: 5 }, (_, i) => `const a${i} = ${i};`);
    const parts = carouselize(cdTag, wrap(pre(...lines)), { ...recipe, plan: [5] });
    assert.equal(parts.length, 2, 'the heading on a cover, the whole block on the page after it');
    assert.match(parts[0], /data-split-role="cover"/);
    assert.equal((bodies(parts)[0].match(/const a\d+ = /g) || []).length, 5);
  });

  test('a plan that does not place every line is refused: the count decides (inside it, whole)', () => {
    const lines = Array.from({ length: 7 }, (_, i) => `const a${i} = ${i};`);
    assert.equal(carouselize(cdTag, wrap(pre(...lines)), { ...recipe, plan: [3, 3] }), null);
  });

  test('a numbered block\'s empty first and last lines are blank: the plan still places every line', () => {
    const ln = (n, t) => `<span class="ln" data-n="${n}">${t}</span>`;
    const body = [ln(1, ''), ...Array.from({ length: 6 }, (_, i) => ln(i + 2, `const a${i} = ${i};`)), ln(8, '')].join('\n');
    const parts = carouselize(cdTag, `${mast}<div class="cell-stage"><pre><code class="language-js">${body}\n</code></pre></div>`, { ...recipe, plan: [3, 3] });
    assert.ok(parts, 'a plan of 3 + 3 for the six written lines was refused');
    assert.deepEqual(bodies(parts).map((p) => (p.match(/const a\d+ = /g) || []).length), [3, 3]);
  });

  test('no page opens its block with a blank line', () => {
    const lines = Array.from({ length: 27 }, (_, i) => `const a${i} = ${i};`);
    for (const p of bodies(carouselize(cdTag, wrap(pre(...lines)), recipe))) {
      assert.match(p, /<code class="language-js">const a\d+ = /, 'a newline right after <code> renders as a blank first line');
    }
  });

  // THE ARM THIS KERNEL EXISTS FOR. Highlighted code is HTML and a span can legitimately cross a
  // newline — a block comment, a template literal, a multi-line string. Cutting the string at a
  // `\n` would leave one page with an unclosed `<span>` and the next starting inside a tag that
  // never opened; a browser then re-parses both pages wrong and the highlight bleeds over
  // everything after the cut. The walk closes what is open at the break and re-opens it.
  test('a highlight span crossing the cut is closed and re-opened', () => {
    const lines = [
      ...Array.from({ length: 11 }, (_, i) => `const a${i} = ${i};`),
      '<span class="hljs-comment">/* a block comment',
      '   that crosses the page boundary',
      '   on purpose */</span>',
      ...Array.from({ length: 3 }, (_, i) => `const b${i} = ${i};`),
    ];
    const body = bodies(carouselize(cdTag, wrap(pre(...lines)), recipe));
    assert.equal(body.length, 2);
    const balanced = (html) => {
      const code = html.slice(html.indexOf('<code'), html.indexOf('</code>'));
      const open = (code.match(/<span\b/g) || []).length;
      const close = (code.match(/<\/span>/g) || []).length;
      return open === close;
    };
    assert.ok(balanced(body[0]), 'page 1 left a span open across the cut');
    assert.ok(balanced(body[1]), 'page 2 opened inside a span that was never opened');
    // …and the comment's own text is not lost or duplicated by the re-open.
    const all = body.join('');
    assert.equal(all.split('that crosses the page boundary').length - 1, 1);
    assert.match(body[0], /a block comment/);
    assert.match(body[1], /on purpose \*\//);
  });

  test('pages after the first are marked (cont.)', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `const a${i} = ${i};`);
    const body = bodies(carouselize(cdTag, wrap(pre(...lines)), recipe));
    assert.doesNotMatch(body[0], /lat-cont/);
    assert.ok(body.slice(1).every((p) => /lat-cont/.test(p)));
  });

  test('the run opens on the shared accent cover, and only it keeps the id', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `const a${i} = ${i};`);
    const parts = carouselize(cdTag, wrap(pre(...lines)), recipe);
    assert.match(parts[0], /data-split-role="cover"/);
    assert.match(parts[0], /split-feat-h">The endpoint\./);
    assert.equal(parts.filter((p) => /\sid="c1"/.test(p)).length, 1);
    assert.match(parts[0], /\sid="c1"/);
  });

  test('a section with no fenced block at all → null', () => {
    assert.equal(carouselize(cdTag, `${mast}<div class="cell-stage"><p>prose</p></div>`, recipe), null);
  });

  // THE LINE-RUN SEAM CONSERVES CHARACTERS, INCLUDING A `<` THAT OPENS NO TAG. The slicer walks
  // the highlighted inner with a tag-or-text pattern, and neither alternative matched a bare
  // `<`, so `exec` skipped it and the character was DELETED. Not reachable from authored
  // markdown — the highlighter escapes `<` to `&lt;` inside a fence — but this function's whole
  // contract is conservation, and `carouselize` takes rendered inner HTML, so a producer that
  // does not escape reaches it. Found by the HARD RULE #25 checker.
  test('a `<` that opens no tag survives the line-run slice', () => {
    const lines = Array.from({ length: 30 }, (_, i) => (i === 7 ? 'if (a < b) return;' : `const a${i} = ${i};`));
    const parts = carouselize(cdTag, wrap(pre(...lines)), recipe);
    assert.ok(parts && parts.length > 1, 'the run did not split');
    const all = parts.join('');
    assert.match(all, /if \(a < b\) return;/, 'the stray `<` was dropped from the sliced line');
    for (const l of lines) assert.ok(all.includes(l), `line lost: ${l}`);
    // THE STRAY `<` IS TEXT, NOT AN OPENING TAG — and asserting only the line above is what let
    // the first version of this fix ship. It put the `<` through the TAG arm, which pushed a
    // frame with `tag: undefined`; every line break after it emitted `</undefined>` and re-opened
    // a stray `<`, so the lines were all present in the MARKUP (this arm passed) and seven of
    // them were gone from the rendered page. `undefined` in engine output is never anything but
    // that class of bug, and it is the cheap sentinel for it.
    assert.doesNotMatch(all, /undefined/, 'a stack frame with no tag name reached the output');
    // …and the stack really does balance: every page closes what it opened.
    for (const page of parts) {
      const opens = [...page.matchAll(/<([a-zA-Z][\w-]*)\b(?![^>]*\/>)[^>]*>/g)].map((m) => m[1].toLowerCase());
      const closes = [...page.matchAll(/<\/([a-zA-Z][\w-]*)\s*>/g)].map((m) => m[1].toLowerCase());
      const voidish = new Set(['br', 'hr', 'img', 'wbr', 'input', 'source', 'meta', 'link']);
      const opened = opens.filter((t) => !voidish.has(t));
      assert.equal(opened.length, closes.length, `unbalanced page: ${opened.length} open vs ${closes.length} close`);
    }
  });

  // THE ENGINE ID LANDS EXACTLY ONCE PER RUN. With a cover the cover holds it and every body
  // page drops it; with no masthead there is no cover, so the FIRST body page keeps it. Both
  // seams are asserted, because they stamp their pages through different code.
  test('with a cover, the cover holds the engine id and no body page repeats it', () => {
    const parts = carouselize(cdTag, wrap(pre('const a = 1;'), pre('const b = 2;')), recipe);
    assert.equal(parts.join('').match(/\sid="c1"/g).length, 1, 'the id was duplicated or lost');
    assert.match(parts[0], /\sdata-split-role="cover"[^>]*\sid="c1"|\sid="c1"[^>]*\sdata-split-role="cover"/);
  });

  test('with NO masthead, the first body page keeps the engine id — the run still anchors', () => {
    for (const inner of [
      `<div class="cell-stage">${pre('const a = 1;')}${pre('const b = 2;')}</div>`,
      `<div class="cell-stage">${pre(...Array.from({ length: 30 }, (_, i) => `const a${i} = ${i};`))}</div>`,
    ]) {
      const parts = carouselize(cdTag, inner, recipe);
      assert.ok(parts && parts.length > 1, 'the heading-less run did not split');
      assert.ok(!parts.some((x) => /\sdata-split-role="cover"/.test(x)), 'a coverless run grew a cover');
      const ids = parts.join('').match(/\sid="c1"/g) || [];
      assert.equal(ids.length, 1, `the heading-less run emitted ${ids.length} ids`);
      assert.match(parts[0], /\sid="c1"/, 'the id did not land on the first page');
    }
  });
});

test('carouselize degrades to null on Object.prototype-shadowing strategy names', () => {
  // A manifest typo like strategy:"toString" must be an unknown strategy
  // (null → left for the ring), not an inherited Object.prototype member.
  for (const strategy of ['toString', 'constructor', 'hasOwnProperty', '__proto__', 'valueOf']) {
    assert.equal(carouselize('<section>', '<h2>t</h2>', { strategy }, 1.4, 'content'), null, strategy);
  }
});

// ── §8 rule 9 — the envelope invariant, across ALL NINE strategies ──────────────
// This is the test the rule always asked for and never had. The gate in
// split-envelope.test.js keyed on the CLASS `lat-split-cover`, which only the plain path
// and cover-paginate/cover-cards emit; the per-layout strategies emit their own
// (`split-panel-cover`, `list-tabular-cover`, `decision-cover`, `compare-code-cover`), so
// `covers.length` was 0, `<= 1` passed trivially, and the ordering assertions SKIPPED for
// 6 of the 9 strategies. Found by the HARD RULE #25 trio, two lenses independently.
//
// Now every strategy stamps a kernel-owned `data-split-role` (split-envelope.js `withRole`),
// so ONE assertion covers all of them — and a NEW strategy that forgets to stamp a role
// fails here rather than falling silently outside the invariant.
// The nine-strategy table, at module scope so the rule-9 invariant (below) and the rule-6
// conservation gate (further below) drive the SAME set — a strategy added to one is
// automatically covered by the other. The five read-across cases use the committed rendered
// fixtures; the four dense/native cases hand-author the minimum shape their parser needs.
const ssTag = '<section data-lattice-slide="1" id="s1" class="statute-stack form">';
const ssInner = '<h2>Statutes</h2><ul>' +
  ['A', 'B', 'C', 'D'].map((k) => `<li><strong>${k}</strong><ul><li>body ${k}</li></ul></li>`).join('') +
  '</ul>';
const ctTag = '<section id="s1" class="content table form" data-lattice-slide="1">';
const ctInner = '<h2>Build versus buy.</h2>' +
  '<table><thead><tr><th></th><th>Build</th><th>Buy</th></tr></thead><tbody>' +
  '<tr><td>Cost</td><td>high</td><td>low</td></tr>' +
  '<tr><td>Speed</td><td>slow</td><td>fast</td></tr>' +
  '<tr><td>Risk</td><td>ours</td><td>theirs</td></tr>' +
  '</tbody></table>';
const rlTag = '<section data-lattice-slide="1" id="s1" class="redline split form">';
const rlInner = '<h2>Clause 4</h2><p><code>s.12</code></p>' +
  '<blockquote><p>old text</p></blockquote><blockquote><p>new text</p></blockquote><ul><li>why</li></ul>';
const rmTag = '<section data-lattice-slide="1" id="s1" class="roadmap horizons form">';
const rmCard = (phase) => `<div class="horizon-card"><div class="horizon-head">` +
  `<span class="horizon-title">${phase}</span></div><ul class="horizon-rows"><li>row ${phase}</li></ul></div>`;
const rmInner = '<div class="chart-header"><h2>Roadmap</h2></div><div class="chart-body">' +
  `<div class="horizons">${rmCard('H1')}${rmCard('H2')}${rmCard('H3')}</div></div>`;
const kbTag = '<section data-lattice-slide="1" id="s1" class="kanban form">';
// DERIVED FROM THE ENGINE, like the journey fixtures below. The hand-written version of this
// gave each lane an `<h3>` title, and `kanban.transform.js` has never emitted one — it builds
// `<div class="kanban-column-header">`. A fixture that invents its component's DOM cannot catch
// a defect in how that DOM is read, and this one did not: `kanban-lanes` shipped runs with no
// forward pointer at all, because the real lane holds no list for `membersIn` to find.
const kbInner = '<div class="chart-header"><h2>Board</h2></div><div class="chart-body">' +
  buildKanbanBoard(
    '<li>To do<ul><li>Spec the API</li></ul></li>' +
    '<li>Doing<ul><li>Wire the client</li></ul></li>',
  ) + '</div>';

// ── journey: the fixture is DERIVED FROM THE ENGINE, not transcribed from a render ──
// Every other fixture above is hand-written, and that is the standing hazard this file already
// names: a gate whose population comes from its author's memory certifies the memory. journey's
// board is built by `journey.transform.js`, which is pure and takes `(html, ctx)` — so the two
// forms are asked for here rather than reproduced. If the transform's DOM ever moves, these
// fixtures move with it and the strategy is tested against what actually ships.
//
// The two forms are the whole point of the enrollment: PORTRAIT emits `ol.journey-vstack` and
// slices one stage per page; LANDSCAPE emits a shared-axis grid (absolute `--col` per task,
// `grid-column: span var(--span)` bands) and must NOT slice. Both are pinned below.
const jnAuthored = '<h2>Path</h2><ul>' +
  '<li>Evaluate<ul><li>Read case study <code>@buyer</code> <code>:5</code></li>' +
  '<li>Book demo <code>@buyer</code> <code>:4</code></li></ul></li>' +
  '<li>Trial<ul><li>Trial signup <code>@buyer</code> <code>:3</code></li></ul></li>' +
  '<li>Activate<ul><li>First report <code>@user</code> <code>:4</code></li></ul></li>' +
  '</ul>';
const jnBoard = (orientation) =>
  journeyTransform(jnAuthored, { cls: 'journey', orientation });
const jnTag = '<section data-lattice-slide="1" id="s1" class="journey form chart-frame">';
// The chart family wraps the board in `.cell-stage > .chart-body`; the splitter walks past both
// into the prefix, so the wrap has to be here or the fixture is not the shape that ships.
const jnSection = (orientation) =>
  `<div class="cell-masthead"><div class="masthead-lede"><h2>Path</h2></div></div>` +
  `<div class="cell-stage"><div class="chart-body">` +
  `${jnBoard(orientation).replace('<h2>Path</h2>', '')}` +
  `</div></div><div class="cell-footer"><footer>journey</footer></div>`;
const jnInner = jnSection('portrait');
const jnLandscapeInner = jnSection('landscape');

// `math-structures` — the THEOREM card stack, i.e. the bespoke arm.
//
// Two of the strategy's four arms delegate to `cover-paginate`, which the row above already
// drives; the card stack and the columns are the code this change actually adds, and the card
// stack is the riskier of the two — its members are sibling `<blockquote>`s, which is also the
// shape the trailing-material scan reads as a coda. Shaped as the engine renders it: the
// masthead band OUTSIDE `.cell-stage`, the cards inside it, each titled by a leading `<strong>`
// with no class of its own (`> blockquote > p > strong`, styled positionally).
const mtTag = '<section data-lattice-slide="1" id="s1" class="math theorem form">';
const mtInner = '<div class="cell-masthead"><div class="masthead-lede">' +
  '<p><code>Continuity · IVT</code></p><h2>The intermediate value theorem</h2></div></div>' +
  '<div class="cell-stage">' +
  '<blockquote><h3>Definition.</h3><p>A continuous function on a closed interval.</p></blockquote>' +
  '<blockquote><h3>Theorem.</h3><p>Every intermediate value is attained.</p></blockquote>' +
  '<blockquote><h3>Proof.</h3><p>Take the supremum of the sublevel set.</p></blockquote>' +
  '</div><div class="cell-footer"><footer>math</footer></div>';
// `code-cards`'s case is the LINE-RUN seam, not the block seam: the block seam is a plain source
// slice (the same shape `redline-blocks` already contributes), while the line cut is the one that
// rewrites a `<pre>`'s contents and so the one both gates should be watching.
const cdTag2 = '<section data-lattice-slide="1" id="s1" class="code form">';
const cdInner = '<div class="cell-masthead"><div class="masthead-lede"><h2>The endpoint.</h2></div></div>'
  + '<div class="cell-stage"><pre><code class="language-js">\n'
  + Array.from({ length: 25 }, (_, i) => `const a${i} = ${i};`).join('\n')
  + '\n</code></pre></div>';

// progress-rows: the markup `progress.transform.js` emits (copied from a real render at size: square), one
// `.progress-row` a bar inside the `role="list"` container.
const pgTag = '<section data-lattice-slide="1" id="s1" class="progress chart-frame form">';
const pgRow = (label, pct, s) => `<div class="progress-row" role="listitem" data-label="${label}" data-value="${pct}%"><div class="progress-label">${label}</div><div class="progress-track" style="--pct:${pct}"><div class="progress-fill" data-s="${s}"></div><span class="progress-pct">${pct}%</span></div><span class="chart-status" data-s="${s}">${s}</span></div>`;
const pgInner = '<div class="chart-header"><p class="chart-eyebrow"><code>H1 2026</code></p><h2>Progress bars race toward their targets.</h2></div>'
  + '<div class="chart-body"><div class="progress-bars" role="list">'
  + pgRow('Signal Intake', 92, 'on-track') + pgRow('Scoring policy', 68, 'at-risk') + pgRow('Decision Log', 81, 'on-track')
  + pgRow('Calibration cadence', 34, 'deferred') + pgRow('Adoption', 12, 'blocked')
  + '</div></div><footer>F</footer>';

// timeline-items: the markup `timeline-list.transform.js` emits, one `.timeline-item` a milestone inside
// the `role="list"` spine.
const tlTag = '<section data-lattice-slide="1" id="s1" class="timeline-list chart-frame canvas">';
const tlItem = (d, t) => `<div class="timeline-item" role="listitem" data-label="${d}"><div class="timeline-dot"></div><div class="timeline-pill">${d}</div><div class="timeline-title">${t}</div><div class="timeline-body">What changed.</div></div>`;
const tlInner = '<div class="chart-header"><h2>The timeline pins events to their dates.</h2></div>'
  + '<div class="chart-body"><div class="timeline-spine" role="list">'
  + tlItem('Q1', 'Kickoff') + tlItem('Q2', 'Pilot') + tlItem('Q3', 'Launch') + tlItem('Q4', 'Review') + tlItem('Q5', 'Scale')
  + '</div></div><footer>F</footer>';

// passage: a real rendered citation-card (fixtures/citation-card.rendered.html), its clause given a
// second sentence so the plan has a sentence break to cut at as well as the gloss seam.
const pcFixture = fs.readFileSync(path.join(__dirname, 'fixtures/citation-card.rendered.html'), 'utf8');
const [pcBase] = splitSections(pcFixture).filter((p) => p.type === 'section');
// `§` swapped out: the replacement-pattern test stands `§` in for `$` and swaps it back.
const pcSection = { openTag: pcBase.openTag, inner: pcBase.inner.replaceAll('§', 'Sec. ').replace(/(<blockquote\b[^>]*>)[\s\S]*?(<\/blockquote>)/, '$1\n<p>The first rule binds. The second rule widens it.</p>\n$2') };

// title-lede: a title as the engine emits it, a flat section (eyebrow, title, two lede paragraphs). It acts
// only on a MEASURED overflow (`atSeam`).
const ttlTag = '<section data-lattice-slide="1" id="s1" class="title">';
const ttlInner = '<header>H</header><p><code>Eyebrow</code></p>\n<h1>The title.</h1>\n<p>First lede.</p>\n<p>Second lede.</p><footer>F</footer>';
// lede-page: the same split for every other anchor (owner, 2026-11-16), here a closing: eyebrow, `h2` heading, message.
const ldTag = '<section data-lattice-slide="2" id="s2" class="closing">';
const ldInner = '<header>H</header><p><code>Eyebrow</code></p>\n<h2>The heading.</h2>\n<p>The message.</p>\n<p>Its second paragraph.</p><footer>F</footer>';

const STRATEGY_CASES = [
  ['cover-sides',    section.openTag,   section.inner,   { strategy: 'cover-sides' }],
  ['feature-cover',  spSection.openTag, spSection.inner, { strategy: 'feature-cover', perPage: 2 }],
  ['cover-rows',     ltSection.openTag, ltSection.inner, { strategy: 'cover-rows', perPage: 1 }],
  ['cover-decision', dcSection.openTag, dcSection.inner, { strategy: 'cover-decision', perPage: 1 }],
  ['cover-code',     ccSection.openTag, ccSection.inner, { strategy: 'cover-code' }],
  ['cover-paginate', ssTag,             ssInner,         { strategy: 'cover-paginate', axis: 'item', perPage: 2 }],
  ['cover-cards',    ctTag,             ctInner,         { strategy: 'cover-cards', axis: 'row', perPage: 1 }],
  ['redline-blocks', rlTag,             rlInner,         { strategy: 'redline-blocks' }],
  ['kanban-lanes',   kbTag,             kbInner,         { strategy: 'kanban-lanes' }],
  ['progress-rows',  pgTag,             pgInner,         { strategy: 'progress-rows', perPage: 3 }],
  ['timeline-items', tlTag,             tlInner,         { strategy: 'timeline-items', perPage: 3 }],
  ['roadmap-horizons', rmTag,           rmInner,         { strategy: 'roadmap-horizons' }],
  ['journey-stages', jnTag,             jnInner,         { strategy: 'journey-stages' }],
  ['compare-options', scSection.openTag, scSection.inner, { strategy: 'compare-options', axis: 'item', perPage: 1 }],
  ['math-structures', mtTag,             mtInner,         { strategy: 'math-structures' }],
  ['code-cards',     cdTag2,            cdInner,         { strategy: 'code-cards', axis: 'line', perPage: 12 }],
  // passage reads only a MEASURED plan: two sentences, then the gloss's two items, two a page.
  ['passage',        pcSection.openTag, pcSection.inner, { strategy: 'passage', plan: [2, 2] }],
  ['title-lede',     ttlTag,            ttlInner,        { strategy: 'title-lede', atSeam: true }],
  ['lede-page',      ldTag,             ldInner,         { strategy: 'lede-page', atSeam: true }],
];

// THE TABLE'S POPULATION COMES FROM THE ENGINE, not from whatever fixtures anyone happened to
// write. It did not, and the cost was exactly what that phrasing predicts: `roadmap-horizons`
// was never in this table, so for as long as it has existed it sat outside BOTH gates the table
// drives — the rule-9 envelope invariant and the rule-6 conservation check. It was found by
// probing the strategies by hand, not by any gate, and it was duplicating trailing material onto
// every horizon card. A hand-written population is a gate that certifies its author's memory.
test('core: carousel — STRATEGY_CASES covers every registered strategy', () => {
  const covered = new Set(STRATEGY_CASES.map(([name]) => name));
  const missing = Object.keys(CAROUSEL_STRATEGIES).filter((k) => !covered.has(k));
  assert.deepEqual(missing, [], `strategies with no case in STRATEGY_CASES: ${missing.join(', ')}. ` +
    'Every gate below drives off this table, so an uncovered strategy is silently exempt from all of them.');
  const unknown = [...covered].filter((k) => !Object.hasOwn(CAROUSEL_STRATEGIES, k));
  assert.deepEqual(unknown, [], `STRATEGY_CASES names strategies the engine does not register: ${unknown.join(', ')}`);
});

const roleOf = (sec) => (sec.match(/\sdata-split-role="([^"]*)"/) || [])[1] || null;

// ── math-structures: the DISPATCH ORDER, which is the whole strategy ──────────────
//
// `math-structures` picks an arm by the shape it finds in the stage, and the first cut got the
// ORDER wrong in a way no committed sample could show. It asked `cover-paginate` first, and that
// function's only question is "is there a list or a table with two or more members anywhere in
// the stage" — `firstList` is deliberately nesting-tolerant. So any math slide carrying a list
// ANYWHERE won the paginate arm before the structural arms were consulted, and the manifest's own
// promise ("`stats` and `canvas` keep the whole slide") held only for the two committed samples.
//
// One authoring keystroke broke it, and the keystroke is the one this repo's house style teaches:
// write the `stats` reading as a list instead of a paragraph and the slide came out as four pages
// with the CI panel on a cover and the estimate it qualifies on the next page. Measured on real
// renders at `size: portrait`, all three cases below.
//
// These fixtures are therefore not "more coverage" — they are the three shapes that distinguish a
// correct dispatch from an incorrect one, and STRATEGY_CASES cannot: its one fixture per strategy
// exercises whichever arm that fixture happens to hit.
describe('core: carousel — math-structures dispatches on the STRUCTURE, not on the first list it finds', () => {
  const mathTag = (variant) => `<section data-lattice-slide="1" id="s1" class="math ${variant} form">`;
  const mathInner = (stage) => '<div class="cell-masthead"><div class="masthead-lede">'
    + '<h2>The heading</h2></div></div>'
    + `<div class="cell-stage">${stage}</div><div class="cell-footer"><footer>math</footer></div>`;
  const recipe = { strategy: 'math-structures' };
  const split = (tag, inner) => carouselize(tag, inner, recipe, 2, 'math');

  test('`stats` refuses BY NAME, even when its reading is authored as a list', () => {
    // The three-part scaffold — estimate, interval, reading — is one statement. Its indivisibility
    // is a fact about the VARIANT, so it is asserted in code rather than left to fall out of a
    // member count that an author's markup can change.
    const inner = mathInner(
      '<p><span class="katex-display"><span class="katex">b</span></span></p>'
      + '<blockquote><p>95% CI</p></blockquote>'
      + '<ul><li>Effect size is the headline</li><li>The p-value rules out chance</li>'
      + '<li>The interval is the honest range</li></ul>',
    );
    assert.equal(split(mathTag('stats'), inner), null,
      'a `math stats` slide must keep the whole slide whatever its reading is authored as');
  });

  test('`canvas` refuses BY NAME, even when its reading is authored as a list', () => {
    const inner = mathInner(
      '<p><span class="katex-display"><span class="katex">s</span></span></p>'
      + '<ul><li>Maps R to (0,1)</li><li>S-shaped</li><li>Steepest at the origin</li></ul>'
      + '<div class="functionplot"><svg viewBox="0 0 10 10"></svg></div>',
    );
    assert.equal(split(mathTag('canvas'), inner), null,
      'a `math canvas` slide must keep the whole slide — the plot is not a collection');
  });

  test('a `theorem` card that CONTAINS a list still splits by CARD, and loses no card', () => {
    // Run paginate-first this emitted three pages that had dropped the Definition and Theorem
    // cards entirely and repeated one list item across two of them.
    const card = (label, body) => `<blockquote><h3>${label}</h3><p>${body}</p></blockquote>`;
    const inner = mathInner(
      card('Definition.', 'A function is continuous.')
      + card('Theorem.', 'Every intermediate value is attained.')
      + '<blockquote><h3>Proof.</h3><p>Three moves:</p>'
      + '<ul><li>take the supremum</li><li>continuity forces equality</li><li>conclude</li></ul></blockquote>',
    );
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    assert.equal(parts.length, 4, `cover + one card per page, got ${parts?.length}`);
    for (const label of ['Definition.', 'Theorem.', 'Proof.']) {
      const on = parts.filter((p) => p.includes(label)).length;
      assert.equal(on, 1, `${label} must appear on exactly one page, appeared on ${on}`);
    }
  });

  test('a `compare` column that CONTAINS bullets still splits by COLUMN, and keeps its own bullets', () => {
    // Run paginate-first this put BOTH columns on every page and sliced only the first column's
    // list, scattering its items out of order.
    const col = (name, bullets) => `<h3>${name}</h3>`
      + '<p><span class="katex-display"><span class="katex">e</span></span></p>'
      + `<ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>`;
    const inner = mathInner(col('Frequentist', ['no prior', 'sampling distribution'])
      + col('Bayesian', ['conditions on the prior', 'posterior is the uncertainty']));
    const parts = split(mathTag('compare'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    assert.equal(parts.length, 3, `cover + one column per page, got ${parts?.length}`);
    const freq = parts.find((p) => p.includes('Frequentist') && !roleOf(p).includes('cover'));
    assert.ok(freq && !freq.includes('Bayesian'), 'a column page must not carry the other column');
    assert.ok(freq.includes('sampling distribution'), "…and must keep its own column's bullets");
  });

  test("a `compare` column's OWN paragraphs are not the section's coda", () => {
    // `compare` renders a FLAT `h3, p, p, h3, p, p` run, so nothing in the markup separates the
    // last column's last paragraph from a closing one. `trailingSlotMaterialOf`'s
    // `bareParagraphIsNote` reads a `<p>` after a structural element as a note, and it claimed BOTH
    // of the Ridge column's `<p>`s — its display equation and its explanation. The last column ran
    // to the first of them and `examples/math-split-structure.md` went from 28 pages to 29: page
    // 7.3 read "Ridge" and nothing else, with the equation dumped on a closing page.
    // A regression THIS BRANCH introduced while fixing the blockquote case below (HARD RULE #18).
    const col = (name, tail) => `<h3>${name}</h3>`
      + '<p><span class="katex-display"><span class="katex">e</span></span></p>'
      + `<p>${tail}</p>`;
    const inner = mathInner(col('Ordinary least squares', 'OLSTAIL unbiased under exogeneity.')
      + col('Ridge', 'RIDGETAIL biased, lower variance.'));
    const parts = split(mathTag('compare'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    assert.equal(parts.filter((p) => roleOf(p) === 'closing').length, 0,
      `a column's own prose was hoisted to a closing page (roles: ${parts.map(roleOf).join(',')})`);
    assert.equal(parts.length, 3, `cover + one column per page, got ${parts.length}`);
    const ridge = parts.find((p) => p.includes('Ridge') && roleOf(p) !== 'cover');
    assert.match(ridge, /RIDGETAIL/, "the last column lost its own explanation");
    assert.match(ridge, /katex-display/, "…and its own equation");
    assert.doesNotMatch(ridge, /OLSTAIL/, 'a column page must not carry the other column');
  });

  test('the coda is the EARLIEST trailing block, not the first one in the array', () => {
    // `trailingBeatsOf` returns `[...insight, ...note]`, so picking with `find` took the first
    // INSIGHT rather than the earliest beat: with a `.below-note` div ahead of a blockquote, the
    // note was stranded on the last column's page while the blockquote started the coda —
    // contradicting the rule two hundred lines up that names BOTH as announcing themselves.
    // Latent through the `math` transform, which claims `trailing-paragraph` and never emits the
    // below-note wrapper; reachable here because the fixture is rendered HTML, which is what the
    // reader actually sees. Pinned rather than left, because the sort is otherwise unfalsifiable.
    const col = (name) => `<h3>${name}</h3>`
      + '<p><span class="katex-display"><span class="katex">e</span></span></p><p>body.</p>';
    const inner = mathInner(`${col('Frequentist')}${col('Bayesian')}`
      + '<div class="below-note"><p>SENTINELN the footnote.</p></div>'
      + '<blockquote><p>SENTINELQ the run takeaway.</p></blockquote>');
    const parts = split(mathTag('compare'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    const closing = parts.filter((p) => roleOf(p) === 'closing');
    assert.equal(closing.length, 1);
    // BOTH trailing blocks close the run — neither is stranded on a column page.
    assert.match(closing[0], /SENTINELN/, 'the below-note was stranded on the last column');
    assert.match(closing[0], /SENTINELQ/);
    const bayes = parts.find((p) => p.includes('Bayesian') && roleOf(p) === 'body');
    assert.doesNotMatch(bayes, /SENTINELN|SENTINELQ/);
  });

  test('…but a key insight AFTER the columns still closes the run', () => {
    // The finding the rule above exists for, kept beside the regression it caused. A `blockquote`
    // ANNOUNCES itself as a coda where a bare paragraph cannot, which is the whole discriminator.
    const col = (name) => `<h3>${name}</h3>`
      + '<p><span class="katex-display"><span class="katex">e</span></span></p><p>body.</p>';
    const inner = mathInner(`${col('Frequentist')}${col('Bayesian')}`
      + '<blockquote><p>SENTINELQ the run takeaway.</p></blockquote>');
    const parts = split(mathTag('compare'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    assert.equal(parts.filter((p) => p.includes('SENTINELQ')).length, 1);
    assert.equal(roleOf(parts.at(-1)), 'closing', 'the insight must close the run, not ride a column');
    assert.ok(parts.at(-1).includes('SENTINELQ'));
    // …and neither column lost anything to it.
    const bayes = parts.find((p) => p.includes('Bayesian') && roleOf(p) === 'body');
    assert.match(bayes, /katex-display/);
  });

  test('a trailing note lands ONCE, on a closing page — on the paginated arm', () => {
    // `math` claims `blockquote` AND `trailing-paragraph`, so `splitEnvelope`'s own region scan
    // (which asks with the layout class) returned nothing and the note stayed in the trunk —
    // `partitionAxis` then copied it onto every body page. Measured at portrait: four copies on a
    // four-symbol legend. The strategy owns its beats now and builds the closing page itself.
    const inner = mathInner(
      '<p><span class="katex-display"><span class="katex">b</span></span></p>'
      + '<ul><li>one</li><li>two</li><li>three</li></ul>'
      + '<p>SENTINELNOTE the note the author wrote last.</p>',
    );
    const parts = split(mathTag(''), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    const copies = parts.filter((p) => p.includes('SENTINELNOTE')).length;
    assert.equal(copies, 1, `the note printed on ${copies} pages`);
    assert.equal(roleOf(parts.at(-1)), 'closing', 'the note must close the run, not ride a body page');
    assert.ok(parts.at(-1).includes('SENTINELNOTE'));
  });

  test('a beat BETWEEN two members is not trailing — the floor is the last member\'s end', () => {
    // `mathBeats`' floor (`b.start >= max(member.end)`) was added for a real defect and shipped
    // with NO arm: removing the filter survived 4,772 unit tests across every scope that touches
    // this file. `trailingBeatsOf` is class-blind, so once the cards are filtered out as members a
    // paragraph sitting BETWEEN two of them was still read as a beat — and the closing page then
    // printed it after the Proof, so an authored "that definition is the only one we need for what
    // follows below" followed nothing. Token conservation reports 0 lost, which is why no gate saw
    // it: the material is REORDERED, not dropped. (HARD RULE #25 checker, on the fold that fixed it.)
    const card = (label) => `<blockquote><h3>${label}</h3><p>body of the card.</p></blockquote>`;
    // MIDBEAT sits after the SECOND card, deliberately. It was after the first for one commit,
    // where "the page of the member it follows" and "always member 0" are the same page — so
    // `trailsMember = () => 0` passed the arm AND the whole 9,329-test suite while printing the
    // sentence under the wrong card on a real render. An arm written to replace a regression
    // frozen as an invariant had the same weakness one line over. (HARD RULE #25 checker.)
    const inner = mathInner(`${card('Definition.')}${card('Theorem.')}`
      + `<p>MIDBEAT that theorem is the only one we need.</p>`
      + `${card('Proof.')}<p>TAILBEAT and that closes the argument.</p>`);
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    const closing = parts.filter((p) => roleOf(p) === 'closing');
    assert.equal(closing.length, 1);
    // The TRAILING beat closes the run…
    assert.match(closing[0], /TAILBEAT/);
    // …and the one between two cards does not. It belongs to the member it sits with.
    assert.doesNotMatch(closing[0], /MIDBEAT/, 'a beat between two members was hoisted to the coda');
    // AND IT RIDES ONE PAGE — the member it follows. This arm PINNED THREE COPIES for one commit,
    // on the reasoning that deciding an interstitial block's placement was "a rule this branch
    // does not have". That was wrong twice over: #18 does not let a branch ship a window it
    // opened (`math` did not split at all on `origin/main`), and the rule WAS already written,
    // two hundred lines up in the same file — a bare paragraph "belongs to the column above it".
    // Freezing a branch-created regression as a certified invariant is the worse failure of the
    // two, because the next reader takes the arm as the specification.
    const on = parts.filter((p) => p.includes('MIDBEAT'));
    assert.equal(on.length, 1, 'an interstitial block must ride exactly one page');
    assert.match(on[0], /Theorem\./, '…and it is the page of the member it FOLLOWS');
    assert.doesNotMatch(on[0], /Definition\./, 'not simply the first member');

    // AND A BLOCK BEFORE THE FIRST MEMBER IS FRAMING, SO IT REPEATS — the opposite call, made
    // deliberately, and pinned because nothing held it: deleting the floor that decides it passed
    // all 9,329 tests. A premise every card is read under behaves like the equation that repeats
    // over every legend page; a sentence between two cards does not.
    const framed = mathInner('<p>PREAMBLE we fix a closed interval for the whole argument.</p>'
      + `${card('Definition.')}${card('Theorem.')}${card('Proof.')}`);
    const fp = split(mathTag('theorem'), framed);
    const bodies = fp.filter((p) => roleOf(p) === 'body');
    assert.equal(bodies.length, 3);
    assert.equal(bodies.filter((p) => p.includes('PREAMBLE')).length, 3,
      'a block before the first member is framing and rides every page');
  });

  test('a trailing note lands ONCE, on a closing page — on the card-stack arm too', () => {
    // …and the three CARDS must not be mistaken for that note: they are a contiguous trailing run
    // of blockquotes, which is exactly what a class-blind trailing scan reads as a coda.
    const card = (label) => `<blockquote><h3>${label}</h3><p>body.</p></blockquote>`;
    const inner = mathInner(card('Definition.') + card('Theorem.') + card('Proof.')
      + '<p>SENTINELNOTE the note the author wrote last.</p>');
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts), 'expected a split');
    assert.equal(parts.filter((p) => p.includes('SENTINELNOTE')).length, 1);
    assert.equal(roleOf(parts.at(-1)), 'closing');
    for (const label of ['Definition.', 'Theorem.', 'Proof.']) {
      assert.equal(parts.filter((p) => p.includes(label)).length, 1, `${label} must ride one page`);
    }
  });

  test('the STAMP owes the label rules — an equation and a shape glyph are not names', () => {
    // `data-split-label` reaches `applyRelationshipSignals` as an already-FLATTENED plain string:
    // `dropLeadEquations` finds no `.katex` span in it and `mathSafe`'s span-scoped test returns
    // −1, so both content guards no-op. A theorem card titled `**$A \to B$ Theorem.**` shipped the
    // chip `A→B Theorem` — a typed arrow two characters from the engine-drawn shape — and one
    // titled `**$f(x) = y$ Theorem.**` shipped `f(x)=y Theorem`. Both are the exact inputs this
    // branch's own docblocks say it removed, through the arm this branch created: `math` was
    // `atomic` on `origin/main`, so no math member could reach a chip at all (HARD RULE #18).
    // Verified on a real portrait render, not only here.
    // As the engine hands it on: the host marks what the math plugin drew (lib/plugins/host.js `markOutput`).
    const K = (tex) => `<span data-lattice-inline="math">${katex.renderToString(tex, { output: 'htmlAndMathml', throwOnError: false })}</span>`;
    const inner = mathInner(
      `<blockquote><h3>Definition.</h3><p>A map from A to B, at some length.</p></blockquote>`
      + `<blockquote><h3>${K('A \\to B')} Theorem.</h3><p>For every continuous f the image is closed.</p></blockquote>`
      + `<blockquote><h3>${K('f(x) = y')} Theorem.</h3><p>The intermediate value theorem, restated.</p></blockquote>`,
    );
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts) && parts.length >= 3);
    const labels = parts.map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1] ?? null);
    for (const l of labels) {
      if (l === null) continue;
      assert.doesNotMatch(l, /→|=|katex|top/, `the stamp printed ${JSON.stringify(l)}`);
    }
    // The leading math is DROPPED and the prose beside it becomes the name — the same answer
    // `labelOf` gives, which is the point of sharing `safeName` rather than copying the rules.
    assert.deepEqual(labels.filter(Boolean), ['Definition', 'Theorem', 'Theorem']);
  });

  test('a DECLINED label stamps blank — it does not fall back to the heuristic', () => {
    // Two different answers, and the reader tells them apart. No attribute means "this strategy
    // names nothing, use your heuristic". An EMPTY one means "I found the title element and the
    // label rules declined it" — and falling through there would re-enable the heuristic the stamp
    // exists to override, which on these strategies is known to be wrong (a `kanban` card names
    // the first row inside it, not the card). A title that is only untypeable math is the case.
    // As the engine hands it on: the host marks what the math plugin drew (lib/plugins/host.js `markOutput`).
    const K = (tex) => `<span data-lattice-inline="math">${katex.renderToString(tex, { output: 'htmlAndMathml', throwOnError: false })}</span>`;
    const inner = mathInner(
      `<blockquote><h3>${K('F: A \\to B')}</h3><p>A card whose whole title is math.</p></blockquote>`
      + `<blockquote><h3>${K('\\sigma')}</h3><p>And another, at some length to match.</p></blockquote>`
      + `<blockquote><h3>Proof.</h3><p>A third card so the run has three members.</p></blockquote>`,
    );
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts) && parts.length >= 3);
    const stamps = parts.map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1]);
    // Present, and empty — not absent.
    assert.ok(stamps.some((v) => v === ''), `expected a blank stamp, got ${JSON.stringify(stamps)}`);
    assert.ok(stamps.includes('Proof'), 'the nameable card must still be named');
  });

  test('a `$&` or `$\'` in a title stamps as written', () => {
    // The stamp was spliced in with a string replacement, which reads `$&` as "the match"
    // (`<section`) and `$'` as "everything after it".
    const inner = mathInner(
      "<blockquote><h3>Cost $& more.</h3><p>A first card.</p></blockquote>"
      + "<blockquote><h3>Rate $' plan.</h3><p>A second card.</p></blockquote>",
    );
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts) && parts.length >= 2);
    const labels = parts.map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1] ?? null).filter(Boolean);
    assert.deepEqual(labels, ['Cost $&amp; more', "Rate $' plan"]);
  });

  test('a card is labeled by its LEADING heading, not by a bold word in its body', () => {
    // An unanchored tag read took the first `<strong>` anywhere in the member, so a card
    // written `> A theorem about **compactness**.` labeled its page — and the previous page's
    // forward pointer — "compactness". The label is the card's `### heading` since W3.
    const inner = mathInner(
      '<blockquote><h3>Definition.</h3><p>A function is continuous.</p></blockquote>'
      + '<blockquote><p>A theorem about <strong>compactness</strong>.</p></blockquote>',
    );
    const parts = split(mathTag('theorem'), inner);
    assert.ok(Array.isArray(parts) && parts.length >= 3);
    const labels = parts.map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1] ?? null);
    // `Definition`, not `Definition.` — the stamp goes through `safeName` now, which trims the
    // sentence punctuation a card title is authored with. The CHIP always read `Definition →`
    // (`labelOf` trimmed it on the way out); the attribute now says the same thing.
    assert.ok(labels.includes('Definition'), `expected the leading heading, got ${JSON.stringify(labels)}`);
    assert.ok(!labels.includes('compactness'), 'a mid-sentence bold word is not a title');
  });

  test('the equation+legend arm still fires — the guard is on NESTING, not on lists', () => {
    const inner = mathInner(
      '<p><span class="katex-display"><span class="katex">b</span></span></p>'
      + '<ul><li>one</li><li>two</li><li>three</li></ul>',
    );
    const parts = split(mathTag(''), inner);
    assert.ok(Array.isArray(parts) && parts.length >= 3,
      `a direct-child legend must still paginate, got ${parts?.length}`);
  });

  test('a legend nested BELOW the stage is not a seam — the slide rings', () => {
    // `firstList` would find this list; the stage has no collection of its own, so there is no
    // structure to cut and the honest answer is the ring.
    const inner = mathInner(
      '<p><span class="katex-display"><span class="katex">b</span></span></p>'
      + '<div class="wrap"><ul><li>one</li><li>two</li><li>three</li></ul></div>',
    );
    assert.equal(split(mathTag(''), inner), null);
  });
});


// A split page's class list carries the author's `_class:` tokens, and four paths rebuild it
// (nativeSliceSplit, redlineBlockSplit, mathMemberPages, splitCodeCards). Each passes a function to
// replace(), so a `$&` or `` $` `` in a token is text. Every strategy is run twice: with the
// replacement patterns in the class, and with each `$` swapped for `§`, which nothing treats
// differently; swapping back must give the same pages (test/unit/core/replacement-patterns.test.js
// has the reasoning; PR #2545's checker found three of these paths unexercised there).
describe('core: carousel — an author class token is never a replacement pattern', () => {
  const TOKEN = 'QZ$&$`$\'$1$$QQ';
  const withToken = (tag, t) => tag.replace(/\sclass="([^"]*)"/, (_m, c) => ` class="${c} ${t.replaceAll('&', '&amp;')}"`);
  for (const [name, tag, inner, rec] of STRATEGY_CASES) {
    test(`${name}: the class token survives every page as written`, () => {
      const run = (t) => {
        const parts = carouselize(withToken(tag, t), inner, rec, 2, name);
        return Array.isArray(parts) ? parts.join('\n') : String(parts);
      };
      const standIn = run(TOKEN.replaceAll('$', '§'));
      assert.equal(run(TOKEN), standIn.replaceAll('§', '$'));
    });
  }
});

describe('core: carousel — every strategy emits a role-stamped envelope (§8 rule 9)', () => {
  for (const [name, tag, inner, rec] of STRATEGY_CASES) {
    test(`${name}: every emitted page carries a valid role, cover first, closing last`, () => {
      const parts = carouselize(tag, inner, rec, 2, name);
      assert.ok(Array.isArray(parts) && parts.length >= 2, `${name}: expected a multi-page split, got ${parts?.length}`);
      const roles = parts.map(roleOf);
      assert.ok(
        roles.every((r) => ['cover', 'body', 'closing'].includes(r)),
        `${name}: un-stamped or unknown role(s) — ${JSON.stringify(roles)}. Every split path must stamp ` +
        `data-split-role or it falls outside the §8 rule 9 invariant, which is how 6 of 9 strategies ` +
        `escaped the gate. \`insight\` is NOT a role a carousel run may END on any more: the note and ` +
        `the key insight close it TOGETHER on one page (2026-09-01).`,
      );
      assert.ok(roles.filter((r) => r === 'cover').length <= 1, `${name}: ${roles.filter((r) => r === 'cover').length} covers`);
      assert.ok(roles.filter((r) => r === 'closing').length <= 1, `${name}: >1 closing page`);
      if (roles.includes('cover')) assert.equal(roles[0], 'cover', `${name}: cover is not first — ${roles}`);
      if (roles.includes('closing')) assert.equal(roles.at(-1), 'closing', `${name}: closing is not last — ${roles}`);
    });
  }
});

// ── §8 rule 6 — CONTENT CONSERVATION, across ALL NINE strategies ────────────────
// "Slot-driven re-author must pass content-conservation before any builder retires (§5) —
// no silent drop of watermark/eyebrow/lede/verdict."
//
// Six of the nine strategies RE-AUTHOR the body from a parsed shape rather than partitioning
// the source, so anything their parser doesn't read simply never reaches a page. That is not
// a hypothetical: building this gate found five separate silent drops on real committed
// fixtures, each fixed in the same change —
//
//   · the deck's SECTION RAIL (`div.tile-progress`) was not in `chromeOf`, so every cover
//     page lost it — including the PLAIN path's, whose own body pages keep it (a run whose
//     chrome flickered off and back on mid-run);
//   · `split-panel`'s panel-right `<h3>` SUBHEAD was read by nothing → dropped;
//   · a trailing `.below-note` was dropped outright by `cover-decision`, `cover-code` and
//     `redline-blocks` (none of them consumes one);
//   · trailing material inside `.panel-right` (where split-panel puts its body AND its
//     footer) was invisible to the top-level trailing scan → dropped by `feature-cover`;
//   · `kanban-lanes` swept anything after the board into its `suffix` and repeated it on
//     EVERY lane (the FM-2 duplication, in the one strategy that looked immune).
//
// The check is a WORD MULTISET containment: every whitespace-separated token in the source
// section must appear at least as many times across the emitted pages. Deliberately
// insensitive to WHERE a leaf ends up — a strategy that RELOCATES material (compare-prose
// turning a trailing note into its verdict page, cover-rows promoting one to the cover lede)
// passes, because relocation is not loss. Counts can only rise (a repeated heading, a runhead),
// so containment never has to model duplication.
//
// Three variants per strategy: the fixture as committed, plus a sentinel key-insight and a
// sentinel note+insight appended at the true end of the content cell — the exact position the
// engine renders trailing material into. A strategy that consumes one of the two kinds is
// unaffected (containment, again); one that drops it fails here.
describe('core: carousel — no strategy drops content (§8 rule 6)', () => {
  // A drop is a DEFECT, not a config: this list is the escape hatch for a substitution the
  // engine makes deliberately, and it is EMPTY. Every drop the gate found was fixable, so
  // none was sanctioned. Adding an entry requires the justification inline — and a stale
  // entry (one whose strategy no longer drops anything) fails too, so the list can't rot.
  // Shape: { strategy, variant, words: [...], why }.
  const SANCTIONED_SPLIT_DROPS = [];

  const words = (html) => String(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-zA-Z]+;|&#\d+;/g, ' ')   // the cover's `&rarr;` etc. are added, never source
    .split(/\s+/)
    .filter(Boolean);
  const bag = (ws) => ws.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
  /** Source tokens the emitted pages are short of, as `word×n`. Empty ⇒ conserved. */
  function droppedWords(src, emitted) {
    const have = bag(words(emitted));
    const out = [];
    for (const [w, n] of bag(words(src))) {
      const short = n - (have.get(w) || 0);
      if (short > 0) out.push(`${w}×${short}`);
    }
    return out;
  }

  const SENTINEL_INSIGHT = '<blockquote><p>Zq the run takeaway sentinel.</p></blockquote>';
  const SENTINEL_NOTE = '<div class="below-note"><p>Zn the footnote sentinel.</p></div>';
  // IN THE ENGINE'S OWN BEAT ORDER, derived from `coda.js` rather than typed here.
  //
  // This gate appended NOTE + INSIGHT, which is an order the engine cannot produce. `harvestBody`
  // peels the tail as "an optional trailing `<p>` (the note), then an optional `<blockquote>`
  // before it (the insight)" — BEATS is `['key-insight', 'below-note']` and its comment says the
  // insight "can never come after the note". A `.below-note` wrapper sitting before a bare
  // blockquote is therefore a shape no author can author and no harvest can emit, which is the
  // thing this gate's own docblock warns against two paragraphs above ("Hand-placing it anywhere
  // else … tests a shape the engine never emits").
  //
  // It went unnoticed while nothing depended on order. It stopped being harmless the moment the
  // trailing scan began asking a layout's `coda.claims`: the scan walks BACKWARD over a
  // CONTIGUOUS run, so a claimed element at the very end terminates it — and with the beats
  // inverted, `redline`'s claimed blockquote sat last and hid the note behind it, which read as a
  // duplication defect in the engine rather than a defect in the fixture.
  const SENTINEL_FOR = { 'key-insight': SENTINEL_INSIGHT, 'below-note': SENTINEL_NOTE };
  const BOTH_BEATS = BEATS.map((b) => SENTINEL_FOR[b]).join('');

  // Append at the END OF THE CONTENT CELL — where below-note.js places trailing material on a
  // `.cell-stage` slide, and the end of the section otherwise. Hand-placing it anywhere else
  // (before the `<footer>`, say) tests a shape the engine never emits.
  function withTrailing(inner, extra) {
    const stage = extractStage(inner);
    if (stage) return inner.slice(0, stage.bodyEnd) + extra + inner.slice(stage.bodyEnd);
    const els = topLevelElements(inner);
    let at = els.length;
    while (at > 0 && ['header', 'footer', 'nav'].includes(els[at - 1].name)) at -= 1;
    return at < els.length ? inner.slice(0, els[at].start) + extra + inner.slice(els[at].start) : inner + extra;
  }

  const VARIANTS = [
    ['as-committed', (inner) => inner],
    ['+key-insight', (inner) => withTrailing(inner, SENTINEL_INSIGHT)],
    // A slide never carries two `.below-note` divs (below-note.js wraps ONE trailing region),
    // so a fixture that already has one gets its own replaced rather than a second added.
    ['+note+insight', (inner) => withTrailing(
      inner.replace(/<div class="below-note">[\s\S]*?<\/div>\s*<\/div>|<div class="below-note">[\s\S]*?<\/div>/, ''),
      BOTH_BEATS,
    )],
  ];

  for (const [name, tag, inner, rec] of STRATEGY_CASES) {
    for (const [variant, mutate] of VARIANTS) {
      test(`${name} (${variant}): every source text leaf survives somewhere`, () => {
        const src = mutate(inner);
        const parts = carouselize(tag, src, rec, 2, name);
        assert.ok(Array.isArray(parts) && parts.length >= 2, `${name}/${variant}: expected a split`);
        const dropped = droppedWords(src, parts.join(''));
        const sanction = SANCTIONED_SPLIT_DROPS.find((s) => s.strategy === name && s.variant === variant);
        if (!sanction) {
          assert.deepEqual(dropped, [], `${name}/${variant} DROPPED ${dropped.join(' ')} — rule 6 forbids a ` +
            `silent drop. Carry it (the cover for masthead material, the last body page for a ` +
            `footnote, its own page for a key insight), or add a justified SANCTIONED_SPLIT_DROPS entry.`);
          return;
        }
        assert.deepEqual(dropped.sort(), [...sanction.words].sort(),
          `${name}/${variant}: the sanctioned drop is STALE or has changed. Sanctioned "${sanction.why}"`);
      });
    }
  }

  test('SANCTIONED_SPLIT_DROPS carries a justification for every entry (no bare escape hatch)', () => {
    for (const s of SANCTIONED_SPLIT_DROPS) {
      assert.ok(s.why && s.why.length > 20, `sanctioned drop for ${s.strategy}/${s.variant} has no justification`);
      assert.ok(Array.isArray(s.words) && s.words.length, `sanctioned drop for ${s.strategy} names no words`);
      assert.ok(STRATEGY_CASES.some((c) => c[0] === s.strategy), `sanctioned drop names unknown strategy ${s.strategy}`);
    }
  });

  // The gate has to be able to FAIL. A strategy stripped of the generic trailing hoist must
  // report the sentinel as dropped — otherwise a green run proves nothing (the exact way the
  // rule-9 gate was hollow for 6 of 9 strategies before this PR).
  test('the gate detects a real drop (negative control)', () => {
    const src = withTrailing(dcSection.inner, SENTINEL_INSIGHT);
    const parts = carouselize(dcSection.openTag, src, { strategy: 'cover-decision', perPage: 1 }, 2, 'cover-decision');
    const withoutClosingPage = parts.filter((p) => roleOf(p) !== 'closing');
    assert.ok(withoutClosingPage.length < parts.length, 'sentinel did not produce a closing page');
    assert.ok(
      droppedWords(src, withoutClosingPage.join('')).some((w) => w.startsWith('Zq')),
      'the gate did NOT notice the sentinel missing — containment check is not actually checking',
    );
  });
});

// ── The 2026-09-01 CLOSING PAGE, across every strategy ─────────────────────────
// "Every run ends on a CLOSING page carrying the below-note and the key insight TOGETHER."
// That was true of the plain envelope and `cover-cards` and of nothing else: five strategies
// still shipped the retired 2026-07-26 placement (the note spliced into the last BODY page, the
// insight on a page of its own), and `feature-cover` lost both outright.
//
// TWO assertions, and the second is the one the rule-6 conservation gate structurally CANNOT
// make. That gate is a word-multiset CONTAINMENT check, so counts that RISE always pass — it
// reports a shortfall and never a duplicate. `kanban-lanes` and `roadmap-horizons` both re-emit
// a source slice that carries everything after the last lane / card, and they repeat that slice
// per page: measured before this change, a two-lane kanban printed one key insight THREE times
// (once per lane, once on the closing page) and passed rule 6 green.
describe('core: carousel — the run closes on ONE page carrying both beats (2026-09-01)', () => {
  const INSIGHT = '<blockquote><p>Zq the run takeaway sentinel.</p></blockquote>';
  const NOTE = '<div class="below-note"><p>Zn the footnote sentinel.</p></div>';
  // The engine's beat order, from `coda.js` — see the rule-6 gate above for why typing it here
  // instead produced a shape no harvest can emit.
  const SENTINEL_FOR = { 'key-insight': INSIGHT, 'below-note': NOTE };
  const BOTH = BEATS.map((b) => SENTINEL_FOR[b]).join('');
  // The same placement `withTrailing` uses in the conservation gate — the end of the content
  // cell, which is where the engine renders trailing material. Duplicated here rather than
  // shared because the two describes are independent gates; if they ever disagree about where
  // trailing material lives, that disagreement should be visible rather than averaged away.
  const atCellEnd = (inner, extra) => {
    const stage = extractStage(inner);
    if (stage) return inner.slice(0, stage.bodyEnd) + extra + inner.slice(stage.bodyEnd);
    const els = topLevelElements(inner);
    let at = els.length;
    while (at > 0 && ['header', 'footer', 'nav'].includes(els[at - 1].name)) at -= 1;
    return at < els.length ? inner.slice(0, els[at].start) + extra + inner.slice(els[at].start) : inner + extra;
  };
  // A fixture that already carries a below-note gets its own replaced, never a second added —
  // below-note.js wraps ONE trailing region, so two would be a shape the engine never emits.
  const withBothBeats = (inner) => atCellEnd(
    inner.replace(/<div class="below-note">[\s\S]*?<\/div>\s*<\/div>|<div class="below-note">[\s\S]*?<\/div>/, ''),
    BOTH,
  );

  // WHICH beats a layout hoists is the layout's own declaration, and the expectation is read from
  // it rather than assumed uniform. A claim is honored ONLY where the claimed element rides a
  // MEMBER (`MEMBER_CLAIM_STRATEGIES`) — `redline` claims `blockquote` and its two passages ARE
  // the members, so hoisting them is what emptied two body pages onto a closing page. Everywhere
  // else the beat is hoisted whatever the manifest says: a re-authoring strategy rebuilds its
  // body, so an unparsed element reaches no page; and a native slice repeats everything outside
  // the member set on every page, so a claimed beat there is DUPLICATED (journey, measured: a
  // below-note on both pages of a two-stage run) or, when the component docks its coda outside
  // the sliced subtree, lost entirely (roadmap, measured: zero copies).
  //
  // Only the BARE shapes are gated. The NOTE sentinel is a `.below-note` WRAPPER, which is the
  // coda harvest's own output — the harvest runs only where the beat is rendered, so its presence
  // is already the answer and the kernel hoists it unconditionally. The INSIGHT sentinel is a bare
  // `<blockquote>`, which is the shape a claim can speak for.
  const hoists = (name, tag, beat) => (beat === 'below-note'
    || !MEMBER_CLAIM_STRATEGIES.has(name)
    || rendersBeat(clsOf(tag), beat));
  // …and the expectation must not be able to go vacuous: most cases must still carry both.
  //
  // THE FLOOR IS DERIVED, not a constant. It read `STRATEGY_CASES.length - 1`, which encoded
  // "there is exactly one member-claim strategy" — a fact about the roster on the day it was
  // written, not about what this guard is for. `math-structures` is a second one (its theorem
  // cards ARE the claimed blockquotes, measured), so the constant failed on a legitimate entry
  // and the only ways forward were to weaken it to `- 2` or to derive it.
  //
  // Only a MEMBER_CLAIM strategy can decline a beat, so that set IS the exemption budget: every
  // other strategy must expect both, and a claim-honoring one may or may not (it declines only
  // where its layout actually claims the bare shape). The guard therefore stays exactly as tight
  // as it was and cannot rot as the roster grows.
  test('the closing-page expectation is not vacuous — most strategies hoist both beats', () => {
    const both = STRATEGY_CASES.filter(([n, t]) => hoists(n, t, 'key-insight') && hoists(n, t, 'below-note'));
    // The budget counts member-claim strategies PRESENT IN THIS TABLE, not globally: a third one
    // added to the set but never given a case here would otherwise widen the guard by one without
    // covering anything. Exact today — both are in the table.
    const budget = STRATEGY_CASES.filter(([n]) => MEMBER_CLAIM_STRATEGIES.has(n)).length;
    assert.ok(both.length >= STRATEGY_CASES.length - budget,
      `only ${both.length}/${STRATEGY_CASES.length} cases expect both beats, against a budget of ` +
      `${budget} member-claim strategies in this table — the arm below is weakening`);
  });

  for (const [name, tag, inner, rec] of STRATEGY_CASES) {
    test(`${name}: the beats it hoists land on ONE closing page, and it is last`, () => {
      const parts = carouselize(tag, withBothBeats(inner), rec, 2, name);
      assert.ok(Array.isArray(parts) && parts.length >= 2, `${name}: expected a split`);
      const wantInsight = hoists(name, tag, 'key-insight');
      const wantNote = hoists(name, tag, 'below-note');
      const closing = parts.filter((p) => roleOf(p) === 'closing');
      assert.equal(closing.length, 1, `${name}: expected exactly one closing page, got ${closing.length} ` +
        `(roles: ${parts.map(roleOf).join(',')})`);
      assert.equal(roleOf(parts.at(-1)), 'closing', `${name}: the closing page is not last`);
      if (wantInsight) assert.match(closing[0], /Zq the run takeaway sentinel/, `${name}: the key insight is not on the closing page`);
      if (wantNote) assert.match(closing[0], /Zn the footnote sentinel/, `${name}: the below-note is not on the closing page`);
      // TOGETHER means the same page, and there must be no `insight`-role page left over —
      // that role is what the retired placement used for the takeaway's separate beat.
      assert.equal(parts.filter((p) => roleOf(p) === 'insight').length, 0,
        `${name}: still emits a separate insight page — that is the retired 2026-07-26 placement`);
      // A COMPOSED closing page names the slide it closes. The subtractive `closingPage` keeps
      // the section's own masthead and does so for free; a composed one has no masthead to keep,
      // and without this it shipped a lone note in a page-tall box with nothing saying which
      // slide it belonged to. Only asserted where the page IS composed — `cover-paginate` and
      // `cover-cards` build the subtractive kind and carry the real masthead instead.
      if (/\bsplit-closing-/.test(closing[0])) {
        assert.match(closing[0], /<div class="split-runhead">\S/,
          `${name}: the composed closing page carries no runhead — it does not name its slide`);
      }
    });

    test(`${name}: neither beat is printed twice (the duplication rule 6 cannot see)`, () => {
      const parts = carouselize(tag, withBothBeats(inner), rec, 2, name);
      const all = parts.join('');
      for (const sentinel of ['Zq the run takeaway sentinel', 'Zn the footnote sentinel']) {
        const copies = all.split(sentinel).length - 1;
        assert.equal(copies, 1, `${name}: "${sentinel}" appears ${copies} times across the run. ` +
          'A strategy that re-emits a source SLICE must strip the trailing beats from it — the slice ' +
          'is repeated per page, and the conservation gate passes a duplicate because containment ' +
          'only ever reports a shortfall.');
      }
    });
  }

  // A strategy whose closing page comes from a component SLOT rather than from trailing
  // material — so the negative control below does not hold for it, and saying why is cheaper
  // than a weaker control for everyone.
  //
  // `compare-options` (split-compare): the `.verdict` blockquote is a REQUIRED slot of the
  // layout, and the owner's ruling of 2026-09-06 is that the run reads title -> option ->
  // option -> recommendation. A run of two options with no recommendation is not the shape
  // that was ruled; the closing page is the recommendation, not a page for leftovers.
  //
  // This narrows ONE control and weakens nothing else: conservation (rule 6), the
  // one-closing-page invariant, and the no-duplication check all still run for this strategy
  // and all still bite. A STALE entry fails — a listed strategy that stops emitting a
  // slot-borne closing page is asserted below, so the list cannot rot.
  const CLOSES_ON_A_SLOT = new Set(['compare-options']);

  // The pair above has to be able to FAIL, or a green run proves nothing. Feed a strategy a
  // slide with NO trailing material and there must be no closing page at all — which also pins
  // that a run with nothing to say does not end on an empty page.
  test('no trailing material → no closing page (negative control)', () => {
    const slotBorne = new Set();
    for (const [name, tag, inner, rec] of STRATEGY_CASES) {
      const bare = inner.replace(/<div class="below-note">[\s\S]*?<\/div>\s*<\/div>|<div class="below-note">[\s\S]*?<\/div>/, '');
      const parts = carouselize(tag, bare, rec, 2, name);
      if (!parts) continue;
      const closing = parts.filter((p) => roleOf(p) === 'closing');
      if (CLOSES_ON_A_SLOT.has(name)) {
        if (closing.length) slotBorne.add(name);
        assert.equal(closing.length, 1,
          `${name}: is listed in CLOSES_ON_A_SLOT, so it must close on its own slot — got ${closing.length} closing pages`);
        continue;
      }
      assert.equal(closing.length, 0, `${name}: emitted a closing page for a slide with no trailing material`);
    }
    assert.deepEqual([...CLOSES_ON_A_SLOT].filter((n) => !slotBorne.has(n)), [],
      'CLOSES_ON_A_SLOT names a strategy that no longer emits a slot-borne closing page — delete the entry');
  });
});

// ── The fit BERTHS are chrome, and only a REAL section shape can prove it ──────
// The three corner tabs `fit-berth.js` appends are the last top-level children of every
// rendered section — and `trailingSlotMaterialOf` finds a layout's own content slot by taking
// the LAST top-level element. So on a real render it took an empty `.fixme-tab` instead of
// `.panel-right`, found no trailing material there, and `feature-cover` lost the author's key
// insight and below-note OUTRIGHT: no page, no warning, and no shortfall the containment gate
// could report, because the material was never located to begin with.
//
// NONE OF THE COMMITTED FIXTURES CARRY BERTHS — they are hand-sliced or captured before that
// pass runs — so every gate in this file was green while the defect shipped. Removing the fix
// and re-running the whole file still passes (mutation-checked). That is the failure mode this
// arm exists for, and it is why the berth markup comes from `BERTH_HTML` rather than being
// typed here: the input is the engine's own, so it cannot drift away from what ships.
describe('core: carousel — a member\'s sub-bullets keep their own lines', () => {
  // `subjectBody` joined them with a bare space, fusing fields the author wrote as separate ones.
  // `list-tabular` authors a row as `- Term` / `  - what it measures` / `  - how it scores`, and
  // the join rendered "Penalizes signals that swing Also penalizes the early-warning ones" — one
  // run-on clause a reader has to re-parse, on a slide whose own title promises "what they
  // measure, and how they score".
  //
  // No gate could have caught it. The conservation check counts WORDS, and every word was
  // present; only the sentence boundaries were gone. It was found by rasterizing the run and
  // reading it (QUALITY BAR), which is the only instrument that sees this class of defect.
  const row = (title, ...bullets) =>
    `<li>${title}<ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul></li>`;
  const inner = (...rows) => `<h2>Signals</h2><ol>${rows.join('')}</ol>`;

  test('two sub-bullets emit two lines, not one run-on string', () => {
    const [r] = readRows(inner(row('Volatility', 'Penalizes signals that swing', 'Also penalizes the early-warning ones')));
    assert.ok(r, 'no row parsed');
    assert.doesNotMatch(r.body, /swing Also/,
      'the two authored fields were fused into one clause — this is the defect, not a formatting nit');
    assert.match(r.body, /<span class="split-pt-line">Penalizes signals that swing<\/span>/);
    assert.match(r.body, /<span class="split-pt-line">Also penalizes the early-warning ones<\/span>/);
  });

  test('a SINGLE sub-bullet emits no wrapper — the common case is byte-identical', () => {
    const [r] = readRows(inner(row('Recency', 'Time-decay on a configurable half-life')));
    assert.equal(r.body, 'Time-decay on a configurable half-life');
  });

  test('the separation survives into the emitted page', () => {
    const src = inner(
      row('Volatility', 'Penalizes signals that swing', 'Also penalizes the early-warning ones'),
      row('Recency', 'Time-decay on a configurable half-life', 'Two-week default surprises everyone'),
    );
    const parts = carouselize('<section data-lattice-slide="1" id="s1" class="list-tabular form">',
      src, { strategy: 'cover-rows', perPage: 1 }, 2, 'list-tabular');
    assert.ok(parts, 'expected a split');
    assert.doesNotMatch(parts.join(''), /swing Also/, 'the fused clause reached an emitted page');
  });
});

describe('core: carousel — a rendered section ends in BERTHS, and they are not the content slot', () => {
  const { BERTH_HTML } = require('../../../lib/core/fit-berth');
  const { trailingSlotMaterialOf } = require('../../../lib/core/split-envelope');
  const INSIGHT = '<blockquote><p>Zq the run takeaway sentinel.</p></blockquote>';
  const NOTE = '<p>Zn the footnote sentinel.</p>';

  // The real portrait shape: split-panel puts its body AND its running footer inside
  // `.panel-right`, so the author's trailing beats render THERE, and the berths follow the
  // panels as the section's own last children.
  const withBeatsAndBerths = () => {
    const inner = spSection.inner;
    const footerAt = inner.lastIndexOf('<footer');
    assert.ok(footerAt > 0, 'fixture no longer carries a footer inside its panel');
    return inner.slice(0, footerAt) + INSIGHT + NOTE + inner.slice(footerAt) + BERTH_HTML;
  };

  test('the content slot is found behind the berths, and both beats with it', () => {
    const found = trailingSlotMaterialOf(withBeatsAndBerths());
    const outers = [...found.insight, ...found.note].map((sp) => sp.outer).join('');
    assert.match(outers, /Zq the run takeaway sentinel/, 'the key insight was not located');
    assert.match(outers, /Zn the footnote sentinel/, 'the below-note was not located');
  });

  test('feature-cover ends on a closing page carrying both, each exactly once', () => {
    const src = withBeatsAndBerths();
    const parts = carouselize(spSection.openTag, src, { strategy: 'feature-cover', perPage: 2 }, 2, 'split-panel');
    assert.ok(Array.isArray(parts) && parts.length >= 2, 'expected a split');
    const closing = parts.filter((p) => roleOf(p) === 'closing');
    assert.equal(closing.length, 1, `expected one closing page, got ${closing.length}`);
    for (const sentinel of ['Zq the run takeaway sentinel', 'Zn the footnote sentinel']) {
      assert.match(closing[0], new RegExp(sentinel), `the closing page is missing "${sentinel}"`);
      assert.equal(parts.join('').split(sentinel).length - 1, 1, `"${sentinel}" is not printed exactly once`);
    }
    // The bare `<p>` gets the coda kernel's own `.below-note` wrapper, so the hairline
    // treatment attaches — without it this was the one closing page in five with no rule under
    // the insight panel (seen by rasterizing the run, not by any assertion).
    assert.match(closing[0], /<div class="below-note"><p>Zn the footnote sentinel/);
  });

  test('a bare trailing paragraph is a note only AFTER a structural block', () => {
    // The widening that admits the `<p>` above is the coda kernel's own promotion rule
    // (`STRUCTURAL`), not a new heuristic — so prose still reads as prose.
    const slot = (body) => `<h2>T</h2><div class="panel-left"><p>l</p></div><div class="panel-right">${body}</div>`;
    const afterList = trailingSlotMaterialOf(slot('<ul><li>a</li></ul><p>Zn concluding sentence.</p>'));
    assert.match(afterList.note.map((n) => n.outer).join(''), /Zn concluding sentence/,
      'a sentence after a list is a footnote and must be hoisted');
    const afterProse = trailingSlotMaterialOf(slot('<p>first paragraph</p><p>Zn second paragraph.</p>'));
    assert.equal(afterProse.note.length, 0,
      'a paragraph after another paragraph is PROSE — hoisting it would move a component\'s own copy off its page');
  });
});

describe('core: carousel — roadmap-horizons (roadmap portrait, phase cards across 2–4 pages)', () => {
  // At portrait chart-family auto-selects `horizons`, which transposes the roadmap grid
  // into one .horizon-card per phase inside a .horizons grid. Each card is already a
  // self-contained unit (phase head + that phase's workstream rows), so the seam is real
  // there in a way it is NOT in the table form — which is why this splitter refuses the
  // table outright. Budget: 2–4 pages, 4 max (#1209).
  const rmTag = '<section id="r1" class="roadmap horizons" data-lattice-slide="3">';
  const card = (phase, ...rows) =>
    `<div class="horizon-card"><div class="horizon-head"><span class="horizon-eyebrow">P</span>` +
    `<span class="horizon-title">${phase}</span></div><ul class="horizon-rows">` +
    `${rows.map((r) => `<li><span class="row-label">WS</span><span class="row-text">${r}</span></li>`).join('')}` +
    '</ul></div>';
  const innerFor = (...phases) =>
    '<div class="chart-header"><p class="chart-eyebrow"><code>H2 2026</code></p><h2>The rollout plan.</h2></div>' +
    '<div class="chart-body"><div class="roadmap-figure"><div class="horizons">' +
    phases.map((p) => card(p, `${p} work`)).join('') +
    '</div><ul class="roadmap-legend"><li>shipped</li></ul></div></div>' +
    '<footer>F</footer>';
  const split = (...phases) => carouselize(rmTag, innerFor(...phases), { strategy: 'roadmap-horizons' });
  // A NATIVE-SLICE RUN OPENS ON A COVER (owner's call, 2026-09-13), so the phase pages start at
  // index 1. Before that a split roadmap opened straight into "Foundation".
  const cards = (parts) => parts.slice(1);

  test('the run opens on the shared accent cover', () => {
    const parts = split('Foundation', 'Hardening', 'Scale');
    assert.match(parts[0], /data-split-role="cover"/);
    assert.match(parts[0], /split-feat-h">The rollout plan\./);
    assert.doesNotMatch(parts[0], /horizon-card"/);
  });

  test('one page per phase while inside the budget', () => {
    const parts = cards(split('Foundation', 'Hardening', 'Scale'));
    assert.equal(parts.length, 3);
    assert.ok(parts.every((p) => (p.match(/horizon-card"/g) || []).length === 1));
    assert.match(parts[0], /horizon-title">Foundation</);
    assert.match(parts[1], /horizon-title">Hardening</);
    assert.match(parts[2], /horizon-title">Scale</);
  });

  test('one page per phase at EVERY count — the 2–4 page budget is retired', () => {
    // The budget (#1209: "2–4 parts, 4 being the max") grouped a 6-phase roadmap into
    // 2+2+1+1. That is packing, and packing is what the single-element rule forbids
    // (2026-09-01). The budget's own sentence had already conceded the point — "One card per
    // page reads best" — and then paid it away to stay under the cap.
    for (let n = 2; n <= 16; n += 1) {
      const phases = Array.from({ length: n }, (_, i) => `P${i + 1}`);
      const parts = cards(split(...phases));
      assert.equal(parts.length, n, `${n} phases must produce ${n} body pages`);
      assert.ok(parts.every((p) => (p.match(/horizon-card"/g) || []).length === 1),
        `${n} phases: a page carried more than one card`);
      // Conservation: every phase appears exactly once across the run.
      const seen = parts.flatMap((p) => [...p.matchAll(/horizon-title">([^<]*)</g)].map((m) => m[1]));
      assert.deepStrictEqual(seen.sort(), phases.slice().sort(),
        `${n} phases: a phase was dropped or duplicated`);
    }
  });

  test('pages are balanced — no page carries 2+ more cards than another', () => {
    for (let n = 2; n <= 16; n += 1) {
      const parts = cards(split(...Array.from({ length: n }, (_, i) => `P${i + 1}`)));
      const counts = parts.map((p) => (p.match(/horizon-card"/g) || []).length);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1,
        `${n} phases split unevenly: ${counts.join('+')}`);
    }
  });

  test('the chart-header repeats; the COVER keeps the id, later pages are (cont.) + id-less', () => {
    const all = split('A', 'B', 'C');
    const parts = cards(all);
    assert.ok(parts.every((p) => /The rollout plan\./.test(p)));
    assert.equal(all.filter((p) => /\sid="r1"/.test(p)).length, 1);
    assert.match(all[0], /\sid="r1"/);
    assert.doesNotMatch(parts[0], /lat-cont/);
    assert.ok(parts.slice(1).every((p) => /lat-cont/.test(p) && /lat-split-native/.test(p)));
  });

  test('the TABLE form is refused — §0c keeps it atomic', () => {
    const table =
      '<div class="chart-header"><h2>X</h2></div><div class="chart-body"><div class="roadmap-figure">' +
      '<table><thead><tr><th>Workstream</th><th>P1</th></tr></thead>' +
      '<tbody><tr><td>A</td><td>x</td></tr></tbody></table></div></div>';
    assert.equal(carouselize(rmTag, table, { strategy: 'roadmap-horizons' }), null);
  });

  test('a single-phase board → null (nothing to split between)', () => {
    assert.equal(split('Only'), null);
  });
});

// ── journey-stages: the enrollment is SCOPED, and the scope is the whole claim ─────
//
// journey is enrolled at PORTRAIT ONLY. At landscape it is one figure over a shared axis —
// `.journey-board` sets `--task-count`, every task carries an absolute `--col`, and the stage
// ribbon spans its tasks with `grid-column: span var(--span)` — so a slice would leave a page
// holding tasks at columns 4-5 of a grid whose columns 1-3 are gone. That is the same test
// `matrix-grid` and `gantt` fail, and journey fails it in exactly one of its two rendered forms.
//
// Nothing else in the suite can see that. `STRATEGY_CASES` proves the PORTRAIT form splits
// correctly and says nothing about the landscape one, and a strategy that quietly began
// splitting landscape too would pass every gate above while shredding the grid — which is
// precisely how `matrix-2x2` shipped a portrait render showing two of four quadrants (#1193).
// So the negative is pinned here, from the same engine-derived fixture as the positive.
describe('core: carousel — journey-stages splits the vertical stack and never the grid', () => {
  test('portrait: one page per stage, and the stage bands survive the cut', () => {
    const all = carouselize(jnTag, jnInner, { strategy: 'journey-stages' }, 2, 'journey');
    assert.ok(Array.isArray(all), 'portrait journey did not split');
    // The run opens on the shared accent cover (owner's call, 2026-09-13); the stages follow.
    assert.match(all[0], /data-split-role="cover"/);
    const parts = all.slice(1);
    assert.equal(parts.length, 3, `expected one page per authored stage, got ${parts.length}`);
    for (const [i, p] of parts.entries()) {
      assert.equal((p.match(/class="journey-vstage"/g) || []).length, 1,
        `page ${i + 1} carries ${(p.match(/class="journey-vstage"/g) || []).length} stages, not 1`);
    }
    // The categorical accent is `[data-section="N"]`, written on the member by the transform —
    // which is the ONLY reason the color sequence survives being sliced. `timeline-list` picks
    // its dot spectrum with `:nth-child(6n+k)` on an element carrying no index, so one member
    // per page makes every page `:nth-child(1)` and the whole run collapses to cat-1. If this
    // assertion ever fails, journey has acquired that defect and the enrollment must come out.
    const sections = parts.map((p) => (p.match(/class="journey-vstage" data-section="(\d+)"/) || [])[1]);
    assert.deepEqual(sections, ['0', '1', '2'],
      `stage accents must stay distinct across the run — got ${JSON.stringify(sections)}`);
  });

  test('portrait: every authored task reaches exactly one page', () => {
    const parts = carouselize(jnTag, jnInner, { strategy: 'journey-stages' }, 2, 'journey');
    const before = (jnInner.match(/class="journey-vtask"/g) || []).length;
    const after = parts.reduce((n, p) => n + (p.match(/class="journey-vtask"/g) || []).length, 0);
    assert.equal(after, before, `${before} tasks in, ${after} out — the run must neither drop nor duplicate`);
    assert.ok(before >= 4, 'fixture too small to be evidence of anything');
  });

  test('portrait: both legends ride every page — a mood face without its key is unreadable', () => {
    // BODY pages. The cover shows no mood faces, so it needs no key; every page that draws one
    // must carry both legends, which is what this has always been about.
    const parts = carouselize(jnTag, jnInner, { strategy: 'journey-stages' }, 2, 'journey')
      .filter((p) => /\sdata-split-role="body"/.test(p));
    for (const [i, p] of parts.entries()) {
      assert.ok(/journey-legend/.test(p), `page ${i + 1} lost the actor legend`);
      assert.ok(/journey-mood-legend/.test(p), `page ${i + 1} lost the mood key`);
    }
  });

  test('landscape: the shared-axis grid is left WHOLE', () => {
    assert.ok(/--task-count/.test(jnLandscapeInner) && !/journey-vstack/.test(jnLandscapeInner),
      'fixture is not the landscape grid form — the negative below would prove nothing');
    const parts = carouselize(jnTag, jnLandscapeInner, { strategy: 'journey-stages' }, 2, 'journey');
    assert.equal(parts, null,
      'the landscape journey was split. Every task carries an absolute --col into a ' +
      'repeat(var(--task-count), 1fr) grid, so a sliced page draws its tasks into columns that ' +
      'are no longer there. It must ring instead.');
  });
});

// ── a native-slice page NAMES the member it carries ───────────────────────────
//
// The forward pointer is built by `applyRelationshipSignals`, which resolves a page's members
// with `membersIn` — the first `<ul>`/`<ol>` on the page and its `<li>` children. That proxy
// holds where the page's body IS the collection and breaks on a native slice, where the page
// holds ONE member that may contain lists of its own. Measured on the real decks before this:
//
//   · `roadmap` — the first list on a phase page is `ul.horizon-rows` INSIDE the card, so every
//     pointer named a workstream row rather than the phase: "Signal Intake Scoring v2",
//     two fields of one row run together, on a page titled "Q2".
//   · `kanban`  — lanes are built from `<div>`s, so `membersIn` found nothing and the runs
//     carried NO pointer at all.
//   · `journey` — correct, and by luck: its vertical stack happens to be the page's first list.
//
// So the splitter says what it cut. These assert the stamp itself, because the stamp is the only
// thing standing between the pointer and the heuristic that was wrong for two of three.
describe('core: carousel — a native slice stamps the member it carries', () => {
  const NATIVE = [
    ['kanban-lanes', kbTag, kbInner, ['To do', 'Doing']],
    ['roadmap-horizons', rmTag, rmInner, ['H1', 'H2', 'H3']],
    ['journey-stages', jnTag, jnInner, ['Evaluate', 'Trial', 'Activate']],
  ];

  for (const [name, tag, inner, expected] of NATIVE) {
    test(`${name}: every page names its own member, in order`, () => {
      const parts = carouselize(tag, inner, { strategy: name }, 2, name);
      assert.ok(Array.isArray(parts), `${name}: expected a split`);
      const labels = parts
        .filter((p) => /\sdata-split-role="body"/.test(p))
        .map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1]);
      assert.deepEqual(labels, expected,
        `${name}: the pages must name their own members. Without the stamp the pointer falls back `
        + 'to membersIn, which names the first list on the page — a workstream row for roadmap, '
        + 'and nothing at all for kanban.');
    });
  }

  // The stamp carries AUTHOR TEXT into an HTML attribute, so it has to be escaped. A lane titled
  // with a quote would otherwise close the attribute and the rest of the title would parse as
  // markup on the page.
  test('the label is escaped — a quote in a title cannot break out of the attribute', () => {
    const inner = '<div class="chart-header"><h2>Board</h2></div><div class="chart-body">'
      + buildKanbanBoard(
        '<li>The "big" lane<ul><li>one</li></ul></li><li>Second<ul><li>two</li></ul></li>')
      + '</div>';
    const body = carouselize(kbTag, inner, { strategy: 'kanban-lanes' }, 2, 'kanban')
      .filter((p) => /\sdata-split-role="body"/.test(p));
    const raw = (body[0].match(/\sdata-split-label="([^"]*)"/) || [])[1];
    assert.equal(raw, 'The &quot;big&quot; lane', 'an unescaped quote would end the attribute early');
    assert.ok(!/data-split-label="[^"]*"[^>]*big/.test(body[0]), 'title text leaked outside the attribute');
  });

  // FOUND BY THE INDEPENDENT CHECKER. The extractor matched `([\\s\\S]*?)</[a-z0-9]+>` — lazy, and
  // any closing tag name — so it stopped at the first NESTED close instead of the title's own.
  // `kanban` and `roadmap` both pass an author's inline markup straight into the title, so a lane
  // written `- **Backlog** and triage` labeled itself "Backlog" and the pointer named half a
  // title. `journey` is immune because its transform strips tags first, which is exactly why the
  // committed decks never showed it and the first round of these tests, written with plain-text
  // titles, could not have.
  test('a title containing markup is taken whole, not cut at the first nested tag', () => {
    const inner = '<div class="chart-header"><h2>Board</h2></div><div class="chart-body">'
      + buildKanbanBoard(
        '<li><strong>Backlog</strong> and triage<ul><li>a</li></ul></li>'
        + '<li><strong>In flight</strong> this sprint<ul><li>b</li></ul></li>')
      + '</div>';
    const parts = carouselize(kbTag, inner, { strategy: 'kanban-lanes' }, 2, 'kanban');
    const labels = parts.filter((p) => /\sdata-split-role="body"/.test(p))
      .map((p) => (p.match(/\sdata-split-label="([^"]*)"/) || [])[1]);
    assert.deepEqual(labels, ['Backlog and triage', 'In flight this sprint'],
      'the title was cut at a nested closing tag — the pointer would name half a lane');
  });

  // An entity in a title survives ONE decode on read. The slice is rendered HTML, where an
  // author's `&` is already `&amp;`; escaping that again stores `&amp;amp;` and the reader hands
  // the pointer a literal `&amp;`.
  test('an ampersand in a title round-trips to one ampersand', () => {
    const inner = '<div class="chart-header"><h2>Board</h2></div><div class="chart-body">'
      + buildKanbanBoard('<li>Ops &amp; IT<ul><li>a</li></ul></li><li>Second<ul><li>b</li></ul></li>')
      + '</div>';
    const body = carouselize(kbTag, inner, { strategy: 'kanban-lanes' }, 2, 'kanban')
      .filter((p) => /\sdata-split-role="body"/.test(p));
    const raw = (body[0].match(/\sdata-split-label="([^"]*)"/) || [])[1];
    assert.equal(raw, 'Ops &amp; IT', 'stored double-escaped — one decode on read yields `&amp;`');
  });

  // A strategy that declares no `label` must not stamp a blank one: an empty attribute would be
  // read as a member named '' and print a bare "continues" where the heuristic had a real name.
  test('no label class, no stamp — the heuristic still runs', () => {
    const parts = carouselize(rlTag, rlInner, { strategy: 'redline-blocks' }, 2, 'redline');
    assert.ok(Array.isArray(parts));
    for (const p of parts) {
      assert.ok(!/\sdata-split-label=/.test(p),
        'redline-blocks declares no label class, so its pages must carry no stamp at all');
    }
  });
});

describe('core: carousel — a coda docked INSIDE a zone still closes the run', () => {
  // split-compare docks its coda after the verdict, inside `.compare-right` (lib/core/split-panels.js), and
  // split-panel at the foot of `.panel-right`. The strategies read trailing beats at the section's TOP level, so a
  // nested cell reached no page at portrait (checker, 2026-11-20). carouselize lifts it first (`liftNestedCoda`).
  const cell = '<div class="cell-coda" data-dock="row"><div class="below-note"><p>NESTED NOTE</p></div></div>';
  const verdictClose = scSection.inner.indexOf('</div>', scSection.inner.indexOf('<div class="verdict">'));
  const inner = scSection.inner.slice(0, verdictClose + 6) + cell + scSection.inner.slice(verdictClose + 6);
  const parts = carouselize(scSection.openTag, inner, { strategy: 'compare-options', axis: 'item', perPage: 1 }, 16 / 9, 'split-compare');

  test('the fixture really nests the cell inside .compare-right', () => {
    const right = inner.indexOf('<div class="compare-right"');
    assert.ok(right >= 0 && inner.indexOf('NESTED NOTE') > right);
  });
  test('the note reaches the closing page, once, after the verdict', () => {
    const run = (parts || []).join('');
    assert.equal(run.split('NESTED NOTE').length - 1, 1, 'printed exactly once');
    const closing = parts[parts.length - 1];
    assert.match(closing, /NESTED NOTE/);
  });
});

describe('core: carousel — compare-options reads the verdict from its slot', () => {
  // `applyCompare` puts an author block no slot claims inside `.compare-right`, after `.options`
  // and before `.verdict`. Reading "the first blockquote in the zone" then promoted a second quote
  // to the recommendation and dropped the real one from the split run.
  const inner = scSection.inner.replace('<div class="verdict">', '<p>UNCLAIMED NOTE</p><blockquote><p>SECOND QUOTE</p></blockquote><div class="verdict">');
  const verdictText = (scSection.inner.match(/<div class="verdict"><blockquote>([\s\S]*?)<\/blockquote>/) || [])[1];
  const parts = carouselize(scSection.openTag, inner, { strategy: 'compare-options', axis: 'item', perPage: 1 }, 16 / 9, 'split-compare');
  const run = (parts || []).join('');

  test('the run still splits', () => assert.ok(parts && parts.length >= 3));
  test('the real verdict is kept', () => assert.ok(verdictText && run.includes(verdictText)));
  test('the unclaimed blocks ride the closing page, after the verdict (the band\'s beat order)', () => {
    const closing = parts[parts.length - 1];
    assert.match(closing, /UNCLAIMED NOTE/);
    assert.match(closing, /SECOND QUOTE/);
    assert.ok(closing.indexOf(verdictText) < closing.indexOf('UNCLAIMED NOTE'));
    assert.ok(closing.indexOf(verdictText) < closing.indexOf('SECOND QUOTE'));
  });
  test('the slide\'s page number is chrome, not a closing-page beat', () => {
    // Where the engine emits it: after the panels, beside the berth elements.
    const paged = scSection.inner.replace('<div class="overflow-tab"', '<span class="lat-pagination">7</span><div class="overflow-tab"');
    assert.notEqual(paged, scSection.inner);
    const pages = carouselize(scSection.openTag, paged, { strategy: 'compare-options', axis: 'item', perPage: 1 }, 16 / 9, 'split-compare');
    assert.doesNotMatch(pages[pages.length - 1].split('cell-footer')[0], /lat-pagination/);
  });

  test('verdict markup inside an option does not hide the unclaimed blocks', () => {
    const tricky = inner.replace('<div class="option', '<div class="option"><div class="verdict">decoy</div></div><div class="option');
    const run = (carouselize(scSection.openTag, tricky, { strategy: 'compare-options', axis: 'item', perPage: 1 }, 16 / 9, 'split-compare') || []).join('');
    assert.match(run, /UNCLAIMED NOTE/);
  });
  test('each appears once', () => {
    for (const s of ['UNCLAIMED NOTE', 'SECOND QUOTE', verdictText]) assert.equal(run.split(s).length - 1, 1, s);
  });
});

// progress-rows groups bars: a page holds up to `perPage`, spread so no page is a runt, and a
// measured plan (an array of page sizes) sets the pages exactly (fit-everywhere-model.md §18).
test('core: carousel — progress-rows keeps several bars a page and never leaves one alone', () => {
  const bodies = (rec) => carouselize(pgTag, pgInner, rec).filter((p) => /data-split-role="body"/.test(p));
  const bars = (p) => (p.match(/class="progress-row"/g) || []).length;
  assert.deepEqual(bodies({ strategy: 'progress-rows', perPage: 3 }).map(bars), [3, 2]);
  assert.deepEqual(bodies({ strategy: 'progress-rows', perPage: 4 }).map(bars), [3, 2], 'a ceiling of 4 still spreads 5 as 3 + 2, never 4 + 1');
  assert.deepEqual(bodies({ strategy: 'progress-rows', perPage: 3, plan: [2, 3] }).map(bars), [2, 3], 'a measured plan sets the pages');
  assert.equal(carouselize(pgTag, pgInner, { strategy: 'progress-rows', perPage: 5 }), null, 'all five fit one page: no split');
});

// timeline-items groups milestones the way progress-rows groups bars, in date order, and each page
// carries its own spine (fit-everywhere-model.md §18).
test('core: carousel — timeline-items keeps several milestones a page, in order, each page with its spine', () => {
  const bodies = (rec) => carouselize(tlTag, tlInner, rec).filter((p) => /data-split-role="body"/.test(p));
  const dates = (p) => [...p.matchAll(/class="timeline-pill">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(bodies({ strategy: 'timeline-items', perPage: 4 }).map(dates), [['Q1', 'Q2', 'Q3'], ['Q4', 'Q5']]);
  assert.deepEqual(bodies({ strategy: 'timeline-items', perPage: 4, plan: [2, 3] }).map(dates), [['Q1', 'Q2'], ['Q3', 'Q4', 'Q5']]);
  for (const page of bodies({ strategy: 'timeline-items', perPage: 3 })) assert.match(page, /<div class="timeline-spine" role="list">/);
  assert.equal(carouselize(tlTag, tlInner, { strategy: 'timeline-items', perPage: 5 }), null, 'all five fit one page: no split');
});

// The lede's own page (owner, 2026-11-13): when the measured split saw this cover overflow, the plan
// carries `ledePage` and the lede leaves the cover for a page right after it. Without the flag the
// cover keeps its lede and no page is added.
describe('core: carousel — feature-cover with ledePage', () => {
  const plain = carouselize(spSection.openTag, spSection.inner, { strategy: 'feature-cover' });
  const lede = carouselize(spSection.openTag, spSection.inner, { strategy: 'feature-cover', ledePage: true });

  test('without the flag the cover holds the lede and no lede page is emitted', () => {
    assert.match(plain[0], /class="split-feat-lede"/);
    assert.equal(plain.filter((p) => /split-panel-lede/.test(p)).length, 0);
  });

  test('with the flag the lede moves to the page right after the cover, every word kept', () => {
    assert.equal(lede.length, plain.length + 1);
    assert.doesNotMatch(lede[0], /split-feat-lede/);
    assert.match(lede[1], /split-panel-lede/);
    const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const ledeText = text((plain[0].match(/<div class="split-feat-lede">([\s\S]*?)<\/div>/) || [])[1] || '');
    assert.ok(ledeText.length > 0);
    assert.ok(text(lede[1]).includes(ledeText));
    assert.deepEqual(lede.slice(2).map(text), plain.slice(1).map(text), 'the points pages are unchanged');
  });
});

// split-panel `qr` at its seam (owner, 2026-11-06 "split at the seam"; 2026-11-13): no points to page,
// so the feature takes the cover and the code the page after it, but only on a measured plan
// (`atSeam`). Rendered through the real engine, so the panel markup is the one it emits.
describe('core: carousel — feature-cover splits split-panel qr at its seam', () => {
  const { createEngine } = require('../../../lib/engine');
  const src = "---\npalette: indaco\n---\n\n<!-- @meta{class=split-panel qr} -->\n\n`Split-panel qr`\n\n## The payload bullet becomes a code on the panel.\n\nA bare URL auto-resolves; the caption line labels the scan.\n\n- https://example.com/docs\n- Scan for this layout's docs\n";
  const { html } = createEngine().render(src, 'indaco');
  const [qr] = splitSections(html).filter((p) => p.type === 'section');
  const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  test('without a measured seam the slide stays whole', () => {
    assert.equal(carouselize(qr.openTag, qr.inner, { strategy: 'feature-cover' }), null);
  });

  test('with `atSeam` the feature takes the cover and the code the next page, every word kept', () => {
    const parts = carouselize(qr.openTag, qr.inner, { strategy: 'feature-cover', atSeam: true });
    assert.equal(parts.length, 2);
    assert.match(parts[0], /split-panel-cover/);
    assert.match(text(parts[0]), /The payload bullet becomes a code on the panel\./);
    assert.match(text(parts[0]), /A bare URL auto-resolves/);
    assert.match(parts[1], /split-panel-code/);
    assert.match(parts[1], /<figure class="qr-figure"[\s\S]*<svg/);
    assert.match(text(parts[1]), /Scan for this layout's docs/);
  });
});
