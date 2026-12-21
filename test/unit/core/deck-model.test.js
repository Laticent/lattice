/**
 * The deck model (lib/core/deck-model.mjs, @laticent/segno-languages/markdown) held to markdown-it, the parser it
 * replaces as the source of slide boundaries (Segno deck pipeline P2,
 * engineering/decisions/2026-10-22-segno-deck-pipeline.md §Acceptance).
 *
 * THE ORACLE IS markdown-it ITSELF, configured as the engine configures it (lib/core/boundary-parser.mjs),
 * and the comparison is TOKEN FOR TOKEN: type, level, nesting, line map and `hidden`, not just the `hr`
 * set. A boundary-only comparison would pass a parser that agrees on breaks by accident while disagreeing
 * on the structure the next phases (directives, fences, leaves) read.
 *
 * THE FUZZ'S ATOMS ARE CommonMark's RULE SURFACE, not deck shapes. slide-boundaries.mjs records why: the
 * scanner it replaced passed "720,000 decks, zero disagreements" over atoms an author thought of, and three
 * more strings turned that into a defect every ~220 decks. So the atoms below name each block rule's edge:
 * list markers that cannot interrupt a paragraph, ordered lists not at 1, a table delimiter that miscounts,
 * empty and escaped reference labels, entity-encoded destinations, tabs after markers, setext against
 * thematic breaks, HTML block starts and ends, lazy continuation, plugin openers and closers.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const { boundaryParser: md, FRONT_MATTER, normalizeSource, setBoundaryPluginsOff } = require('../../../lib/core/boundary-parser.js');
const { bodyModel, deckModel, deckParser, updateDeckModel } = require('../../../lib/core/deck-model.mjs');
const { STRIDE } = require('@laticent/segno-languages/markdown');

const ROOT = path.join(__dirname, '..', '..', '..');

/** markdown-it's block tokens as comparable lines. */
function oracle(src) {
	const tokens = [];
	md.block.parse(src, md, {}, tokens);
	return tokens.map((t) => `${t.type}|${t.level}|${t.nesting}|${t.map ? t.map.join('-') : ''}|${t.hidden ? 'h' : ''}`);
}

/** The model's tape as the same lines. */
function mine(src) {
	const b = bodyModel(src).blocks;
	const out = [];
	for (let i = 0; i < b.length; i++) {
		const a = i * STRIDE;
		const t = b.tape;
		out.push(`${b.kinds[t[a]]}|${t[a + 1]}|${t[a + 2]}|${t[a + 3] >= 0 ? `${t[a + 3]}-${t[a + 4]}` : ''}|${t[a + 5] & 1 ? 'h' : ''}`);
	}
	return out;
}

function firstDifference(a, b) {
	let i = 0;
	while (i < a.length && a[i] === b[i]) i++;
	return { at: i, markdownIt: a.slice(i, i + 3), model: b.slice(i, i + 3) };
}

const DECKS = execSync("git ls-files 'examples/*.md' 'examples/**/*.md' '*.gallery.md' 'test/integration/baseline-decks/*.md'", { cwd: ROOT, encoding: 'utf8' })
	.split('\n')
	.filter(Boolean);

test('every committed deck: the model matches markdown-it token for token, and every slide boundary', () => {
	assert.ok(DECKS.length > 300, `expected the deck corpus, found ${DECKS.length} files`);
	let slides = 0;
	const bad = [];
	for (const f of DECKS) {
		const body = normalizeSource(fs.readFileSync(path.join(ROOT, f), 'utf8')).replace(FRONT_MATTER, '');
		const want = oracle(body);
		const got = mine(body);
		if (want.join('\n') !== got.join('\n')) bad.push({ f, ...firstDifference(want, got) });
		const hr = want.filter((s) => s.startsWith('hr|0|')).map((s) => Number(s.split('|')[3].split('-')[0]));
		assert.deepEqual(Array.from(bodyModel(body).boundaries), hr, `${f}: slide boundaries`);
		slides += hr.length + 1;
	}
	assert.deepEqual(bad, []);
	assert.ok(slides > 3000, `slides counted: ${slides}`);
});

