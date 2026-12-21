#!/usr/bin/env node
/**
 * Run the LFM shared test cases (spec/conformance/lfm/) against the reference
 * implementation — the Lattice engine for L1 and a plain CommonMark parser for L0.
 * The cases are the shared part: JSON, written against the spec, so a second
 * implementation can run the same folder with its own adapter. This file is OUR
 * adapter; spec/conformance/lfm/README.md is the format.
 *
 * The linter's own cases (L2, the exact findings Lattice's linter emits) live in
 * test/fixtures/lint-cases/, in the same format: rule IDs belong to the linter,
 * not to the spec (owner, 2026-12-05). A case there with no `.md` of its own reads
 * the spec case's deck of the same name.
 *
 *   node tools/lfm-conformance.js            # run every case, print a table
 *   node tools/lfm-conformance.js <name>…    # run the named cases only
 *
 * Exit 1 when any case fails. The unit tier runs the same cases
 * (test/unit/spec/lfm-conformance.test.js), plus a failing arm.
 */


const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const MarkdownIt = require('markdown-it');
const { RESERVED_FINISH_AXIS_WORDS } = require('../lib/finishes/finish-axes.js');

const ROOT = path.join(__dirname, '..');
const CASES_DIR = path.join(ROOT, 'spec', 'conformance', 'lfm');
const LINT_DIR = path.join(ROOT, 'test', 'fixtures', 'lint-cases');
const DRAWINGS = ['sketch-headings', 'sketch'];

let engine;
let lint;
let notes;
let grammar;
let lente;
let splitTopLevel;
function load() {
  if (engine) return;
  engine = require('../lib/engine');
  lente = require('@laticent/lente');
  // Lattice's carrier, as every Lattice surface installs it (docs/src/lib/lente-host.ts): a tag is the record's `lens`.
  lente.setLensTagCarrier(require('../lib/core/lens-carrier.mjs').recordLensCarrier);
  ({ splitTopLevel } = require('../lib/authoring/slide-split.js'));
  lint = require('../lib/authoring/lint.js');
  notes = require('../lib/authoring/notes-core.js');
  grammar = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'docs', 'grammar.json'), 'utf8'));
}

/** Every case in the folder: `<name>.md` beside `<name>.json`, or a `<name>.json` table whose
 *  `rows` each carry their own deck. */
// The LFM version the reference implementation follows. A case whose `until` is at or below it pins behavior a later
// version changed, so it is kept for an older implementation and not run here. LFM 1.0 is the first ratified version
// and no case carries `until` yet. spec/conformance/lfm/README.md § A case.
const REFERENCE_SPEC = 'LFM-1.0';
const specNumber = (v) => String(v).replace(/^LFM-/, '').split('.').map(Number);
const atOrBelow = (a, b) => {
  const [x, y] = [specNumber(a), specNumber(b)];
  return x[0] < y[0] || (x[0] === y[0] && (x[1] ?? 0) <= (y[1] ?? 0));
};

function listCases(dir = CASES_DIR) {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .filter((name) => deckPath(dir, name) || Array.isArray(readJson(dir, name).rows))
    .filter((name) => {
      const until = readJson(dir, name).until;
      return !until || !atOrBelow(until, REFERENCE_SPEC);
    })
    .sort();
}

const readJson = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));

/** A case's deck: its own `.md`, or, for a lint case, the spec case's deck of the same name. */
function deckPath(dir, name) {
  for (const d of dir === CASES_DIR ? [dir] : [dir, CASES_DIR]) {
    const md = path.join(d, `${name}.md`);
    if (fs.existsSync(md)) return md;
  }
  return null;
}

