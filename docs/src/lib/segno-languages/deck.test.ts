import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { BlockParser, type BlockState, type DeckModel, deckModel, deckModelStats, ingest, releaseScratch, STRIDE, T_AUX, updateDeckModel } from './index.js';

const parser = new BlockParser();
// The root's work counter (test/helpers/work-count.js), CommonJS.
const { charReads } = createRequire(import.meta.url)('../../../../test/helpers/work-count.js') as {
	charReads: <T>(fn: () => T) => { result: T; scanned: number; reads: number };
};

describe('S0 ingest', () => {
	it('strips a BOM and folds CRLF and lone CR, and nothing else', () => {
		expect(ingest('﻿a\r\nb\rc d')).toBe('a\nb\nc d');
	});
});

describe('hostile input', () => {
	it('a run of unclosed comments, each ended by its list item, costs one scan for `-->`, not one each', () => {
		// Each item's comment block ends with the item; searching for its `-->` from every opener read to the end
		// of the source each time: 20,000 of them took 5.3 s against markdown-it's 43 ms.
		// Counted, not timed (HARD RULE #32, F1): every character searched, sliced or read by charCodeAt.
		const src = '- <!-- open\n'.repeat(20000);
		const w = charReads(() => deckModel(src, { parser }));
		const m = w.result;
		expect(w.reads + w.scanned, `${w.reads + w.scanned} for ${src.length} characters`).toBeLessThan(30 * src.length); // 7.3x measured; 10,007x searching afresh per opener
		expect(m.directives.length).toBe(20000);
		expect(m.directives.every((d) => d.toLine === d.fromLine + 1)).toBe(true);
	});
});

describe('a full parse walks the table spending once', () => {
	// Claim 9 of #4353: a deck of many slides with short table rows records spending entries every slide, and
	// splitting the parse into slides read every entry for every slide (4,000 slides: quadratic, 127 ms). Counted, not
	// timed (HARD RULE #32): `deckModelStats.cellVisits` counts each entry the split reads.
	const deck = (n: number) => Array.from({ length: n }, (_, i) => `| a | b | c |\n| - | - | - |\n| ${i} |\n| x |`).join('\n\n---\n\n');
	const visitsFor = (n: number) => {
		const before = deckModelStats.cellVisits;
		const m = deckModel(deck(n), { parser });
		const entries = m.segs.reduce((sum, g) => sum + (g.cells ? g.cells.length / 2 : 0), 0);
		return { visits: deckModelStats.cellVisits - before, entries, slides: m.segs.length };
	};
	it('reads each entry once, so the walk grows with the deck, not with its square', () => {
		const small = visitsFor(1000);
		const large = visitsFor(2000);
		expect(small.slides).toBe(1000);
		expect(small.entries).toBe(3000); // a slide's header and its two short rows each record one
		expect(large.entries).toBe(6000);
		expect(small.visits, 'each entry read once').toBe(small.entries);
		expect(large.visits, 'each entry read once').toBe(large.entries);
		expect(large.visits / small.visits, 'twice the slides, twice the reads').toBe(2); // 4x when every slide rescans
	});
});

