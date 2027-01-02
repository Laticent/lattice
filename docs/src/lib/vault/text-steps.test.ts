// text-steps.ts: a change of text as the letters that changed, and two changes of one text as one.
import { describe, expect, it } from 'vitest';
import { random } from '@/test/seeded';
import { bothTyped, type Step, stepped, stepsOf } from './text-steps';

const T = '# A\n\none\ntwo\n';

describe('stepsOf', () => {
	it.each([
		[T, '# A\n\none\nnew\ntwo\n'],
		[T, '# A\n\ntwo\n'],
		[T, `${T}last without an end`],
		['', T],
		[T, ''],
		['a\na\na\n', 'a\na\n'],
		['x', 'xy'],
	])('from %j to %j gives the new text back', (a, b) => {
		expect(stepsOf(a, b).reduce(stepped, a)).toBe(b);
	});
	it('gives any text back from any other', () => {
		const r = random(5);
		const text = () => Array.from({ length: Math.floor(r() * 14) }, () => 'ab \n\n-'[Math.floor(r() * 6)]).join('');
		for (let k = 0; k < 5_000; k++) {
			const [a, b] = [text(), text()];
			expect(stepsOf(a, b).reduce(stepped, a), JSON.stringify([a, b])).toBe(b);
		}
	});
	it('never cuts an emoji in half: another page can take the other half out', () => {
		const half = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
		// Two that start with the same half, and two that end with it.
		const emoji = ['\u{1f469}', '\u{1f468}', '\u{1f600}', '\u{1f200}'];
		const r = random(5);
		const text = () => Array.from({ length: Math.floor(r() * 8) }, () => emoji[Math.floor(r() * 4)]).join('');
		for (let k = 0; k < 3_000; k++) {
			const [a, b] = [text(), text()];
			for (const [, , add] of stepsOf(a, b)) expect(add, JSON.stringify([a, b])).not.toMatch(half);
		}
	});
	it.each<[string, string, string, Step[]]>([
		['a letter in a word', '- one\n- two\n', '- one\n- twxo\n', [[10, 0, 'x']]],
		['a line above one that is typed on', 'hello wor\n', 'new\nhello world\n', [[0, 0, 'new\n'], [13, 0, 'ld']]],
		['Enter in a line', 'one two\n', 'one\n two\n', [[3, 0, '\n']]],
		['another line in its place', '- one\n', 'Thanks\n', [[0, 6, 'Thanks\n']]],
		['a word in one line, and all of a longer one', 'alpha beta gamma\nfour five six seven eight\n', 'alpha BETA gamma\n9 10 11 12 13 14 15 16 17 18 19\n', [[6, 4, 'BETA'], [17, 26, '9 10 11 12 13 14 15 16 17 18 19\n']]],
		['empty lines that only look alike', 'one\n\ntwo\n\nthree\n', 'on\n\n\ntwo x\nthree\n', [[2, 1, ''], [4, 0, '\n'], [8, 0, ' x'], [11, 1, '']]],
	])('%s: no more than that', (_, a, b, steps) => expect(stepsOf(a, b)).toEqual(steps));
});

describe('a big paste over lines like the new ones', () => {
	const pasted = (lines: number, words: number) => {
		const r = random(5);
		const word = () => `w${Math.floor(r() * 2000)}`;
		const was = Array.from({ length: lines }, () => Array.from({ length: words }, word));
		const now = was.map((line) => line.map((w, i) => (i % 3 ? w : word())));
		return [was, now].map((t) => t.map((l) => l.join(' ')).join('\n'));
	};
	// The quickest of five, so a busy machine does not count: about 30, 20 and 50 ms. Without the limits 2,000, 6,000 and more.
	it.each([[50, 100], [40, 1000], [200, 1000]])('%i lines of %i words: the page does not stand still', (lines, words) => {
		const [a, b] = pasted(lines, words);
		const took = Array.from({ length: 5 }, () => {
			const t = performance.now();
			expect(stepsOf(a, b).reduce(stepped, a) === b).toBe(true);
			return performance.now() - t;
		});
		expect(Math.min(...took)).toBeLessThan(500);
	});
	it('what another tab typed in one of the lines meanwhile is still there, once', () => {
		const [a, b] = pasted(40, 1000);
		for (const line of [0, 20, 39]) {
			const theirs = a.split('\n').map((l, i) => (i === line ? l.replace(' ', ' theirs ') : l)).join('\n');
			const both = bothTyped(a, theirs, b);
			expect(both.split('theirs')).toHaveLength(2);
			expect(both.split('\n').filter((l) => b.split('\n').includes(l)).length, 'every other pasted line is whole').toBeGreaterThan(38);
		}
	});
});