function readCase(name, dir = CASES_DIR) {
  const md = deckPath(dir, name);
  return { name, source: md ? fs.readFileSync(md, 'utf8') : null, expect: readJson(dir, name) };
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();

// ── L0: what a Lattice-unaware CommonMark host shows ────────────────────────
// A GFM host special-cases YAML front matter, so the adapter drops it first.
function l0(source) {
  const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const html = new MarkdownIt('commonmark').render(body);
  const doc = new JSDOM(html).window.document;
  return {
    text: text(doc.body),
    rules: doc.querySelectorAll('hr').length,
    codeBlocks: [...doc.querySelectorAll('pre > code')].map((c) => (c.className.match(/language-(\S+)/) || [])[1] || ''),
  };
}

// ── L1: the structure the reference renderer resolves ──────────────────────
function lensOf(slideSource) {
  const { include, exclude } = lente.parseSlideTags(slideSource);
  return { include: [...include].sort(), exclude: [...exclude].sort() };
}

function answerOf(li) {
  const markers = grammar.stateMarkers;
  for (const m of Object.values(markers)) if (li.classList.contains(m.semantic) && li.classList.contains('state')) return m.answer;
  return null;
}

function cardsOf(stage) {
  const list = stage.querySelector(':scope > ul, :scope > ol');
  if (!list) return [];
  return [...list.children].filter((li) => li.tagName === 'LI').map((li) => {
    const nested = li.querySelector(':scope > ul, :scope > ol');
    const own = [...li.childNodes].filter((n) => n !== nested).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    return { title: own, body: nested ? [...nested.children].map(text) : [] };
  });
}

// The inline notation (§3.6), in document order. A pill's icon has no name in the output, so
// the adapter reports `icon: true` and a case that names the icon checks only that there is one.
const INLINE = '.lat-pill, .lat-state, .lat-spark, .lat-icon, code';
function inlineOf(section) {
  return [...section.querySelectorAll(INLINE)]
    .filter((el) => !el.closest('pre') && !el.parentElement.closest(INLINE))
    .map((el) => {
      if (el.matches('.lat-pill')) {
        const item = { kind: 'pill', label: text(el), shape: el.getAttribute('data-shape'), color: el.getAttribute('data-c') };
        if (el.querySelector('.lat-pill-icon')) item.icon = true;
        return item;
      }
      if (el.matches('.lat-state')) return { kind: 'mark', answer: answerOf(el) };
      if (el.matches('.lat-spark')) return { kind: 'spark', type: el.getAttribute('data-type') };
      if (el.matches('.lat-icon')) return { kind: 'icon', name: el.getAttribute('data-icon') };
      return { kind: 'code', text: el.textContent };
    });
}

// A slide's own source, for the tags the engine reads from source rather than renders (§2.4).
// The split is at `---` only, which matches the render whenever a case divides its slides that
// way or has one slide.
function slideSources(source, count) {
  const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '');
  if (count === 1) return [body];
  const chunks = splitTopLevel(source);
  return /^---\r?\n/.test(source) ? chunks.slice(2) : chunks;
}

function l1(source) {
  const out = engine.render(source, {});
  const html = typeof out === 'string' ? out : out.html;
  const doc = new JSDOM(html).window.document;
  const sections = [...doc.querySelectorAll('article.lattice > section')];
  const sources = slideSources(source, sections.length);
  const first = sections[0];
  // The finish NAME: a `finish-<word>` class that is not a strength or mask token (`finish-40`, `finish-clear`).
  const isName = (c) => c.startsWith('finish-') && !RESERVED_FINISH_AXIS_WORDS.includes(c.slice('finish-'.length));
  const finish = first ? ([...first.classList].find(isName) || 'finish-none').slice('finish-'.length) : 'none';
  const logo = first?.querySelector(':scope > img.deck-logo')?.getAttribute('src') ?? null;
  return {
    deck: {
      drawing: (first && DRAWINGS.find((m) => first.classList.contains(m))) || 'clean',
      finish,
      logo,
    },
    html,
    slides: sections.map((s, i) => {
      const tokens = (s.getAttribute('data-class') || '').split(/\s+/).filter(Boolean);
      const stage = s.querySelector('.cell-stage') || s;
      const items = [...stage.querySelectorAll(':scope > ul > li, :scope > ol > li')];
      return {
        component: tokens[0] ?? null,
        modifiers: tokens.slice(1),
        cards: cardsOf(stage),
        states: items.map(answerOf),
        fences: [...s.querySelectorAll('[data-lattice-hydrate]')].map((e) => e.getAttribute('data-lattice-hydrate').replace(/-/g, '')),
        // The four notes (LFM-1.0 §2.4), each joined as the reference joins it; null where the slide has none.
        notes: (({ note, say, description, handout }) => ({ note, say, alt: description, handout }))(notes.slideNoteRecord([s.outerHTML])[0]),
        inline: inlineOf(s),
        lens: lensOf(sources[i] ?? ''),
      };
    }),
  };
}