describe('a token\'s per-kind number survives the push that grows the tape', () => {
	// `releaseScratch` returns the shared tape to 1,024 tokens, so each parse below grows it six times, at token
	// indices 1,024 x 2^k. A prefix of 0 to 5 one-token blocks (indented code) moves which token of the repeated unit
	// lands on each growing push, so every token of every unit is the one that grows the tape for some prefix.
	const auxOf = (t: { tape: Int32Array; length: number; kinds: readonly string[] }, kind: string) => {
		const out: number[] = [];
		for (let i = 0; i < t.length; i++) if (t.kinds[t.tape[i * STRIDE]] === kind) out.push(t.tape[i * STRIDE + T_AUX]);
		return out;
	};
	const cases: [string, string, string, (aux: number, i: number) => boolean][] = [
		['heading', '## h\n', 'heading_open', (x) => x === 2],
		['setext heading', 'h\n==\n\n', 'heading_open', (x) => x === 9],
		['fence', '````\nx\n````\n', 'fence', (x) => x === 4],
		['hr', 'p\n\n***\n\n', 'hr', (x) => x === 0x2a],
		['comment block', '<!-- c -->\n', 'html_block', (x) => x === 1],
		['table cell', '| a | b |\n|:-|-:|\n| c | d |\n\n', 'td_open', (x, i) => x === (i % 2 === 0 ? 1 : 2)],
		['table header', '| a | b |\n|:-|-:|\n\n', 'th_open', (x, i) => x === (i % 2 === 0 ? 1 : 2)],
		['table inline', '| a | b |\n|-|-|\n\n', 'inline', (x, i) => x === i % 2],
		['table body inline', '| a | b |\n|-|-|\n| c | d |\n\n', 'inline', (x, i) => x === i % 2],
		['html block', '<div>\n\n', 'html_block', (x) => x === 5],
	];
	for (const [name, unit, kind, ok] of cases) {
		it(name, () => {
			for (let prefix = 0; prefix < 6; prefix++) {
				releaseScratch();
				const t = new BlockParser().parse(`${'    x\n\n'.repeat(prefix)}${unit.repeat(40_000)}`);
				const aux = auxOf(t, kind);
				expect(aux.length).toBeGreaterThan(0);
				const bad = aux.findIndex((x, i) => !ok(x, i));
				expect(bad, `${name}, prefix ${prefix}: token ${bad} of ${aux.length}`).toBe(-1);
			}
		});
	}
});

describe('the deck model', () => {
	const src = '---\npalette: x\n---\n# A\n<!-- @meta{class=lead} -->\n\n---\n\n```js\n---\n```\n\n***\n\n# C\n';
	const m = deckModel(src, { parser });

	it('splits front matter as the engine does and numbers body lines from 0', () => {
		expect(m.bodyStart).toBe('---\npalette: x\n---\n'.length);
		expect(m.body.startsWith('# A')).toBe(true);
	});

	it('reads boundaries, slides and ranges off one tape', () => {
		expect(Array.from(m.boundaries)).toEqual([3, 9]);
		expect(m.slides.map((s) => [s.fromLine, s.toLine, s.sepLine])).toEqual([
			[0, 3, -1],
			[4, 9, 3],
			[10, 12, 9],
		]);
		expect(m.directives.map((d) => [d.fromLine, d.slide])).toEqual([[1, 0]]);
		expect(m.fences.map((f) => [f.fromLine, f.toLine, m.fenceInfo(f)])).toEqual([[5, 8, 'js']]);
		expect(m.leaves.map((l) => l.type)).toEqual(['heading', 'heading']);
		expect(m.slideText(1)).toBe('\n```js\n---\n```\n');
	});

	it('lists containers and table rows with their open lines and depth, outermost first, after a break too', () => {
		const c = deckModel('- a\n  > q\n- b\n\n---\n\n1. x\n\n| h |\n|---|\n| v |\n', { parser, frontMatter: null });
		expect(c.containers.map((r) => [r.type, r.fromLine, r.toLine, r.level, r.slide])).toEqual([
			// markdown-it's own `token.map`s for this source: a list's range takes in the blank line that ends it.
			['bullet_list', 0, 4, 0, 0],
			['list_item', 0, 2, 1, 0],
			['blockquote', 1, 2, 2, 0],
			['list_item', 2, 4, 1, 0],
			['ordered_list', 6, 8, 0, 1],
			['list_item', 6, 8, 1, 1],
			['table', 8, 11, 0, 1],
			['tr', 8, 9, 2, 1],
			['tr', 10, 11, 2, 1],
		]);
	});

	it('says when the body opens with a break, which the engine drops a group for', () => {
		expect(deckModel('---\n\n# A\n', { parser, frontMatter: null }).leadingEmpty).toBe(true);
		// A reference definition is source with no tokens, so the break is still the first token: the engine
		// renders ONE section from these two chunks of text.
		expect(deckModel('[a]: /u\n---\n# A\n', { parser }).leadingEmpty).toBe(true);
		expect(deckModel('a\n\n---\n# A\n', { parser }).leadingEmpty).toBe(false);
	});
});

