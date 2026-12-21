/**
 * `title-missing` (lib/authoring/slide-titles.js, run through lib/authoring/lint-core.js): every slide and every pane
 * has a title (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4). A slide's is its heading, a pane's
 * its `###`; with neither, a `title` in the record. The rule warns on a slide or pane with neither, offers a guess a
 * person confirms (never autofixable, so Fix all skips it), and `applyTitle` writes the confirmed title.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = require('../../../lib/authoring/lint-core.js');
const { buildVocab } = require('../../../lib/authoring/lint');
const { loadAll } = require('../../../lib/components');

const { findTitleMissing, titleGuess, lintTextWith, fixAllDetailed } = core;
// The writer lives outside the lint core (docs/src/components/studio/slide-title-edit.mjs, loaded by the Studio on Done); it reads the
// lint's pane catalog, as the Studio hands it in.
const edit = require('../../../docs/src/components/studio/slide-title-edit.mjs');
const applyTitle = (src, f, title) => edit.applyTitle(src, f, title, { specs: core.PANE_SPEC });
const { setTitleField } = edit;
const vocab = buildVocab(loadAll(path.join(__dirname, '../../../lib/components')));
const deck = (...slides) => `---\ntheme: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;
const lint = (src) => lintTextWith(src, vocab).filter((f) => f.rule === 'title-missing');

const QUOTE = '<!-- @meta{layout=quote, lens=brief} -->\n\n> The signal was always there. We just did not look.\n\n— Mara Okafor, artistic director';
const PANES = '<!-- @meta{layout=columns, lens=brief} -->\n\n## Two panes\n\n<!-- @meta{pane=list} -->\n\n- Services crossed licenses in March\n- Support held flat\n\n<!-- @meta{pane=table} -->\n\n### By region\n\n| Region | Q3 |\n| --- | --- |\n| EMEA | 5.3 |';

test('a slide with no heading and no record title warns, with a guess', () => {
  const f = lint(deck('## A titled slide\n\nBody.', QUOTE));
  assert.equal(f.length, 1);
  assert.equal(f[0].slide, 2);
  assert.equal(f[0].severity, 'warning');
  assert.equal(f[0].input, 'title');
  assert.equal(f[0].guess, 'Mara Okafor, artistic director');
  assert.equal(f[0].pane, undefined);
  assert.match(f[0].fix, /title=Mara Okafor, artistic director/);
});

test('a heading or a record title clears it, and a heading inside a fence or a comment does not', () => {
  const LENS = '<!-- @meta{lens=brief} -->\n\n';
  assert.equal(lint(deck(`${LENS}## Heading\n\nBody.`)).length, 0);
  assert.equal(lint(deck(QUOTE.replace('layout=quote', 'layout=quote, title=Customer voice'))).length, 0);
  assert.equal(lint(deck(`${LENS}\`\`\`md\n## Not a heading\n\`\`\`\n\nBody.`)).length, 1);
  assert.equal(lint(deck(`${LENS}<!--\n## Not a heading\n-->\n\nBody.`)).length, 1);
  // An empty title is no title.
  assert.equal(lint(deck(QUOTE.replace('layout=quote', 'layout=quote, title=""'))).length, 1);
});

test('a pane with no ### and no record title warns; a pane titled either way does not', () => {
  const f = lint(deck(PANES));
  assert.equal(f.length, 1);
  assert.equal(f[0].pane, 0);
  assert.equal(f[0].classToken, 'list');
  assert.equal(f[0].line, '<!-- @meta{pane=list} -->');
  assert.equal(f[0].guess, 'Services crossed licenses in March');
  assert.equal(lint(deck(PANES.replace('pane=list', 'pane=list, title=Revenue mix'))).length, 0);
});

test("a pane's record title is the pane's, never the slide's", () => {
  const untitledSlide = '<!-- @meta{layout=columns, lens=brief} -->\n\n<!-- @meta{pane=list, title=Revenue mix} -->\n\n- One\n\n<!-- @meta{pane=content, title=Notes} -->\n\nTwo';
  const f = lint(deck(untitledSlide));
  assert.equal(f.length, 1);
  assert.equal(f[0].pane, undefined);
});

test('the guess takes the eyebrow, then the layout label, then the opening words cut to six', () => {
  assert.equal(titleGuess('`Net revenue retention · FY26`\n\n- 128%\n  - Up from 112%', { layout: 'big-number' }), 'Net revenue retention · FY26');
  assert.equal(titleGuess('- 128%\n  - Up from 112%', { layout: 'big-number' }), '128% · Up from 112%');
  assert.equal(titleGuess('- Ada Slide `name`\n- Founder `title`', { layout: 'contact' }), 'Ada Slide');
  assert.equal(titleGuess('> It made us unable to pretend.\n\n`Head of Product · month five`', { layout: 'split-panel' }), 'Head of Product · month five');
  assert.equal(titleGuess('> The signal was always there. We just did not look.', { layout: 'quote' }), 'The signal was always there. We…');
  assert.equal(titleGuess('![A figure by a lake](lake.jpg)', { layout: 'image' }), 'A figure by a lake');
});

test('a guess is offered only when good: one to eight words, not another title in the deck', () => {
  // An attribution past eight words falls through to the opening words.
  const long = '> Short quote here.\n\n— Head of Product, Pilot Team 3, in a retrospective where we decided';
  assert.equal(titleGuess(long, { layout: 'quote' }), 'Short quote here.');
  assert.equal(titleGuess('Revenue by line', { taken: new Set(['revenue by line']) }), null);
  assert.equal(titleGuess('```mermaid\nflowchart LR\n  A --> B\n```'), null);
  // A `— ` note with no quotation above it is the slide's closing note, never a name.
  assert.equal(titleGuess('- Northwind leads\n\n— Rim labels grew', { layout: 'list' }), 'Northwind leads');
  // The guess avoids a title the deck already uses.
  const f = lint(deck('## Mara Okafor, artistic director', QUOTE));
  assert.equal(f[0].guess, 'The signal was always there. We…');
});

test('never autofixable, so Fix all leaves it', () => {
  const src = deck(QUOTE);
  const f = lint(src);
  assert.equal(f[0].autofixable, undefined);
  assert.equal(core.applyFix(src, f[0], vocab), null);
  const fixed = fixAllDetailed(src, vocab).text ?? src;
  assert.equal(lint(fixed).length, 1);
});

test('applyTitle writes the slide record, and the warning clears', () => {
  const src = deck('## First', QUOTE);
  const [f] = lint(src);
  const out = applyTitle(src, f, 'Customer voice');
  assert.match(out, /<!-- @meta\{layout=quote, lens=brief, title=Customer voice\} -->/);
  assert.equal(lint(out).length, 0);
  // Everything else is untouched.
  assert.equal(out.replace(', title=Customer voice', ''), src);
});

test('applyTitle adds a record to a slide that has none, and keeps the title on one line', () => {
  // A slide with no record is in no lens, so it never warns: take the finding from a lensed copy of the same slide.
  const src = deck('> A quote with no record.\n\n— Ada Slide');
  assert.equal(lint(src).length, 0);
  const [f] = lint(deck('<!-- @meta{lens=brief} -->\n\n> A quote with no record.\n\n— Ada Slide'));
  const out = applyTitle(src, f, '  Ada\nSlide  ');
  assert.match(out, /<!-- @meta\{title=Ada Slide\} -->\n/);
  assert.equal(applyTitle(src, f, '   '), null);
});

test("applyTitle writes a pane's title into the pane's record, never the slide's", () => {
  const src = deck(PANES);
  const [f] = lint(src);
  const out = applyTitle(src, f, 'Revenue mix');
  assert.match(out, /<!-- @meta\{pane=list, title=Revenue mix\} -->/);
  assert.match(out, /<!-- @meta\{layout=columns, lens=brief\} -->/);
  assert.equal(lint(out).length, 0);
});

test('applyTitle refuses a finding the text no longer holds', () => {
  const src = deck(PANES);
  const [f] = lint(src);
  assert.equal(applyTitle(src, { ...f, slide: 9 }, 'X'), null);
  assert.equal(applyTitle(deck('## Now titled\n\nNo panes.'), f, 'X'), null);
});

test("a record title is never drawn: it is only the slide's aria-label", () => {
  const { render } = require('../../../lib/engine');
  const r = render(deck(QUOTE.replace('layout=quote', 'layout=quote, title=Customer voice')));
  const html = typeof r === 'string' ? r : r.html;
  // The one place it appears is the section's accessible name (design/editorial.md §One title per slide).
  assert.equal(html.split('Customer voice').length - 1, 1);
  assert.match(html, /<section[^>]*aria-label="Customer voice"/);
  assert.doesNotMatch(html, /data-title/);
});

test('findTitleMissing needs no vocab and runs on text alone', () => {
  assert.equal(findTitleMissing(deck(QUOTE)).length, 1);
});

test("two panes' record titles are not a repeated key; two slide record titles still are", () => {
  const both = deck(PANES.replace('pane=list', 'pane=list, title=Revenue mix').replace('<!-- @meta{pane=table} -->\n\n### By region', '<!-- @meta{pane=table, title=By region} -->'));
  assert.equal(lintTextWith(both, vocab).filter((f) => f.classToken === 'meta-repeated-key').length, 0);
  const twice = deck('<!-- @meta{layout=quote, title=A} -->\n<!-- @meta{title=B} -->\n\n> Quote.');
  assert.equal(lintTextWith(twice, vocab).filter((f) => f.classToken === 'meta-repeated-key').length, 1);
});

test('setTitleField edits a record in place, replaces an earlier title, and refuses a non-record', () => {
  assert.equal(setTitleField('<!-- @meta{pane=list} -->', 'Revenue mix'), '<!-- @meta{pane=list, title=Revenue mix} -->');
  assert.equal(setTitleField('<!-- @meta{layout=quote, title=Old} -->', 'New'), '<!-- @meta{layout=quote, title=New} -->');
  assert.equal(setTitleField('', 'A, B'), '<!-- @meta{title="A, B"} -->');
  assert.equal(setTitleField('<!-- just a note -->', 'X'), null);
  assert.doesNotMatch(setTitleField('', 'ends --> here'), /--> here/);
});

test('a slide whose heading an unterminated comment swallowed reports the comment, not a missing title', () => {
  const src = deck('<!-- @meta{layout=content}\n\n## A heading the comment ate\n\nBody.');
  assert.equal(lint(src).length, 0);
  assert.ok(lintTextWith(src, vocab).some((f) => f.rule === 'unterminated-comment'));
});

test("a pane's ### is that pane's heading, never the slide's title", () => {
  // One slide, one title: its own heading above the panes (design/editorial.md §One title per slide, one heading per pane).
  const panesOnly = '<!-- @meta{columns, lens=brief} -->\n\n### Before\n\n- 1,240 tickets\n\n### After\n\n- 610 tickets';
  const f = lint(deck(panesOnly));
  assert.deepEqual(f.map((x) => [x.slide, x.pane ?? null]), [[1, null]]);
  // The suggestion never takes a pane's words: the slide has none of its own, so the last step names it.
  assert.equal(f[0].guess, 'Columns · slide 1');
  // A heading above the panes is the slide's title, and clears it.
  assert.equal(lint(deck(`<!-- @meta{columns, lens=brief} -->\n\n## Tickets halved\n\n### Before\n\n- 1,240\n\n### After\n\n- 610`)).length, 0);
});

test('the last fill step names the component and the slide, so an offer always exists', () => {
  const { titleFallback } = core;
  assert.equal(titleFallback('big-number', 7), 'Big number · slide 7');
  assert.equal(titleFallback('chart', 3, 1), 'Chart · slide 3, pane 2');
  assert.equal(titleFallback('', 2), 'Slide · slide 2');
  // No good candidate (a fence has no words): the fallback is the offer.
  assert.equal(titleGuess('```mermaid\nflowchart LR\n  A --> B\n```', { fallback: 'Diagram · slide 4' }), 'Diagram · slide 4');
  // A good candidate still wins over it.
  assert.equal(titleGuess('> Short.\n\n— Jane Doe', { layout: 'quote', fallback: 'Quote · slide 1' }), 'Jane Doe');
  // Every untitled slide and pane in a deck now carries an offer.
  const fence = '<!-- @meta{layout=diagram, lens=brief} -->\n\n```mermaid\nflowchart LR\n  A --> B\n```';
  const f = lint(deck('## Titled', fence));
  assert.equal(f[0].guess, 'Diagram · slide 2');
});

test("the opening words drop a heading's # marks", () => {
  assert.equal(titleGuess('#### Small print\n\nBody.'), 'Small print');
});

test('only a slide in a lens warns: elsewhere the suggestion stands in and nothing warns', () => {
  // The owner, 2026-12-14: a person confirms a title only when a lens needs it (a lens addresses a slide by title).
  const unlensed = QUOTE.replace(', lens=brief', '');
  assert.equal(lint(deck(unlensed)).length, 0);
  assert.equal(lint(deck(PANES.replace(', lens=brief', ''))).length, 0, 'nor its panes');
  assert.equal(lint(deck(QUOTE)).length, 1);
  // The lens tag is the slide's own record: a pane's record never puts the slide in a lens.
  const paneTagged = '<!-- @meta{layout=columns} -->\n\n## T\n\n<!-- @meta{pane=list, lens=brief} -->\n\n- a';
  assert.equal(lint(deck(paneTagged)).length, 0);
});

test('a setext heading titles a slide, as the engine renders it; a break, a list or a quote over a rule never does', async () => {
	const { slideTitles } = await import('../../../lib/core/slide-title.mjs');
	const t = (s) => slideTitles(s).title;
	assert.equal(t('Big title\n==='), 'Big title');
	assert.equal(t('Sub **title**\n---\n\nbody'), 'Sub title');
	assert.equal(t('line one\nline two\n==='), 'line one line two');
	assert.equal(t('# ATX first\n\nThen\n==='), 'ATX first');
	assert.equal(t('<!-- @meta{lens=brief} -->\n\nAfter a record\n==='), 'After a record');
	assert.equal(t('para\n\n---\n'), null, 'a rule under a blank line is a break, not an underline');
	assert.equal(t('- item\n---'), null);
	assert.equal(t('> quoted\n==='), null);
	assert.equal(t('```\nX\n===\n```'), null, 'a fence hides its lines');
	// The lint reads the same kernel: a lensed slide with a setext title needs no confirmed title.
	assert.deepEqual(lint(deck('<!-- @meta{lens=brief} -->\n\nRevenue doubled\n===\n\nBody text.')), []);
	assert.equal(lint(deck('<!-- @meta{lens=brief} -->\n\nRevenue doubled\n\nBody text.')).length, 1);
});

test('a comment opened inside a code fence swallows nothing: the untitled slide still warns', () => {
  const f = lint(deck('<!-- @meta{layout=quote, lens=brief} -->\n\n```\n<!--\n```\n\n> A quote.\n\n— Mara Okafor'));
  assert.equal(f.length, 1);
});
