import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { type LeftBehind, leftBehind } from './left-behind';

const DECK = '# One\n\nalpha\n\n---\n\n# Two\n\nbeta\n\n---\n\n# Three\n\ngamma\n';

/** People on one deck, none of whom hears of the others until `meet`. The first one typed the whole deck. */
function people(n = 2, deck = DECK) {
	const docs = Array.from({ length: n }, () => new Y.Doc());
	docs[0].getText('t').insert(0, deck);
	const seen = new Map<number, Record<string, number>>();
	const tell = () => {
		for (const d of docs) seen.set(d.clientID, Object.fromEntries(docs.map((x) => [x.clientID, Y.getState(d.store, x.clientID)])));
	};
	const found: LeftBehind[][] = docs.map(() => []);
	const text = (i: number) => docs[i].getText('t');
	const meet = () => {
		for (const a of docs) for (const b of docs) if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
		tell();
	};
	meet();
	docs.forEach((d, i) => {
		let before = text(i).toString();
		text(i).observe((e) => {
			if (!e.transaction.local) found[i].push(...leftBehind(before, e.delta, text(i), d.clientID, seen));
			before = text(i).toString();
		});
	});
	return {
		text: (i: number) => text(i).toString(),
		found,
		meet,
		add: (i: number, after: string, words: string) => text(i).insert(text(i).toString().indexOf(after) + after.length, words),
		cut: (i: number, from: string, to?: string) => {
			const s = text(i).toString();
			const at = s.indexOf(from);
			text(i).delete(at, (to ? s.indexOf(to, at + 1) : s.length) - at);
		},
	};
}
/** The text without the letters found in it. */
const cleaned = (text: string, found: LeftBehind[]) => found.flatMap((x) => x.now).sort((a, b) => b.from - a.from).reduce((t, r) => t.slice(0, r.from) + t.slice(r.to), text);

describe('words whose slide a co-editor deleted before they had them', () => {
	for (const author of [0, 1]) {
		it.each([
			['a new note', '# Two\n\nbeta', '\n\n<!-- @say{MINE} -->', 'say', 'MINE', ''],
			['a line of the slide', '# Two\n\nbeta', '\n\nMINE', 'text', 'MINE', ''],
			['a word in a line', '# Tw', 'MINE', 'text', '# TwMINEo', ''],
		])(`are found by their author alone (person ${author}): %s`, (_, after, typed, field, text, was) => {
			const p = people(3);
			const other = author ? 0 : 1;
			p.add(author, after, typed);
			p.cut(other, '# Two', '# Three');
			p.meet();
			expect(p.found[author]).toHaveLength(1);
			expect(p.found[author][0].words).toEqual([{ field, text, was }]);
			expect(p.found[author][0].slide.trim()).toBe('# Two\n\nbeta');
			expect(cleaned(p.text(author), p.found[author])).toBe('# One\n\nalpha\n\n---\n\n# Three\n\ngamma\n');
			expect([p.found[other], p.found[2]]).toEqual([[], []]);
		});
	}

	it('are the whole note when only some of its letters are new', () => {
		const p = people(2, DECK.replace('beta', 'beta\n\n<!-- @say{old words} -->'));
		p.add(1, 'old', ' and MINE');
		p.cut(0, '# Two', '# Three');
		p.meet();
		expect(p.found[1].map((x) => x.words)).toEqual([[{ field: 'say', text: 'old and MINE words', was: 'old words' }]]);
	});

	it('are found when the slide goes with the separator above it, also the first and the last slide', () => {
		const p = people();
		p.add(1, 'alpha', ' MINE1');
		p.add(1, 'gamma', ' MINE3');
		p.cut(0, '# One', '# Two');
		p.cut(0, '\n---\n\n# Three');
		p.meet();
		expect(p.found[1].map((x) => x.words.map((w) => w.text))).toEqual([['alpha MINE1'], ['gamma MINE3']]);
	});

	it('are found by each of two authors, who take out only their own', () => {
		const p = people(3);
		p.add(0, 'beta', ' HOST');
		p.add(1, '# Two', ' GUEST');
		p.cut(2, '# Two', '# Three');
		p.meet();
		const all = [...p.found[0], ...p.found[1]];
		expect(all.flatMap((x) => x.words.map((w) => w.text)).sort()).toEqual(expect.arrayContaining([expect.stringContaining('GUEST'), expect.stringContaining('HOST')]));
		expect(p.found[2]).toEqual([]);
	});

	it.each([
		['the deleter had them', (p: ReturnType<typeof people>) => { p.add(1, 'beta', ' MINE'); p.meet(); p.cut(0, '# Two', '# Three'); }],
		['the slide is joined to the one above, and its text stays', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '\n---\n\n# Two\n\n', 'beta'); }],
		['the slide is only emptied', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '# Two', '\n\n---\n\n# Three'); }],
		['a part of the text goes', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, 'beta', '\n\n---\n\n# Three'); }],
		['another slide goes', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '\n---\n\n# Three'); }],
		['the new letters are only spaces', (p) => { p.add(1, 'beta', '  \n'); p.cut(0, '# Two', '# Three'); }],
	] as [string, (p: ReturnType<typeof people>) => void][])('are not looked for when %s', (_, act) => {
		const p = people();
		act(p);
		p.meet();
		expect(p.found).toEqual([[], []]);
	});
});
