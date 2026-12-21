/**
 * The splitter census (#3528 acceptance item 2; engineering/decisions/2026-12-21-lente-code-complete-plan.md §1.3).
 *
 * Every declaration in product code (lib/, docs/src/, and the CLI's root files such as lattice.js) under a census name (NAMES below: the names the splitters and
 * counters go by) is listed with what it does today. It finds by name, not by behavior: a cutter under a new name
 * passes, so a reviewer of a new splitter names it from this list, and the list grows when a new name turns up.
 *
 *   cuts     cuts the deck itself; `retire` names the plan's PR that deletes it or makes it read Lente
 *   reads    reads Lente's views or the kernel's one splitter; `via` names the call its body must make
 *   kernel   IS the kernel's one splitter (lib/core/slide-boundaries.mjs)
 *   kept     cuts on purpose, with the reason
 *   other    the name means something else (a comma splitter, an HTML section splitter, a variable)
 *
 * The test fails on a declaration the table does not list (a new splitter must say what it is), on an entry whose
 * declaration is gone (a retiring PR deletes its row), and on a `reads` entry whose body no longer makes its `via` call.
 * `cuts` is the number the plan drives to zero; PRs 2 to 4 each remove their rows.
 */

const { ROOT } = require('../../helpers/decks.js');
const { execFileSync } = require('node:child_process');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const NAMES =
  'split(?:Slides|Deck|TopLevel|SourceToSections|SlideChunks|Sections)|count(?:Slides|Pages)|slideCount(?:Of)?|renderedCount|parseSlides|deckSlides|sliceSlide|slideRanges|foldPaneSplits|paneSplitCounts|shownPaneCounts|deckPageCount|slideTexts|writtenTexts|pageRuns';
// A declaration: `function x(`, `const x =`, an object or class method `x(…) {`, or a property `x: function` / `x: (…) =>`.
const DECL = new RegExp(
  `(?:\\bfunction\\s+|\\b(?:const|let|var)\\s+)(${NAMES})\\b\\s*[=(:<]|^[ \\t]*(?:async\\s+|static\\s+)*(${NAMES})\\s*\\([^)\\n]*\\)\\s*(?::[^{\\n]+)?\\{|\\b(${NAMES})\\s*:\\s*(?:async\\s+)?(?:function\\b|\\([^)\\n]*\\)\\s*=>)`,
  'gm',
);
const SKIP = /\.test\.|\.spec\.|\.generated\.|\.d\.ts$|(^|\/)(dist|vendor)\/|\.min\./;

/** `file#name` → what it is. A file may declare a name more than once; one row covers every declaration. */
const CENSUS = {
  // cuts: none left; the plan's PRs 2 to 4 retired them all
  // reads: Lente's views or the kernel's splitter
  'lib/core/lente-host.mjs#pageRuns': { is: 'reads', via: 'rendered(doc' },
  'docs/src/components/studio/studio-store.ts#slideCount': { is: 'reads', via: 'deckPageCount(' },
  'docs/src/components/studio/coach/coach-core.ts#countSlides': { is: 'reads', via: 'deckPageCount(' },
  'docs/src/components/studio/deck-ops.ts#renderedCount': { is: 'reads', via: 'buildDeckIndex(' },
  'docs/src/components/studio/deck-ops.ts#slideCount': { is: 'reads', via: 'buildDeckIndex(' },
  'docs/src/components/studio/ShareSheet.tsx#slideCount': { is: 'reads', via: 'buildDeckIndex(' },
  'docs/src/lib/deck-lint.ts#splitSlides': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/lib/deck-lint.ts#slideRanges': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/components/studio/ai/mastro-edits.js#slideCount': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/components/studio/ai/mastro-edits.js#sliceSlide': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/components/studio/mastro-agent.ts#deckSlides': { is: 'reads', via: 'slideTexts(' },
  'docs/src/components/studio/ai/mastro-edits.js#slideTexts': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/components/studio/coach/coach-core.ts#writtenTexts': { is: 'reads', via: 'writtenSlideSpans(' },
  'docs/src/components/studio/present/rehearsal.js#parseSlides': { is: 'reads', via: 'pages(' },
  'docs/src/lib/deck-outline/deck-outline.ts#deckPageCount': { is: 'reads', via: 'pages(' },
  'docs/src/playground/galleries.mjs#slideCount': { is: 'reads', via: 'pages(openDeck(' },
  'lib/authoring/review-core.js#splitSlides': { is: 'reads', via: 'splitTopLevel' },
  // kernel
  'lib/core/slide-boundaries.mjs#splitSlideChunks': { is: 'kernel' },
  'lib/core/slide-boundaries.mjs#splitTopLevel': { is: 'kernel' },
  // kept on purpose
  'lib/exemplars/tier-filter.js#splitDeck': { is: 'kept', why: 'runs in the 4 KB exemplar-core browser bundle on our own LF exemplars (spine §9 slice 3)' },
  // other meanings
  'docs/src/components/studio/mastro-agent.ts#sliceSlide': { is: 'other', why: 'a lazily bound import of mastro-edits' },
  'docs/src/components/landing/VenueDemo.tsx#splitSlides': { is: 'other', why: 'a list of demo decks' },
  'docs/src/components/landing/VenueDemo.tsx#splitDeck': { is: 'other', why: 'a demo deck' },
  'docs/src/components/landing/engine-facts.ts#splitDeck': { is: 'other', why: 'a demo deck' },
  'docs/src/lib/lente/registry.ts#splitTopLevel': { is: 'other', why: 'splits an inline map on its top-level commas' },
  'lib/core/pdf-compose/read-slide.mjs#splitTopLevel': { is: 'other', why: 'splits a computed CSS list on its top-level commas' },
  'docs/src/lib/ordito/sections.ts#splitSections': { is: 'other', why: 'splits rendered HTML into its <section> pieces' },
  'docs/src/playground/preview-virtual.js#splitSections': { is: 'other', why: 'splits rendered HTML into its <section> pieces' },
  'docs/src/components/studio/narration-projection.ts#splitSections': { is: 'other', why: 'the type of the lazily loaded HTML section splitter' },
  'docs/src/playground/single-slide-render.ts#slideCount': { is: 'other', why: 'an option the caller passes in' },
  'docs/src/components/studio/mastro-agent.ts#slideTexts': { is: 'other', why: 'a lazily bound import of mastro-edits' },
  'docs/src/components/studio/share-export.ts#slideTexts': { is: 'other', why: 'narration lines per page, from mergeNarration' },
  'lattice.js#slideTexts': { is: 'other', why: 'narration lines per page, destructured from resolveReadAlong' },
};

