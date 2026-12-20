/**
 * Unit: the shared class-directive scan (lib/core/class-directive-scan.mjs) — the
 * ONE reader for every authoring surface that has to answer "what class governs
 * this slide?" without running the render pipeline.
 *
 * The load-bearing test is the last one: the scan is compared against
 * `slideClassSpans` — the reader that IS derived from the engine's own token
 * stream — over every committed deck. A synthetic case list cannot tell you the
 * two agree; a corpus can.
 *
 * See engineering/decisions/2026-08-05-one-class-directive-reader.md.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { slideClassSpans } = require('../../../lib/core/slide-class-spans');
const { recordsToComments } = require('../../../lib/core/meta-door.mjs');
const { splitTopLevel } = require('../../../lib/authoring/slide-split');
const { resolveSplitMode } = require('../../../lib/core/resolve-split');
const scan = require('../../../lib/core/class-directive-scan.mjs');
const { scanWork } = require('../../helpers/work-count');

const { slideClassDirectives, classDirectiveAt } = scan;

const ROOT = path.join(__dirname, '..', '..', '..');
const payloads = (src) => slideClassDirectives(src).map((d) => d.payload);
// A pane layout's words (`columns ratio-60-40`, `rows`) are the slide's LAYOUT, which the engine consumes
// before it resolves a class (lib/core/panes.js, lib/core/pane-spec.js `classLayout`); the scan
// returns the author's raw `_class`, and the linter reads the layout off it itself. So on a slide
// that lays out in panes the engine's class is the payload without them — one known, deliberate
// difference, compared through this rather than tolerated wholesale.
const { classLayout } = require('../../../lib/core/pane-spec');
// The scan returns the class as the author WROTE it, so lint can point at it; the engine-derived
// reader names a compound align class (`align-bottom-right`) as the two classes it renders as
// (lib/core/resolve-align.js). The comparison splits it the same way.
const { expandAlignClasses } = require('../../../lib/core/resolve-align');
const asRendered = (cls) => expandAlignClasses(String(cls || '').split(/\s+/).filter(Boolean)).join(' ');
const sameClass = (scanned, engine) => {
  const s = asRendered(scanned);
  return s === engine || (classLayout(s) !== null && classLayout(s).rest === engine);
};
/**
 * The class an author literally WROTE in a chunk, read without the scanner — the
 * alignment tests below have to compare the scan against something independent of
 * it, or they only prove the scan agrees with itself.
 *
 * Deliberately NOT a regex. A `<!--\s*_?class:…-->` pattern is what CodeQL's
 * `js/bad-tag-filter` reads as an HTML sanitizer missing the `--!>` terminator, and
 * it flagged this line — correctly by its own lights and wrongly here, exactly as it
 * did for the scanner's own comment-end matcher (see `commentCloses` in
 * lib/core/class-directive-scan.mjs). Slicing between the delimiters says the same
 * thing without pretending to filter anything.
 */
const writtenClass = (chunk) => {
  const open = chunk.indexOf('<!--');
  if (open === -1) return '';
  const close = chunk.indexOf('-->', open);
  if (close === -1) return '';
  const inner = chunk.slice(open + 4, close).trim();
  const m = inner.startsWith('_class:') ? inner.slice(7)
    : inner.startsWith('class:') ? inner.slice(6)
      : null;
  return m === null ? '' : m.trim();
};

/**
 * How many sections the ENGINE renders — the oracle for "how many slides is this?".
 * Required lazily so the cheap grammar tests above do not pay for loading it.
 */
const sectionCount = (src) => (require('../../../lib/engine').render(src).html.match(/<section\b/g) || []).length;
const { EXCLUDE_MIRRORS_SHELL } = require('../../helpers/generated-mirrors.js');

const at = (src, lineNo) => {
  const lines = src.split('\n');
  return classDirectiveAt((n) => lines[n - 1], lineNo);
};