const ATOMS = [
	'', '', '', ' ', '\t', '--', '**', '__', '- -', '* *', '---', '***', '___', '- - -', '--- ', '  ---', '   ---', '    ---', '----', '===', '=', '-',
	'Text', 'more text', '# H', '## H', '#', '#5', '###### six', '####### seven', '- item', '* item', '+ item', '1. one',
	'2) two', '0.', '1.', '10. x', '1234567890. big', '> quote', '>', '> - q', '>> deep', '>\tx', '```', '```js', '~~~',
	'````', '``` a`b', '~~~ a`b', '    code', '\tcode', '<!-- c -->', '<!--', '-->', 'a --> b', '<!-->', '<!--->', '<div>',
	'</div>', '<div', '<script>', '</script>', '<pre x>', '<custom-el x="1">', '</span>', '<?php', '?>', '<!DOCTYPE html>',
	'<![CDATA[', ']]>', '| a | b |', '|---|---|', '|:-:|--:|', 'a | b', '--- | ---', '-|-', '|-', 'a|b|c', '\\| x |',
	'| a \\| b |', '[a]: /url', '[a]:', '[a]: <x y>', '[ ]: /u', '[a]: /u "t"', '"title"', "'t'", '(t)', '[a]: /u "t" x',
	'[a]: javascript:x', '[b]: &#106;avascript:x', '[c]: java&colon;x', '[d]: &amp;x', '[a\\]]: /u', '[a', 'b]: /u', '[]: /u',
	'$$', '$$ x $$', 'x $$', '$$x', '`@code{a=1}`', '`@code{}` x', '- [ ] task', '  - nested', '   - three', '     five',
	'\t- tab', '-\tx', '- ```', '> ```', '1. ```', 'a\\', '\\---', '- # h', '- > q', '* * *', '-     wide', ' - one',
	'2. two', '1) p', '- ', '1. ', '  > x', '    > x', '- | -', ': | -', '[a]: /u)x', '[a]: (b)c', '[a]: (b', '> a', '>', '> > >',
	`${'>'.repeat(22)} deep`, `${'- '.repeat(12)}x`,
];

test('a fuzz over CommonMark\'s rule surface agrees with markdown-it token for token', () => {
	let seed = 20261105;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
	const bad = [];
	for (let k = 0; k < 30000 && bad.length < 5; k++) {
		const lines = [];
		for (let i = 1 + Math.floor(rnd() * 14); i > 0; i--) {
			let a = ATOMS[Math.floor(rnd() * ATOMS.length)];
			if (rnd() < 0.15) a = ' '.repeat(Math.floor(rnd() * 5)) + a;
			if (rnd() < 0.1) a = `> ${a}`;
			if (rnd() < 0.1) a = `  ${a}`;
			lines.push(a);
		}
		const src = lines.join('\n') + (rnd() < 0.5 ? '\n' : '');
		if (oracle(src).join('\n') !== mine(src).join('\n')) bad.push(src);
	}
	assert.deepEqual(bad, []);
});

test('the markdown-it 14.3 block changes hold in the port', () => {
	// Each source exercises one rule markdown-it 14.3 changed, so the port cannot pass the corpus while missing
	// one: a lowercase declaration opener, a comment across an outdented blank line in a list item, an escaped
	// space in a reference destination, a label past 999 code points, a reference across lines, and a
	// setext-less paragraph whose lheading probe used to leave parentType stale.
	const cases = [
		'<!doctype html>\n\ntext',
		'- item\n  <!-- a\n\n  b -->\n- next',
		'- item\n  <div>\n\n  x</div>',
		'- <style>\n  a{}\n\n  b{}\n  </style>\n- next',
		'[a]: /x\\ y\n\n[a]',
		`[${'x'.repeat(1000)}]: /u\n\npara`,
		`[${'x'.repeat(999)}]: /u\n\npara`,
		'[multi\nline]:\n/dest\n"title\ncontinues"\n\nafter',
		'[a]: /x "t" junk\n\npara',
		'para\n> quote\n- list',
	];
	for (const src of cases) assert.equal(mine(src).join('\n'), oracle(src).join('\n'), JSON.stringify(src));
});