describe('bothTyped: one text of two typed on the same one', () => {
	it.each([
		['mine first', 'a\nb\n', 'a\nb\nT\n', 'M\na\nb\n', 'M\na\nb\nT\n'],
		['theirs first', 'a\nb\n', 'T\na\nb\n', 'a\nb\nM\n', 'T\na\nb\nM\n'],
		['both at the end', 'a\n', 'a\nT\n', 'a\nM\n', 'a\nT\nM\n'],
		['both at an end with no line break', 'a', 'a\nT', 'a\nM', 'a\nT\nM'],
		['both on the empty last line', 'a\n', 'a\nT', 'a\nM', 'a\nT\nM'],
		['mine on the empty last line, which they took out', 'a\n', 'a', 'a\nM', 'a\nM'],
		['the same line', 'a\nb\n', 'aT\nb\n', 'aM\nb\n', 'aTM\nb\n'],
		['the same line, with a new slide after it', 'a\n---\nb', 'aT\n---\nbT', 'aM\n---\nb\n\n---\n\nM', 'aTM\n---\nbT\n\n---\n\nM'],
		['mine only deletes what they changed', 'a\nb\n', 'a\nbT\n', 'a\n', 'a\nT'],
		['mine is what it was', 'a\n', 'a\nT\n', 'a\n', 'a\nT\n'],
	])('%s', (_, base, theirs, mine, both) => expect(bothTyped(base, theirs, mine)).toBe(both));
	it.each([
		['in its middle', 'aa\nbX cc\ndd\n', 'aa\ndd\n', 'aa\nX\ndd\n'],
		['in two places of it', 'aa\nXb ccY\ndd\n', 'aa\ndd\n', 'aa\nXY\ndd\n'],
		['with the line above it changed too', 'aa\nXb cc\ndd\n', 'a\ndd\n', 'a\nX\ndd\n'],
		['the first one', 'aa\nXb cc\ndd\n', 'dd\n', 'X\ndd\n'],
	])('typed on a line that they took out, %s: it has a line of its own there', (_, mine, theirs, both) => expect(bothTyped('aa\nb cc\ndd\n', theirs, mine)).toBe(both));
	it.each([
		['one change', 'a\nb\n', 'a\nT\nb\n', 'a\nT\nb\n', 'a\nT\nb\n'],
		['its first line', 'a\nb\n', 'a\nX\nT\nb\n', 'a\nX\nM\nb\n', 'a\nX\nT\nM\nb\n'],
		['its last line', 'a\nb\n', 'a\nT\nX\nb\n', 'a\nM\nX\nb\n', 'a\nM\nT\nX\nb\n'],
		['only an empty line', 'a\nb\n', 'a\n\nT\nb\n', 'a\n\nM\nb\n', 'a\n\nT\n\nM\nb\n'],
	])('the same typed on both sides at one place, %s: once, but an empty line twice', (_, base, theirs, mine, both) => expect(bothTyped(base, theirs, mine)).toBe(both));
	it.each([
		['mine went on', ' W3.', ' W3. G3.', ' W3. G3.'],
		['theirs went on', ' W3. G3.', ' W3.', ' W3. G3.'],
		['mine went on, cut in a word', ' one two thr', ' one two three', ' one two three'],
		['two people start with the same letters', ' to', ' today', ' to today'],
	])('one text on both sides, which one has more of, %s: once', (_, theirs, mine, both) => expect(bothTyped('a\nb.\n', `a\nb.${theirs}\n`, `a\nb.${mine}\n`)).toBe(`a\nb.${both}\n`));
	it('keeps every line typed on either side, once, wherever they were typed', () => {
		const at = (n: number, k: number) => (n * 7919 + k * 104729) % 97;
		for (let n = 0; n < 3000; n++) {
			const base = Array.from({ length: at(n, 1) % 6 }, (_, i) => `line ${i}`);
			const edit = (who: string, k: number) => {
				const out = [...base];
				for (let i = 0; i < 1 + (at(n, k) % 3); i++) out.splice(at(n, k + i) % (out.length + 1), at(n, k + i + 9) % 4 ? 0 : 1, `${who}${i}`);
				return out;
			};
			const [t, m] = [edit('theirs', 2), edit('mine', 5)];
			const got = bothTyped(base.map((l) => `${l}\n`).join(''), t.map((l) => `${l}\n`).join(''), m.map((l) => `${l}\n`).join('')).split('\n');
			for (const l of [...t, ...m].filter((x) => !x.startsWith('line'))) expect(got.filter((x) => x === l), `order ${n}: ${l}`).toHaveLength(1);
			expect(new Set(got.filter((x) => x.startsWith('line'))).size).toBe(got.filter((x) => x.startsWith('line')).length);
		}
	});
});