// ── Incremental: every update equals a full parse of the same text ──────────────────────────────────

/** A forward-scanning rule like math's `$$`: it opens only if a closer exists below, slides away. */
const dollars = (state: BlockState, start: number, end: number, silent: boolean): boolean => {
	const at = state.bMarks[start] + state.tShift[start];
	if (state.src.slice(at, at + 2) !== '$$') return false;
	let line = start;
	let closed = state.src.slice(at + 2, state.eMarks[start]).trim().endsWith('$$');
	while (!closed && line < end - 1) {
		line++;
		closed = state.src.slice(state.bMarks[line], state.eMarks[line]).trim().endsWith('$$');
	}
	if (!closed) return false;
	if (silent) return true;
	state.push('math_block', 'div', 0).map = [start, line + 1];
	state.line = line + 1;
	return true;
};
const mathParser = new BlockParser({ rules: [{ name: 'math_block', rule: dollars, triggers: '$', scansAhead: true }] });
// The failing arm's parser: the same rule, not declared as scanning ahead, so updates splice across it.
const undeclared = new BlockParser({ rules: [{ name: 'math_block', rule: dollars, triggers: '$' }] });

function same(a: DeckModel, b: DeckModel): boolean {
	const A = a.blocks;
	const B = b.blocks;
	if (A.length !== B.length || A.lines !== B.lines || a.bodyStart !== b.bodyStart) return false;
	for (let i = 0; i < A.length * STRIDE; i++) if (A.tape[i] !== B.tape[i]) return false;
	for (let i = 0; i <= A.lines; i++) if (A.bMarks[i] !== B.bMarks[i] || A.eMarks[i] !== B.eMarks[i]) return false;
	return a.boundaries.join() === b.boundaries.join() && a.slides.length === b.slides.length;
}

const ATOMS = ['# T', 'text', '---', '***', '- a', '  - b', '1. x', '> q', '```', '~~~', '<!-- c -->', '<!--', '-->', '<div>', '| a |', '|---|', '[a]: /u', '$$', 'x $$', '', '', '    code', '===', 'a\\'];
const SNIPS = ['\n', '---', '\n---\n', '-', '=', '`', '```', '> ', '- ', '#', 'x', '  ', '<!--', '-->', '|', '\n\n', '$$', '\r\n', '﻿'];

function rng(seed: number) {
	let s = seed;
	return () => {
		s = (s * 1103515245 + 12345) & 0x7fffffff;
		return s / 0x7fffffff;
	};
}

function run(opts: { parser: BlockParser }, seed: number, rounds: number): number {
	const rnd = rng(seed);
	const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
	let bad = 0;
	for (let k = 0; k < rounds; k++) {
		const lines = Array.from({ length: 4 + Math.floor(rnd() * 30) }, () => pick(ATOMS));
		let src = (rnd() < 0.3 ? '---\na: 1\n---\n' : '') + lines.join('\n') + (rnd() < 0.5 ? '\n' : '');
		let m = deckModel(src, opts);
		for (let step = 0; step < 6; step++) {
			const at = Math.floor(rnd() * (src.length + 1));
			const del = rnd() < 0.4 ? Math.floor(rnd() * 6) : 0;
			const ins = rnd() < 0.85 ? pick(SNIPS) : '';
			const next = src.slice(0, at) + ins + src.slice(at + del);
			const span = rnd() < 0.5 ? { from: at, toA: Math.min(at + del, src.length), toB: at + ins.length } : undefined;
			m = updateDeckModel(m, next, span);
			if (!same(m, deckModel(next, opts))) bad++;
			src = next;
		}
	}
	return bad;
}