// ── L2: the findings the reference linter emits ─────────────────────────────
function l2(source) {
  return lint.lintText(source).map((f) => ({ rule: f.rule, severity: f.severity, slide: f.slide }));
}

/** Run one case; return the list of failures (empty = pass). A table case runs each row. */
function runCase(c) {
  load();
  if (Array.isArray(c.expect.rows)) {
    return c.expect.rows.flatMap((row) => runCase({ name: row.name, source: row.source, expect: { spec: c.expect.spec, ...row } }).map((f) => `[${row.name}] ${f}`));
  }
  const fails = [];
  const { L0, L1, L2 } = c.expect;
  if (L0) {
    const got = l0(c.source);
    for (const s of L0.visible || []) if (!got.text.includes(s)) fails.push(`L0: "${s}" is not visible`);
    for (const s of L0.hidden || []) if (got.text.includes(s)) fails.push(`L0: "${s}" is visible`);
    if (L0.rules !== undefined && got.rules !== L0.rules) fails.push(`L0: ${got.rules} rules, expected ${L0.rules}`);
    if (L0.codeBlocks && !sameJson(got.codeBlocks, L0.codeBlocks)) fails.push(`L0: code blocks ${JSON.stringify(got.codeBlocks)}, expected ${JSON.stringify(L0.codeBlocks)}`);
  }
  if (L1) {
    const got = l1(c.source);
    for (const s of L1.absent || []) if (got.html.includes(s)) fails.push(`L1: "${s}" reaches the rendered output`);
    if (L1.slideCount !== undefined && got.slides.length !== L1.slideCount) fails.push(`L1: ${got.slides.length} slides, expected ${L1.slideCount}`);
    for (const [k, v] of Object.entries(L1.deck || {})) {
      if (!sameJson(got.deck[k], v)) fails.push(`L1: deck.${k} is ${JSON.stringify(got.deck[k])}, expected ${JSON.stringify(v)}`);
    }
    (L1.slides || []).forEach((want, i) => {
      const slide = got.slides[i];
      if (!slide) { fails.push(`L1: slide ${i + 1} is missing`); return; }
      for (const [k, v] of Object.entries(want)) {
        if (!sameJson(slide[k], v)) fails.push(`L1: slide ${i + 1} ${k} is ${JSON.stringify(slide[k])}, expected ${JSON.stringify(v)}`);
      }
    });
  }
  if (L2) {
    const got = l2(c.source);
    const key = (f) => `${f.rule}|${f.severity}|${f.slide}`;
    const want = (L2.findings || []).map(key).sort();
    // Every case is written in LFM 1.0's spelling (records, the four notes), so an old-spelling finding here is real.
    const have = got.map(key).sort();
    if (!sameJson(want, have)) fails.push(`L2: findings ${JSON.stringify(have)}, expected ${JSON.stringify(want)}`);
  }
  return fails;
}

module.exports = { CASES_DIR, LINT_DIR, REFERENCE_SPEC, listCases, readCase, runCase };

if (require.main === module) {
  const names = process.argv.slice(2);
  const cases = names.length
    ? names.map((n) => (n.startsWith('lint/') ? { ...readCase(n.slice(5), LINT_DIR), name: n } : readCase(n)))
    : [...listCases().map((n) => readCase(n)), ...listCases(LINT_DIR).map((n) => ({ ...readCase(n, LINT_DIR), name: `lint/${n}` }))];
  let failed = 0;
  for (const c of cases) {
    const fails = runCase(c);
    const levels = c.expect.rows ? `${c.expect.rows.length} rows` : ['L0', 'L1', 'L2'].filter((l) => c.expect[l]).join(' ');
    console.log(`${fails.length ? 'FAIL' : 'pass'}  §${c.expect.section.padEnd(4)} ${levels.padEnd(9)} ${c.name}`);
    for (const f of fails) console.log(`        ${f}`);
    if (fails.length) failed += 1;
  }
  console.log(`\n${cases.length - failed}/${cases.length} cases pass`);
  process.exit(failed ? 1 : 0);
}