/** A table `cols` wide whose `rows` body rows each leave all but one cell for markdown-it to autocomplete. */
const wideTable = (cols, rows) => `${'|a'.repeat(cols)}|\n${'|-'.repeat(cols)}|\n${'|x|\n'.repeat(rows)}`;

test('the markdown-it 14.3.4 block changes hold in the port', () => {
	// The table cell budget is the whole document's (100,000 cells), not each table's: a second table, here or a
	// slide down, ends where the first left it short. A row wider than its header spends nothing (14.3.3 credited it).
	// Whitespace inside a tag is the spec's, so a vertical tab, a form feed or U+00A0 no longer opens an HTML block.
	const cases = [
		`${wideTable(5001, 12)}\n${wideTable(5001, 12)}`,
		`${wideTable(5001, 12)}\n---\n\n${wideTable(5001, 12)}`,
		`${wideTable(5001, 20)}\n${wideTable(5001, 1)}`,
		`${wideTable(5001, 19)}${'|y'.repeat(10001)}|\n|x|\n|x|\n`,
		'<a\u000bb>\n\ntext',
		'<a\u00a0b="1">\n\ntext',
		'</a\f>\n\ntext',
		'<a\tb = "1"\t/>\n\ntext',
	];
	for (const src of cases) assert.equal(mine(src).join('\n'), oracle(src).join('\n'), JSON.stringify(src.slice(0, 60)));
	// The failing arm: the second table really is cut short, where a per-table budget would keep all its rows.
	assert.equal(oracle(cases[0]).filter((l) => l.startsWith('tr_open|')).length, 2 + 12 + 8);
});

test('a slide whose tables spend the deck\'s cell budget decides a later slide\'s table, so an update re-reads the deck', () => {
	// 12 rows of 5,000 empty cells spend 60,000: after them the next slide's table keeps 8 of its 12 rows. An edit above
	// that frees or spends the budget changes a slide the splice would have reused.
	const cut = `${wideTable(5001, 12)}\n---\n\n${wideTable(5001, 12)}`;
	const whole = `${wideTable(5001, 6)}\n---\n\n${wideTable(5001, 12)}`;
	for (const [from, to] of [
		[cut, whole],
		[whole, cut],
		[cut, `${cut}more\n`],
	]) {
		// Compared as text: a failing deepEqual would print a diff of two 300,000-entry tapes.
		const got = JSON.stringify(views(updateDeckModel(bodyModel(from), to)));
		assert.ok(got === JSON.stringify(views(bodyModel(to))), `the update and a parse from nothing disagree (${from.length} -> ${to.length} chars)`);
	}
});