describe('updateDeckModel', () => {
	it('equals a full parse after every edit, on random decks and random edits', () => {
		const before = deckModelStats.incremental;
		expect(run({ parser: mathParser }, 1, 400)).toBe(0);
		expect(run({ parser }, 2, 400)).toBe(0);
		expect(deckModelStats.incremental - before).toBeGreaterThan(1000); // the property ran the incremental path
	});

	it('goes red when the rule is not declared as scanning ahead: the property can fail', () => {
		// The failing arm (a property that cannot fail is no evidence): undeclared, a `$$` closer typed below a
		// break re-reads only the slide it is typed in, and misses the opener a slide above it.
		const src = '$$ a\n\n---\n\nb\n';
		const next = '$$ a\n\n---\n\nb $$\n';
		expect(same(updateDeckModel(deckModel(src, { parser: undeclared }), next), deckModel(next, { parser: undeclared }))).toBe(false);
		expect(same(updateDeckModel(deckModel(src, { parser: mathParser }), next), deckModel(next, { parser: mathParser }))).toBe(true);
		// A closer only `trim()` sees (a trailing no-break space) is caught the same way: no pattern is involved.
		const nbsp = '$$ a\n\n---\n\nb $$\u00a0\n';
		expect(same(updateDeckModel(deckModel(src, { parser: mathParser }), nbsp), deckModel(nbsp, { parser: mathParser }))).toBe(true);
	});

	it('stays exact at the end of the text (regressions found by the red team and the checker)', () => {
		const cases: [string, string][] = [
			['a\n\n---\n', 'a\n\n---\n '], // a whitespace-only last line is not a line
			['a\n\n---\n', 'a\n\n---\nx'], // text typed after a final break opens a slide
			['- ---', '- \n\n'], // a body ending on a break with no newline after it
			['a\n\n---\n\n- ---', 'a\n\n---\n\n- \n\n'],
			['a\n\n---', 'a\n\n---\n\nb'],
		];
		for (const [a, b] of cases) {
			const inc = updateDeckModel(deckModel(a, { parser }), b);
			const ref = deckModel(b, { parser });
			expect(same(inc, ref), JSON.stringify([a, b])).toBe(true);
			expect(inc.slides.map((_, i) => inc.slideText(i)), JSON.stringify([a, b])).toEqual(ref.slides.map((_, i) => ref.slideText(i)));
		}
	});

	it('re-reads one slide for a keystroke inside it, and reuses the others', () => {
		const deck = Array.from({ length: 50 }, (_, i) => `# Slide ${i}\n\n- a\n- b\n\n<!-- @meta{class=x} -->`).join('\n\n---\n\n');
		const m = deckModel(deck, { parser });
		const at = deck.indexOf('Slide 25') + 5;
		const lines = deckModelStats.reparsedLines;
		const next = updateDeckModel(m, `${deck.slice(0, at)}!${deck.slice(at)}`, { from: at, toA: at, toB: at + 1 });
		expect(deckModelStats.reparsedLines - lines).toBeLessThanOrEqual(10); // one slide (9 lines with its closing break)
		expect(next.segs[0]).toBe(m.segs[0]);
		expect(next.segs[49]).toBe(m.segs[49]);
		expect(Array.from(next.boundaries)).toEqual(Array.from(m.boundaries));
	});

	it('ignores a span that does not describe the edit', () => {
		const m = deckModel('a\n\n---\n\nb\n', { parser });
		const next = updateDeckModel(m, 'a\n\n---\n\nbc\n', { from: 0, toA: 0, toB: 5 });
		expect(same(next, deckModel('a\n\n---\n\nbc\n', { parser }))).toBe(true);
	});

	it('returns the same model for the same source', () => {
		const m = deckModel('a\n', { parser });
		expect(updateDeckModel(m, 'a\n')).toBe(m);
	});
});