describe('class-directive scan — both forms, resolved as the engine resolves them', () => {
  test('a spot `_class:` governs its own slide only', () => {
    const src = '---\nmarp: true\n---\n\n<!-- @meta{layout=kpi} -->\n\n## A\n\n---\n\n## B\n';
    assert.deepEqual(payloads(src), ['', '', 'kpi', '']);
  });

  test('a GLOBAL `class:` carries forward from its own slide to the end', () => {
    const src = ['---', 'marp: true', '---', '', '## A', '', '---', '',
      '<!-- @meta{layout=diagram, class=dark, carry} -->', '', '## B', '', '---', '', '## C', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', '', 'diagram dark', 'diagram dark']);
  });

  test('a spot REPLACES the running global — the whole key, not the tokens it names', () => {
    const src = ['---', 'marp: true', '---', '', '<!-- @meta{layout=diagram, class=dark, carry} -->', '', '## A', '',
      '---', '', '<!-- @meta{layout=closing} -->', '', '## B', '', '---', '', '## C', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', 'diagram dark', 'closing', 'diagram dark']);
  });

  test('a later global replaces an earlier one from its own slide onward', () => {
    const src = ['---', 'marp: true', '---', '', '<!-- @meta{layout=diagram, carry} -->', '', '## A', '',
      '---', '', '<!-- @meta{layout=content, carry} -->', '', '## B', '', '---', '', '## C', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', 'diagram', 'content', 'content']);
  });

  test('the LAST spot on a slide wins, matching the engine overlaying two on one slide', () => {
    const src = '---\nmarp: true\n---\n\n<!-- @meta{layout=kpi} -->\n<!-- @meta{layout=stats} -->\n\n## A\n';
    assert.deepEqual(payloads(src), ['', '', 'stats']);
  });
});

describe('class-directive scan — what is PROSE and not a directive', () => {
  test('a directive quoted mid-sentence does not count', () => {
    // The exact shape from #1383: the real directive is the GLOBAL form, so the
    // old `_class:`-only, first-match regex took the quoted one instead.
    const src = ['---', 'marp: true', '---', '', '<!-- @meta{layout=content, carry} -->', '', '## A', '',
      'The docs write `<!-- @meta{class=zzzz-not-a-component} -->` when they mean "name a layout".', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', 'content']);
  });

  test('a directive inside a fenced code block does not count, and its `---` is not a boundary', () => {
    const src = ['---', 'marp: true', '---', '', '<!-- @meta{layout=content} -->', '', '## A', '',
      '```markdown', '<!-- @meta{layout=kpi} -->', '---', '```', '', 'Still slide one.', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', 'content']);
  });

  test('a tilde fence works too, and a shorter inner fence does not close a longer one', () => {
    const src = ['---', 'marp: true', '---', '', '<!-- @meta{layout=content} -->', '', '~~~~text',
      '~~~', '<!-- @meta{layout=kpi} -->', '~~~~', '', 'Body.', ''].join('\n');
    assert.deepEqual(payloads(src), ['', '', 'content']);
  });

  test('an unknown directive key is not a class directive', () => {
    const src = '---\nmarp: true\n---\n\n<!-- notaclass: kpi -->\n\n## A\n';
    assert.deepEqual(payloads(src), ['', '', '']);
  });

  test('a quoted value is unquoted the way the engine unquotes it', () => {
    const src = '---\nmarp: true\n---\n\n<!-- @meta{layout=kpi, class=dark} -->\n\n## A\n';
    assert.deepEqual(payloads(src), ['', '', 'kpi dark']);
  });

  test('CRLF sources split and resolve identically', () => {
    const lf = '---\nmarp: true\n---\n\n<!-- @meta{layout=kpi} -->\n\n## A\n\n---\n\n## B\n';
    assert.deepEqual(payloads(lf.replace(/\n/g, '\r\n')), payloads(lf));
  });
});

describe('classDirectiveAt — the editor entry point', () => {
  const SRC = ['---', 'marp: true', '---', '', '<!-- @meta{layout=kpi} -->', '', '## A', '',
    '---', '', '<!-- @meta{layout=diagram, carry} -->', '', '## B', '', '---', '', '## C', ''].join('\n');

  test('reports the payload AND the line the winning directive sits on', () => {
    assert.deepEqual(at(SRC, 7), { payload: 'kpi', text: '<!-- @meta{layout=kpi} -->', line: 5 });
  });

  test('a slide governed by a running global points at the GLOBAL\'s line', () => {
    // Where the author has to go to change it — not at their own slide.
    assert.deepEqual(at(SRC, 17), { payload: 'diagram', text: '<!-- @meta{layout=diagram, carry} -->', line: 11 });
  });

  test('null when nothing governs the cursor', () => {
    assert.equal(at('---\nmarp: true\n---\n\n## A\n', 5), null);
  });

  test('a directive BELOW the cursor does not govern it', () => {
    // The contract completion has always had: "the directive above the cursor".
    const src = '---\nmarp: true\n---\n\n## A\n\n<!-- @meta{layout=kpi} -->\n';
    assert.equal(at(src, 5), null);
  });
});

describe('class-directive scan ≡ the engine, over the committed corpus', () => {
  // Every committed DECK — a `.md` whose front matter names `marp`/`theme`/`split`
  // — that carries a class directive at all.
  const decks = execSync(`git ls-files "*.md" ${EXCLUDE_MIRRORS_SHELL}`, { cwd: ROOT, encoding: 'utf8' })
    .trim().split('\n')
    .map((rel) => {
      let src;
      try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return null; }
      const fm = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
      if (!fm || !/^\s*(marp|palette|split):/m.test(fm[1])) return null;
      // A class in either spelling: a directive comment, or a record (the corpus is records since the meta sweep).
      if (!/<!--\s*(?:_?class:|@meta\{)/.test(src)) return null;
      // `legacy`: the same deck in directive comments (the engine's form), which the historical reader below needs.
      return { rel, src, legacy: recordsToComments(src, null, { legacy: true }) };
    })
    .filter(Boolean);

  test('the corpus is big enough for this to mean something', () => {
    assert.ok(decks.length > 200, `expected 200+ decks with a class directive, found ${decks.length}`);
  });

  test('every slide resolves the SAME class the engine-derived reader resolves', () => {
    const wrong = [];
    let compared = 0;
    let skipped = 0;
    let paneSplit = 0;
    let slides = 0;
    for (const { rel, src } of decks) {
      const spans = slideClassSpans(src).spans.map((s) => s.slideClass);
      const scanned = payloads(src).slice(2); // drop the two front-matter chunks
      // A PANE-SPLIT divergence, a second known kind: a deck that cannot lay panes side by side (square, portrait,
      // story, mobile) gives each pane its own page (lib/core/panes.js), which a `^---$` scan cannot see either.
      if (spans.length > scanned.length && /<!--\s*(?:_?pane:|@meta\{pane)/.test(src) && /^size:\s*(?:square|portrait|story|mobile)\b/m.test(src)) {
        paneSplit++;
        continue;
      }
      if (scanned.length !== spans.length) {
        // A BOUNDARY divergence, not a class one — `splitTopLevel`'s `^---$` rule
        // against the engine's full thematic-break + `split: headings` rule. It is
        // the linter's pre-existing slide-NUMBERING gap (every finding's `slide`
        // field is counted from `splitTopLevel`), not something this reader can
        // close, and it is tracked rather than silently tolerated: assert the set
        // stays exactly the two `split: headings` decks it is today.
        skipped++;
        // Every known divergence is heading-split INJECTION: the engine adds a
        // boundary before a slide's 2nd-or-later heading, which a `^---$` scan has
        // no way to see. So the engine must have MORE slides, on a deck resolving
        // to `headings` — anything else would be a divergence of a new kind.
        assert.equal(resolveSplitMode(src), 'headings', `${rel}: divergence on a \`split: rule\` deck`);
        assert.ok(spans.length > scanned.length,
          `${rel}: the engine found FEWER slides (${spans.length}) than the scan (${scanned.length}) — not heading-split injection`);
        continue;
      }
      compared++;
      slides += spans.length;
      for (let i = 0; i < spans.length; i++) {
        if (!sameClass(scanned[i], spans[i])) {
          wrong.push(`${rel} slide ${i + 1}: scan "${scanned[i]}" vs engine "${spans[i]}"`);
        }
      }
    }
    // 3 since 2026-11-09: test/integration/invariants/mark-agreement/fixtures/split-headings.md joined the corpus.
    assert.equal(skipped, 3, 'the boundary-divergence set should stay at the three `split: headings` decks');
    // 2 since 2026-12-14: test/fixtures/facts/decks/panes-media-hidden.md (the deck facts fixtures) joined the corpus.
    assert.equal(paneSplit, 2, 'and the pane-split set at examples/image-pane-story.md and the deck facts panes fixture');
    assert.ok(compared > 200, `expected 200+ comparable decks, compared ${compared}`);
    // Print the live figures so the PR/ADR/CHANGELOG numbers can be re-read off a
    // run instead of transcribed once and left to rot across rebases — every one of
    // them drifted at least once on this branch.
    console.log(`# corpus: ${decks.length} decks with a class directive · ${compared} compared · ${slides} slides · ${skipped} skipped`);
    assert.deepEqual(wrong, [],
      'a slide linted as the wrong component is checked against the wrong contract in BOTH '
      + 'directions — spurious errors on shapes that are fine, silence on shapes that are not');
  });

  test('the reader it replaces gets those slides wrong — the case for the change', () => {
    // Pinned as a DIFFERENCE, not an absence: without it, "0 wrong" above could mean
    // the new reader is right, or that the corpus never exercised the defect.
    //
    // Asserted as a PROPERTY rather than a count — every slide the old regex got
    // wrong is one governed by a running GLOBAL directive, which is the form it
    // could not see. A count would just churn as decks are added.
    // THE HISTORICAL READER, reimplemented WITHOUT its regex.
    //
    // The pattern this module replaces was:
    //
    //     /<!--\s*_class:\s*([^>]+?)\s*-->/
    //
    // and the test's job is to run it over the corpus and show what it gets wrong.
    // Keeping it as a literal is not an option: CodeQL reads any `<!--…-->` pattern
    // as an HTML sanitizer missing the `--!>` terminator (`js/bad-tag-filter`) and
    // fails the PR on it. An inline `// codeql[…]` suppression was tried first and
    // is not honored by this repo's setup, so the literal has to go.
    //
    // Repairing it was never on the table — a fixed "old reader" measures nothing.
    // So this is a faithful re-implementation, and faithful is MEASURED rather than
    // asserted: against the original regex over every chunk of every committed
    // markdown file — 5,717 chunks — the two agree exactly, including the edge where
    // a whitespace-only value makes the lazy `([^>]+?)` capture a single space.
    const oldReaderClass = (chunk) => {
      let i = 0;
      for (;;) {
        const open = chunk.indexOf('<!--', i);
        if (open === -1) return null;
        const close = chunk.indexOf('-->', open + 4);
        if (close === -1) return null;
        const inner = chunk.slice(open + 4, close).replace(/^\s+/, '');
        if (inner.startsWith('_class:')) {
          const rest = inner.slice(7);
          const value = rest.trim();
          // `[^>]` cannot cross a `>`, so a value containing one is not a match here
          // either — the regex would go looking for a later `-->`, and so does this.
          if (value && !value.includes('>')) return value;
          if (!value && rest.length) return ' ';
        }
        i = open + 4;
      }
    };
    // Over each deck's directive-comment form: the corpus is written in records since the meta sweep (slice D), and the
    // historical reader read only comments.
    const wrong = [];
    // The new reader runs on the deck as written (records, the only form the engine reads since the cut, slice E); the
    // historical one on the same deck in comments, the only form it could read. Same slides, so the chunks line up.
    for (const { rel, src: records, legacy: src } of decks) {
      const spans = slideClassSpans(records).spans.map((s) => s.slideClass);
      const chunks = splitTopLevel(src);
      if (chunks.length - 2 !== spans.length) continue;
      for (let i = 2; i < chunks.length; i++) {
        // A deck still written in old comments (one outside the sweep) is read as the engine reads it: as nothing.
        if (/<!--\s*_?class\s*:/.test(splitTopLevel(records)[i] ?? '')) continue;
        if (!sameClass(oldReaderClass(chunks[i]) ?? '', spans[i - 2])) wrong.push({ rel, slide: i - 1, chunk: chunks[i] });
      }
    }
    assert.ok(wrong.length >= 4, `the corpus must exercise the defect, got ${wrong.length}`);
    // The other form the old reader cannot see is a record (`<!-- @meta{layout=…} -->`, record note §15), which the
    // generators now write: a wrong slide must hold one, or sit in a deck with a running global directive.
    const recordOn = (chunk) => /^\s*<!--\s*(?:@meta)?\{/m.test(chunk);
    for (const w of wrong) {
      if (recordOn(w.chunk)) continue;
      const src = decks.find((d) => d.rel === w.rel).legacy;
      assert.match(src, /^\s*<!--\s*class:/m,
        `${w.rel} slide ${w.slide}: the old reader was wrong on a slide with no record, in a deck that uses NO global directive — a different defect`);
    }
    assert.ok(wrong.some((w) => !recordOn(w.chunk)), 'the corpus still exercises the running-global defect, not only records');
  });
});

describe('what counts as the START of a line, against the real engine', () => {
  // A RECORD nested in a container is not read (record note D1): markdown-it opens the `html_block` inside a blockquote
  // or a list item, and the door reads only a top-level one. (The old comment there was read; since the cut, slice E,
  // no comment is.) The
  // reader this module replaced matched those (it ran unanchored over a chunk), so
  // requiring column 0 was narrower than what shipped — and silently, because a
  // slide with no resolved class is skipped by every lint rule.
  //
  // The negative half matters as much: a comment that starts mid-sentence, or under
  // a tab / four-space indent (an indented CODE BLOCK to markdown-it), is prose. That
  // is what closes the quoted-directive defect this module exists for, so it is
  // asserted here rather than assumed.
  const engine = require('../../../lib/engine');
  const CASES = [
    ['> <!-- @meta{layout=kpi} -->', false, 'blockquote'],
    ['>> <!-- @meta{layout=kpi} -->', false, 'nested blockquote, no inner space'],
    ['> > <!-- @meta{layout=kpi} -->', false, 'spaced nested blockquote'],
    ['<!-- @meta{layout=kpi} -->', true, 'plain'],
    ['- <!-- @meta{layout=kpi} -->', false, 'list item'],
    ['* <!-- @meta{layout=kpi} -->', false, 'star list item'],
    ['1. <!-- @meta{layout=kpi} -->', false, 'ordered list item'],
    ['prose <!-- @meta{layout=kpi} -->', false, 'mid-sentence is prose'],
    ['- `<!-- @meta{layout=kpi} -->`', false, 'quoted in inline code is prose'],
    ['\t<!-- @meta{layout=kpi} -->', false, 'tab indent is a code block'],
    ['    <!-- @meta{layout=kpi} -->', false, 'four-space indent is a code block'],
    ['-<!-- @meta{layout=kpi} -->', false, 'no space after the dash is not a list item'],
  ];

  for (const [line, isDirective, label] of CASES) {
    test(`${label}: ${JSON.stringify(line)}`, () => {
      const src = `---\nmarp: true\npalette: indaco\n---\n\n${line}\n\n# A\n`;
      const rendered = ((engine.render(src).html.match(/<section[^>]*\sclass="([^"]*)"/) || [])[1] || '').split(/\s+/);
      const scanned = slideClassDirectives(src).at(-1).payload;
      // The ENGINE is the oracle — assert it first, so a markdown-it change breaks
      // this with a clear message instead of silently re-baselining the scan.
      assert.equal(rendered.includes('kpi'), isDirective, `the engine disagrees about ${label}`);
      assert.equal(scanned === 'kpi', isDirective, `the scan disagrees with the engine about ${label}`);
    });
  }
});

describe('the scan indexes exactly like splitTopLevel — the pairing every caller relies on', () => {
  // THE CONTRACT, and it is load-bearing rather than decorative. Every consumer
  // pairs the two arrays POSITIONALLY:
  //
  //     slides.forEach((slide, idx) => { const dir = directives[idx]; … })
  //
  // so if the lengths ever differ, every slide after the divergence is checked
  // against its NEIGHBOR's class contract — defect #3 in this module's header,
  // arriving through the fix for it. It is unchecked at the call sites, so it is
  // checked here.
  //
  // Both sides now count from `chunkBoundaryLines`, so the pairing is structural
  // rather than two files agreeing by inspection. These cases pin the two shapes
  // that used to break it from opposite directions.
  //
  // The first: a `---` written INSIDE a multi-line comment — an ordinary thing to do
  // when commenting a run of slides out. The engine does not split there (the whole
  // comment is one `html_block`), and neither reader does now; the earlier pair
  // agreed that it DID, which was two copies of the same mistake.
  test('a `---` inside a multi-line comment is not a boundary, on either side', () => {
    const src = [
      '# One', '', '---', '', '<!-- @meta{layout=kpi} -->', '', '## Two', '', '---', '',
      '<!--', 'commented out for now:', '', '---', '', '## Dropped', '', '-->', '',
      '<!-- @meta{layout=quote} -->', '', '## Four', '',
    ].join('\n');
    const dirs = slideClassDirectives(src);
    const chunks = splitTopLevel(src);
    assert.equal(dirs.length, chunks.length,
      'the scan and the splitter must agree on how many slides there are');
    // The ENGINE is the oracle for the NUMBER, so "they agree" cannot mean "they
    // are wrong together" — the failure mode this whole pair used to have.
    assert.equal(chunks.length, sectionCount(src),
      'and both must agree with the number of sections the engine actually renders');
    // …and the pairing must be right, not merely the same length.
    chunks.forEach((chunk, i) => {
      const own = writtenClass(chunk);
      if (!own) return;
      assert.equal(dirs[i].payload, own,
        `chunk ${i} carries \`${own}\` but was paired with \`${dirs[i].payload}\``);
    });
  });

  // The second shape, and the one this module could not see at all until it stopped
  // deciding boundaries itself: a separator the ENGINE breaks on that is not a bare
  // `---`. Every finding after such a line was attributed to the wrong slide.
  const SEPARATORS = [
    ['***', 'asterisk rule'],
    ['___', 'underscore rule'],
    ['- - -', 'spaced dashes'],
    ['--- ', 'a trailing space'],
    ['----', 'four dashes'],
    ['  ---', 'indented two spaces'],
  ];
  for (const [sep, label] of SEPARATORS) {
    test(`a separator written as ${label} pairs the class with its own slide`, () => {
      const src = ['<!-- @meta{layout=kpi} -->', '', '# One', '', sep, '',
        '<!-- @meta{layout=quote} -->', '', '# Two', ''].join('\n');
      const dirs = slideClassDirectives(src);
      const chunks = splitTopLevel(src);
      assert.equal(sectionCount(src), 2, `the engine must break on ${JSON.stringify(sep)}`);
      assert.equal(chunks.length, 2);
      assert.deepEqual(dirs.map((d) => d.payload), ['kpi', 'quote'],
        'the second slide must carry its own class, not the first slide\'s');
    });
  }

  test('a setext underline is a heading, so both readers keep one slide', () => {
    // The divergence of opposite sign: `/^---$/m` split here and the engine does not.
    const src = ['<!-- @meta{layout=kpi} -->', '', 'Interlude', '---', '', 'body', ''].join('\n');
    assert.equal(sectionCount(src), 1, 'a `---` under a paragraph line is a setext underline');
    assert.equal(splitTopLevel(src).length, 1);
    assert.deepEqual(slideClassDirectives(src).map((d) => d.payload), ['kpi']);
  });

  test('every committed deck keeps the two in lockstep', () => {
    // A synthetic case proves the mechanism; the corpus proves nobody has drifted.
    const files = execSync(`git ls-files "*.md" ${EXCLUDE_MIRRORS_SHELL}`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
      .split('\n').filter(Boolean);
    assert.ok(files.length > 500, `expected the full corpus, got ${files.length}`);
    const bad = [];
    for (const rel of files) {
      let src;
      try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { continue; }
      const d = slideClassDirectives(src).length;
      const c = splitTopLevel(src).length;
      if (d !== c) bad.push(`${rel}: ${d} directives vs ${c} chunks`);
    }
    assert.deepEqual(bad, [], 'these decks would have every finding after the divergence mis-attributed');
  });
});

describe('the comment END mirrors markdown-it, not the HTML spec', () => {
  // The HTML spec ends a comment at `--!>` as well as `-->`. markdown-it does NOT
  // (`rules_block/html_block.mjs` pairs `/^<!--/` with a literal `/-->/`), so a
  // directive closed that way is swallowed by the comment and the slide renders as
  // the default component. CodeQL's `js/bad-tag-filter` reads a `-->`-only pattern
  // as an HTML SANITIZER missing a bypass and flags it high-severity; this parse
  // sanitizes nothing (that is DOMPurify at the preview boundary, HARD RULE #22),
  // and "fixing" it toward the spec would put the linter and the renderer back
  // into disagreement — the whole defect #1383 exists to remove.
  //
  // So the agreement is pinned here against the REAL engine rather than asserted
  // in a comment: whatever markdown-it does with `--!>`, this reader does too.
  const engine = require('../../../lib/engine');
  // A record wrapped before its brace closes, so the comment's END sits on a line of its own (the cut, slice E: a
  // record is the only form either reader reads).
  const deck = (close) => `---\nmarp: true\npalette: indaco\n---\n\n<!-- @meta{layout=kpi\n}\n${close}\n\n## Head\n\ntext\n`;
  const sectionClass = (src) => (engine.render(src).html.match(/<section[^>]*\sclass="([^"]*)"/) || [])[1] || '';

  for (const close of ['-->', '--!>']) {
    test(`a directive closed with \`${close}\` reads the same to the scanner and the engine`, () => {
      const src = deck(close);
      const scanned = payloads(src).at(-1);
      const rendered = sectionClass(src).split(/\s+/);
      if (scanned) {
        assert.ok(rendered.includes(scanned), `engine section "${rendered.join(' ')}" must carry the scanned class "${scanned}"`);
      } else {
        assert.ok(!rendered.includes('kpi'),
          'the scanner found no directive, so the engine must not have applied one either');
      }
    });
  }

  test('`--!>` specifically: neither reader closes the comment', () => {
    assert.equal(payloads(deck('--!>')).at(-1), '', 'the scanner must not treat `--!>` as a close');
    assert.ok(!sectionClass(deck('--!>')).split(/\s+/).includes('kpi'), 'and neither does the engine');
    // …while the ordinary spelling does, so the test above is not vacuous.
    assert.equal(payloads(deck('-->')).at(-1), 'kpi');
    assert.ok(sectionClass(deck('-->')).split(/\s+/).includes('kpi'));
  });
});

/** Run `fn` and return how many characters its `-->` searches covered, by wrapping String's indexOf and includes. */
function closeSearchCost(fn) {
  const P = String.prototype;
  const { indexOf, includes } = P;
  let scanned = 0;
  P.indexOf = function (needle, from = 0) {
    const at = indexOf.call(this, needle, from);
    if (needle === '-->') scanned += (at === -1 ? this.length : at + 3) - Math.max(0, from);
    return at;
  };
  P.includes = function (needle, from = 0) {
    if (needle === '-->') scanned += this.length - Math.max(0, from);
    return includes.call(this, needle, from);
  };
  try {
    fn();
  } finally {
    P.indexOf = indexOf;
    P.includes = includes;
  }
  return scanned;
}

describe('cost — this runs on every keystroke', () => {
  test('a full-deck scan is linear work on the deck', () => {
    // The measurement behind lib/core/class-directive-scan.mjs's "why a line scan and not the token stream". What
    // matters is the ORDER of the cost, so the test counts it (HARD RULE #32): the characters every string search and
    // regex covers, about 6 times the deck. Reading the deck off the engine's full token stream covers about 400
    // times it; speed per keystroke belongs to `npm run bench` (HARD RULE #19).
    const src = fs.readFileSync(path.join(ROOT, 'examples/gallery-jargon.md'), 'utf8');
    const lines = src.split('\n').length;
    assert.ok(lines > 500, `expected a substantial deck, got ${lines} lines`);
    const { result, scanned } = scanWork(() => slideClassDirectives(src));
    assert.ok(result.length > 0);
    assert.ok(scanned <= 15 * src.length, `the scan covered ${scanned} characters of a ${src.length}-character deck`);
  });

  test('an UNTERMINATED `<!--` stays linear — the adversarial half of the same cost', () => {
    // The test above times a WELL-FORMED deck, which is the half an attacker does
    // not send. A single unterminated opener makes the multi-line consumption run
    // to EOF; accumulating the buffer and re-scanning ALL of it each iteration made
    // that quadratic — measured at 8s for one stray `<!--` on a 32k-line deck
    // against 5ms clean. The Studio lints untrusted markdown (shared and
    // AI-generated decks) on every keystroke, so this is a hang, not a slow path.
    //
    // COUNTED, not timed (HARD RULE #32). The quadratic path re-searches for `-->` from each opener to the end of
    // the deck, so the test totals the characters every `-->` search covers (`indexOf` and `includes`, the two the
    // scan uses) and holds it to three times the source. A linear scan covers each character one to two times (1.0
    // and 1.7 on these decks); with the parser's search memo removed (docs/src/lib/segno-languages/block.ts
    // `nextClose`), the list of unclosed comments covers 2,501 times its length and fails. It used to divide one timing
    // by another, which failed whenever a CI runner stalled during a 0.05 ms measurement (it ejected #3041 from the
    // merge queue twice).
    const body = 'some ordinary prose line here\n'.repeat(20000);
    for (const src of [`<!-- oops\n${body}`, '- <!-- open\n'.repeat(5000)]) {
      const scanned = closeSearchCost(() => slideClassDirectives(src));
      assert.ok(scanned <= 3 * src.length, `the \`-->\` searches covered ${scanned} characters of a ${src.length}-character deck — the consumption is re-scanning its buffer`);
    }
  });
});

// `classEntries`: every class setting the engine reads, in either spelling (meta-record §15, slice A). The tools that
// counted `_class` comments with their own regex read this, so a deck swept to records reads the same.
describe('classEntries — every class setting, comment or record', () => {
  const { classEntries } = require('../../../lib/core/class-entries.mjs');
  test('a comment deck and its record twin give the same entries, fences skipped', () => {
    const deck = (a, b) => `---\nmarp: true\n---\n\n${a}\n# A\n\n---\n\n${b}\n# B\n\n\`\`\`\n<!-- @meta{class=fenced} -->\n\`\`\`\n`;
    const pick = (es) => es.map(({ slide, value, spot }) => ({ slide, value, spot }));
    const comments = classEntries(deck('<!-- @meta{class=cards dark} -->', '<!-- @meta{class=lead, carry} -->'));
    const records = classEntries(deck('<!-- @meta{layout=cards, class=dark} -->', '<!-- @meta{class=lead, carry} -->'));
    assert.deepEqual(pick(comments), [{ slide: 2, value: 'cards dark', spot: true }, { slide: 3, value: 'lead', spot: false }]);
    assert.deepEqual(pick(records), pick(comments));
    assert.deepEqual(records.map((e) => e.record), [true, true]);
  });
  test('a record that sets no class is no entry', () => {
    assert.deepEqual(classEntries('<!-- @meta{footer="Q3"} -->\n# A\n'), []);
  });
});

// `slideClassValue`: one slide's class as the ENGINE resolves it, for readers (meta-record §15, slice A). Where it
// differs from meta-edit's `readMetaField` (an editor primitive that reads a `_class:` line anywhere in a comment, so
// it can write back to it), it sides with the render.
describe('slideClassValue — one slide, as the engine resolves it', () => {
  const { slideClassValue } = require('../../../lib/core/class-entries.mjs');
  test('a comment, a record, the bare record and last-wins all read as the engine does', () => {
    assert.equal(slideClassValue('<!-- @meta{layout=kpi, class=wide} -->\n# X'), 'kpi wide');
    assert.equal(slideClassValue('<!-- @meta{layout=kpi, footer=Q3} -->\n# X'), 'kpi');
    assert.equal(slideClassValue('<!-- @meta{layout=kpi} -->\n# X'), 'kpi');
    assert.equal(slideClassValue('<!-- @meta{class=a, carry} -->\n<!-- @meta{class=b} -->\n# X'), 'b');
    assert.equal(slideClassValue('<!-- @meta{class=b} -->\n<!-- @meta{layout=a} -->\n# X'), 'a');
    assert.equal(slideClassValue('# no class'), '');
  });
  test('a comment that sets two directives: the engine gives the footer the rest, so there is no class', () => {
    // The engine renders `data-footer="Q3\n_class: kpi"` and no `kpi` class for both of these.
    assert.equal(slideClassValue('<!-- footer: Q3\n_class: kpi -->\n# X'), '');
    assert.equal(slideClassValue('<!--\nfooter: Q3\n_class: kpi\n-->\n# X'), '');
  });
  test('a record shown in inline code, or opened on a later line, sets nothing', () => {
    assert.equal(slideClassValue('Use `<!-- @meta{layout=kpi} -->` like so.\n\n# X'), '');
    assert.equal(slideClassValue('<!--\n@meta{layout=kpi}\n-->\n# X'), '');
  });
});