test('a seeded fuzz at a small cell budget: every update agrees with a parse from nothing and with markdown-it', async () => {
	// At 100,000 cells the budget binds only in decks too big to fuzz, so the budget here is 20 (markdown-it takes the
	// same start from `env.tableCellBudget`), where it binds in most decks. Tables sit at the top, in quotes and in list
	// items; edits replace, insert and delete slides, six chained updates per deck.
	const { deckModel: fresh, deckModelStats, updateDeckModel: update } = await import('@laticent/segno-languages/markdown');
	const { deckParser } = require('../../../lib/core/deck-model.mjs');
	const BUDGET = 20;
	let seed = 4353;
	const rnd = () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed / 0x7fffffff;
	};
	const pick = (a) => a[Math.floor(rnd() * a.length)];
	const table = () => {
		const c = 1 + Math.floor(rnd() * 6);
		let s = `${'|a'.repeat(c)}|\n${'|-'.repeat(c)}|\n`;
		for (let r = Math.floor(rnd() * 5); r > 0; r--) s += `${'|x'.repeat(Math.floor(rnd() * (c + 2)))}${rnd() < 0.2 ? '' : '|'}\n`;
		return s;
	};
	const block = () => pick([table, () => 'para\n', () => `> ${table().split('\n').join('\n> ')}\n`, () => `- ${table().split('\n').join('\n  ')}\n`, () => '\n', () => '# h\n'])();
	const slide = () => {
		let s = '';
		for (let i = 1 + Math.floor(rnd() * 3); i > 0; i--) s += block() + (rnd() < 0.7 ? '\n' : '');
		return s;
	};
	const options = { parser: deckParser(), frontMatter: null, raw: true, tableCellBudget: BUDGET };
	const view = (m) => `${Array.from(m.blocks.tape).join()}|${Array.from(m.boundaries).join()}`;
	const lines = (m) => {
		const b = m.blocks;
		const out = [];
		for (let i = 0; i < b.length; i++) {
			const a = i * STRIDE;
			out.push(`${b.kinds[b.tape[a]]}${b.tape[a + 3] >= 0 ? `${b.tape[a + 3]}-${b.tape[a + 4]}` : ''}`);
		}
		return out.join(' ');
	};
	const oracleAt = (src) => {
		const t = [];
		md.block.parse(src, md, { tableCellBudget: BUDGET }, t);
		return t.map((x) => `${x.type}${x.map ? x.map.join('-') : ''}`).join(' ');
	};
	const before = { incremental: deckModelStats.incremental, full: deckModelStats.full };
	let capped = 0;
	for (let d = 0; d < 600; d++) {
		const slides = Array.from({ length: 1 + Math.floor(rnd() * 5) }, slide);
		let src = slides.join('---\n\n');
		let m = fresh(src, options);
		assert.equal(lines(m), oracleAt(src), `deck ${d}: ${JSON.stringify(src)}`);
		for (let k = 0; k < 6; k++) {
			const j = Math.floor(rnd() * slides.length);
			const op = rnd();
			if (op < 0.6) slides[j] = slide();
			else if (op < 0.8) slides.splice(j, 0, slide());
			else if (slides.length > 1) slides.splice(j, 1);
			const next = slides.join('---\n\n');
			const got = update(m, next);
			if (got.capped) capped++;
			assert.ok(view(got) === view(fresh(next, options)) && lines(got) === oracleAt(next), `deck ${d}, edit ${k}: ${JSON.stringify(src)} => ${JSON.stringify(next)}`);
			src = next;
			m = got;
		}
	}
	// The failing arm: the walk took both paths, the splice and the parse from nothing, and the budget ran out often.
	assert.ok(deckModelStats.incremental - before.incremental > 300, `${deckModelStats.incremental - before.incremental} splices`);
	assert.ok(capped > 300, `${capped} updates on a deck whose budget ran out`);
});

test('the port is of the markdown-it it is tested against', () => {
	// block.ts and inline.ts are markdown-it 14.3.4's rules, line for line. A bump (Dependabot merges minors on its own)
	// is a reason to diff the rule sets by hand (lib/rules_block, lib/rules_inline, lib/rules_core, lib/common), not only
	// to trust the corpus and the fuzz to notice.
	const PIN = '14.3.4';
	const why = 'diff its rules against docs/src/lib/segno-languages/block.ts and inline.ts, port the change, then update this pin';
	assert.equal(require('markdown-it/package.json').version, PIN, `the root markdown-it moved: ${why}`);
	// Each lock may hold more than one copy: a workspace that asks for a newer range than another gets its own, nested
	// under it (packages/lattice did, at 14.3.4 beside the root's 14.3.3). Every copy is pinned, not only the hoisted one.
	for (const lock of ['package-lock.json', 'docs/package-lock.json']) {
		const { packages } = JSON.parse(fs.readFileSync(path.join(ROOT, lock), 'utf8'));
		const copies = Object.entries(packages).filter(([k]) => k === 'node_modules/markdown-it' || k.endsWith('/node_modules/markdown-it'));
		assert.ok(copies.length > 0, `${lock} holds no markdown-it`);
		for (const [at, entry] of copies) assert.equal(entry.version, PIN, `${lock}: ${at} moved: ${why}`);
	}
	// The engine package resolves the copy it ships against, whichever that is.
	const lattice = require.resolve('markdown-it/package.json', { paths: [path.join(ROOT, 'packages', 'lattice')] });
	assert.equal(JSON.parse(fs.readFileSync(lattice, 'utf8')).version, PIN, `packages/lattice's markdown-it moved: ${why}`);
});