/** Every declaration of a census name in tracked product code: `file#name` → the text from each declaration on. */
function declarations(files = trackedSources(), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')) {
  const out = new Map();
  for (const file of files) {
    const text = read(file);
    for (const m of text.matchAll(DECL)) {
      const key = `${file}#${m[1] || m[2] || m[3]}`;
      const body = text.slice(m.index, m.index + 1200);
      out.set(key, [...(out.get(key) || []), body]);
    }
  }
  return out;
}

function trackedSources() {
  return execFileSync('git', ['ls-files', '--', 'lib/**', 'docs/src/**', ':(glob)*.js', ':(glob)*.mjs'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(js|mjs|cjs|ts|tsx)$/.test(f) && !SKIP.test(f));
}

/** What the census finds wrong: unlisted declarations, stale rows, `reads` rows that stopped reading. */
function problems(found, census = CENSUS) {
  const out = [];
  for (const key of found.keys()) if (!census[key]) out.push(`unlisted: ${key} cuts or counts slides under a census name; add its row`);
  for (const [key, row] of Object.entries(census)) {
    const bodies = found.get(key);
    if (!bodies) {
      out.push(`stale: ${key} is gone; delete its row${row.retire ? ` (${row.retire} retired it)` : ''}`);
      continue;
    }
    if (row.is === 'reads' && !bodies.some((b) => b.includes(row.via))) out.push(`stopped reading: ${key} no longer calls ${row.via}`);
  }
  return out;
}

describe('the splitter census', () => {
  const found = declarations();

  test('every slide splitter and page counter in product code is listed, and every row is current', () => {
    assert.deepEqual(problems(found), []);
  });

  test('the cutters left, by the PR that retires them', () => {
    const cuts = Object.entries(CENSUS).filter(([, r]) => r.is === 'cuts');
    const byPr = {};
    for (const [key, r] of cuts) (byPr[r.retire] ||= []).push(key.split('#')[1]);
    // 11 on 2026-12-21 (the plan's baseline); PR 2 (#4433) retired two, PR 3 five, PR 4 the last four. Only Lente cuts a
    // deck now: a new cutter is a new row with its reason, never a quiet `cuts`.
    assert.equal(cuts.length, 0);
    assert.deepEqual(Object.keys(byPr), []);
  });

  // The failing arms (HARD RULE #34): each kind of drift the census exists to catch produces a finding.
  test('failing arm: a new splitter, a stale row and a reader that stopped reading are each caught', () => {
    const fake = {
      'lib/core/new-cutter.js': 'function splitSlides(src) { return src.split(/^---$/m); }\n',
      'lib/core/new-method.js': 'const api = {\n  countPages(src) {\n    return 1;\n  },\n  slideCount: (src) => 2,\n};\n',
      'docs/src/components/studio/studio-store.ts': 'export function slideCount(source) { return source.split("---").length; }\n',
    };
    const got = problems(declarations(Object.keys(fake), (f) => fake[f]));
    assert.ok(got.includes('unlisted: lib/core/new-cutter.js#splitSlides cuts or counts slides under a census name; add its row'));
    assert.ok(got.includes('unlisted: lib/core/new-method.js#countPages cuts or counts slides under a census name; add its row'));
    assert.ok(got.includes('unlisted: lib/core/new-method.js#slideCount cuts or counts slides under a census name; add its row'));
    assert.ok(got.includes('stopped reading: docs/src/components/studio/studio-store.ts#slideCount no longer calls deckPageCount('));
    assert.ok(got.includes('stale: lib/core/lente-host.mjs#pageRuns is gone; delete its row'));
    // A retiring PR's row that outlives its declaration names the PR (no `cuts` row is left, so a fake one stands in).
    const retired = problems(new Map(), { 'lib/core/old-cutter.js#splitDeck': { is: 'cuts', retire: 'PR 9' } });
    assert.deepEqual(retired, ['stale: lib/core/old-cutter.js#splitDeck is gone; delete its row (PR 9 retired it)']);
  });
});