test('every plugin block rule keeps the promise its triggers make', () => {
	// The model tries a plugin rule only on lines that open with one of its manifest triggers; markdown-it tries
	// every rule on every line. A rule that can open on another character would make the two disagree, so the
	// same parse without dispatch must give the same tokens on the corpus and the fuzz.
	const { BlockParser } = require('@laticent/segno-languages/markdown');
	const { BLOCK_TRIGGERS, installPluginBlocks } = require('../../../lib/plugins/blocks.generated.mjs');
	const rules = [];
	installPluginBlocks({ block: { ruler: { before: (before, name, rule) => rules.push({ name, rule, before }) } } });
	assert.deepEqual(rules.map((r) => r.name).sort(), Object.keys(BLOCK_TRIGGERS).sort(), 'every plugin block rule has generated triggers');
	const open = new BlockParser({ rules });
	const gated = new BlockParser({ rules: rules.map((r) => ({ ...r, triggers: BLOCK_TRIGGERS[r.name] })) });
	const tape = (p, src) => Array.from(p.parse(src).tape).join();
	const probes = [...DECKS.map((f) => normalizeSource(fs.readFileSync(path.join(ROOT, f), 'utf8')).replace(FRONT_MATTER, '')), ...ATOMS.map((a) => `${a}\nx $$\n\`\`\`\n`)];
	for (const src of probes) assert.equal(tape(gated, src), tape(open, src));
});

test('an entity-encoded destination is judged by markdown-it, so the boundary under it matches', () => {
	// `java&colon;x` decodes to `java:x`, a fine link; `javascript&colon;x` to a refused one, which leaves a
	// paragraph that the `---` below turns into a heading: no break.
	for (const src of ['[a]: java&colon;x\n---\n', '[a]: javascript&colon;x\n---\n', '[a]: &#x6A;avascript:x\n---\n']) {
		assert.deepEqual(mine(src), oracle(src), src);
	}
});

test('a host that switches a plugin off gets that plugin\'s block rules off in the model too', () => {
	const src = '$$\nx\n\n---\n\ny\n$$\n';
	try {
		assert.deepEqual(Array.from(bodyModel(src).boundaries), []);
		setBoundaryPluginsOff(['math']);
		assert.deepEqual(Array.from(bodyModel(src).boundaries), [3]);
		assert.deepEqual(mine(src), oracle(src));
	} finally {
		setBoundaryPluginsOff([]);
	}
	assert.deepEqual(Array.from(bodyModel(src).boundaries), []);
});

test('the full deck model splits front matter as the engine does, and updates per edit', () => {
	const src = '---\npalette: x\n---\n# A\n\n---\n\n$$\nx\n$$\n';
	const m = deckModel(src);
	assert.equal(m.text.slice(0, m.bodyStart), '---\npalette: x\n---\n');
	assert.deepEqual(m.plugins.map((p) => p.type), ['math_block']);
	// A `$$` edit touches a forward-scanning rule's line, so the update re-reads the deck, and still matches.
	const next = updateDeckModel(m, src.replace('x\n$$', 'x\n'));
	assert.deepEqual(Array.from(next.boundaries), Array.from(deckModel(src.replace('x\n$$', 'x\n')).boundaries));
	assert.equal(deckParser(), deckParser(), 'one parser per plugin admission');
});

test('regressions from the adversarial review: math\'s cross-slide memo, and a BOM after front matter', () => {
	// `> $$` finds no closer inside its quote and sets math's "no closer ahead" memo, which turns the `$$`
	// two slides down into a paragraph. A splice that started a fresh parse lost that memo.
	const a = '> $$\n\n---\n\n$$\nx\n\n---\n\n$$\n';
	const b = a.replace('x', 'y');
	assert.deepEqual(Array.from(updateDeckModel(bodyModel(a), b).boundaries), Array.from(bodyModel(b).boundaries));
	assert.deepEqual(mine(b), oracle(b));
	// section-source-split reads the body as markdown-it does: a BOM after the front matter is text, not a
	// byte to strip, so the `---` after it is not a break (the engine renders it as one literal section).
	const { splitSourceToSections } = require('../../../lib/core/section-source-split.js');
	assert.deepEqual(splitSourceToSections('---\npalette: indaco\n---\n﻿---\n\n# Two\n'), ['---\n\n# Two']);
});

/** Every reader-visible view of a model, as comparable text: the tape token by token, the boundaries and each range list. */
function views(m) {
	const b = m.blocks;
	const tape = [];
	for (let i = 0; i < b.length; i++) {
		const a = i * STRIDE;
		tape.push(Array.from(b.tape.subarray(a, a + STRIDE)).join(','));
	}
	const ranges = (list) => list.map((r) => `${r.type}:${r.fromLine}-${r.toLine}@${r.level}/${r.slide}`).join(' ');
	return { tape, boundaries: Array.from(m.boundaries), leadingEmpty: m.leadingEmpty, directives: ranges(m.directives), html: ranges(m.html), fences: ranges(m.fences), plugins: ranges(m.plugins), leaves: ranges(m.leaves), containers: ranges(m.containers) };
}

test('math decks splice past a `$$` block that holds no memo, and agree with a parse from nothing (seed 3042, 3,000 edits)', async () => {
	// followups.d/3042-p2 (closed): a closed `$$` block above the edit no longer makes every update parse the deck from
	// nothing. Only a held "no closer ahead" memo does. The atoms are the shapes the memo and the splice can disagree on:
	// unclosed openers at the top level and in containers, blocks that close across a break, a `$$` line under a paragraph
	// (the silent try), and inline `$` that the block rule declines.
	const ATOMS = ['$$\nx = 1\n$$\n', '$$ y $$\n', '$$\na\n\nb\n$$\n', 'text\n$$\nz\n$$\n', '$$\n', '> $$\n', '- $$\n  a\n', '$x$ and $$\n', 'para\n', '\n', '---\n', '\n---\n\n', '# H\n', '$$\nacross\n\n---\n\nbreak\n$$\n', '```\n$$\n```\n', '    $$\n'];
	let seed = 3042;
	const rand = (n) => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed % n;
	};
	const { deckModelStats } = await import('@laticent/segno-languages/markdown');
	const before = deckModelStats.incremental;
	for (let deck = 0; deck < 60; deck++) {
		let src = '';
		for (let i = 0; i < 6 + rand(10); i++) src += ATOMS[rand(ATOMS.length)];
		let m = bodyModel(src);
		for (let step = 0; step < 50; step++) {
			const at = rand(src.length + 1);
			const kind = rand(4);
			let next;
			if (kind === 0) next = src.slice(0, at) + 'abc$ \n'[rand(6)] + src.slice(at);
			else if (kind === 1) next = src.slice(0, at) + src.slice(at + 1);
			else if (kind === 2) next = src.slice(0, at) + ATOMS[rand(ATOMS.length)] + src.slice(at);
			else next = src.slice(0, at) + src.slice(Math.min(src.length, at + 1 + rand(12)));
			m = updateDeckModel(m, next);
			assert.deepEqual(views(m), views(bodyModel(next)), `seed 3042, deck ${deck}, step ${step}: ${JSON.stringify(next)}`);
			src = next;
		}
	}
	// The failing arm: the walk went through the splice, not around it.
	assert.ok(deckModelStats.incremental - before > 1000, `${deckModelStats.incremental - before} incremental updates`);
});

test('a memo the edit creates reaches the slides below it, so the update re-reads them (3042-p2)', () => {
	// `> $$` finds no closer inside its quote and holds math's memo; the single-line `$$ y $$` two slides down is then a
	// paragraph, where it was a math block before the edit. A splice that reused the old tail kept the block.
	const a = 'a\n\n---\n\nb\n\n---\n\n$$ y $$\n';
	const b = `> $$${a.slice(1)}`;
	assert.deepEqual(views(updateDeckModel(bodyModel(a), b)), views(bodyModel(b)));
	assert.deepEqual(bodyModel(b).plugins.map((r) => r.type), []);
	// And the other way: an edit that removes the only held memo lets the block below come back.
	assert.deepEqual(views(updateDeckModel(bodyModel(b), a)), views(bodyModel(a)));
});
