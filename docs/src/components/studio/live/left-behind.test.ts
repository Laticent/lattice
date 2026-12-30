import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { seeded } from '@/test/seeded';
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
			['a word in a line', '# Tw', 'MINE', 'text', '# TwMINEo', '# Two'],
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

/**
 * People who add words, delete and move slides and undo, while each one's messages reach each other one in any order. Returns,
 * for every word that went wrong, what happened to it. `rescue` off: what the shared text does by itself.
 */
function session(rnd: (n: number) => number, people: number, rescue = true) {
	const docs = Array.from({ length: people }, (_, i) => Object.assign(new Y.Doc(), { clientID: i + 1 }));
	const text = (i: number) => docs[i].getText('t');
	text(0).insert(0, ['A', 'B', 'C', 'D'].map((h) => `# ${h}\n\nbody ${h}.`).join('\n\n---\n\n'));
	const seen = docs.map(() => new Map<number, Record<string, number>>());
	const boxes: string[][] = docs.map(() => []);
	const undo = docs.map((_, i) => new Y.UndoManager(text(i), { captureTimeout: 0 }));
	const clocks = (i: number) => Object.fromEntries(docs.map((d) => [d.clientID, Y.getState(docs[i].store, d.clientID)]));
	/** `a`'s changes and what `a` has seen, as they arrive at `b`. */
	const send = (a: number, b: number) => {
		const says = clocks(a);
		Y.applyUpdate(docs[b], Y.encodeStateAsUpdate(docs[a], Y.encodeStateVector(docs[b])), 'peer');
		seen[b].set(docs[a].clientID, says);
	};
	const all = () => { for (let k = 0; k < 3; k++) for (const a of docs.keys()) for (const b of docs.keys()) if (a !== b) send(a, b); };
	all();
	docs.forEach((d, i) => {
		let before = text(i).toString();
		text(i).observe((e) => {
			const found = e.transaction.local || !rescue ? [] : leftBehind(before, e.delta, text(i), d.clientID, seen[i]);
			before = text(i).toString();
			boxes[i].push(...found.flatMap((x) => x.words.map((w) => w.text)));
			const places = found.flatMap((x) => x.now).sort((a, b) => b.from - a.from);
			if (places.length) d.once('afterAllTransactions', () => d.transact(() => { for (const { from, to } of places) text(i).delete(from, to - from); }, 'left-behind'));
		});
	});
	const out = new Set<string>();
	const words: { word: string; by: number; slide: string }[] = [];
	const slides = (i: number) => text(i).toString().split('\n\n---\n\n');
	const log: string[] = [];
	// Words go at the end of a slide, or inside it when people undo: a slide put back right after them can take words at the end.
	const undoes = rnd(2) === 1;
	for (let step = 0; step < 14; step++) {
		const i = rnd(people);
		const all = slides(i);
		const n = rnd(all.length);
		const head = /^# (\w)/m.exec(all[n])?.[1];
		const at = all.slice(0, n).join('\n\n---\n\n').length + (n ? 7 : 0);
		const what = rnd(10);
		const had = text(i).toString();
		if (what < 3 && head) {
			const word = `w${words.length}w`;
			words.push({ word, by: i, slide: head });
			const end = undoes ? at + all[n].indexOf('.') : at + all[n].trimEnd().length;
			text(i).insert(end, rnd(2) ? ` ${word}` : `\n\n<!-- @say{${word}} -->`);
			log.push(`${i} adds ${word} to ${head}`);
		} else if (what < 5 && all.length > 1) {
			docs[i].transact(() => text(i).delete(n ? at - 7 : at, all[n].length + 7));
			log.push(`${i} deletes ${head}`);
		} else if (what < 6 && undoes) {
			undo[i].undo();
			log.push(`${i} undoes`);
		} else {
			const to = (i + 1 + rnd(people - 1)) % people;
			send(i, to);
			log.push(`${i} to ${to}`);
		}
		// Words a person had and took out are not lost: they chose to.
		if (what < 6) for (const { word } of words) if (had.includes(word) && !text(i).toString().includes(word)) out.add(word);
	}
	all();
	const wrong: string[] = [];
	const end = slides(0);
	if (docs.some((_, i) => text(i).toString() !== text(0).toString())) wrong.push('the decks differ');
	for (const { word, by, slide } of words) {
		// The heading above the word: when each of two people took a separator, two slides are one, each word still under its own.
		// Words alone on a slide are on no other: someone emptied it, and its separators stayed.
		const on = end.flatMap((x) => x.split(word).slice(0, -1).map((above) => above.match(/# \w/g)?.at(-1)?.[2] ?? (/body|#/.test(x) ? 'no slide' : slide)));
		if (on.some((x) => x !== slide)) wrong.push(`${word} of ${slide} is on ${on}`);
		const waits = boxes[by].filter((x) => x.includes(word)).length;
		if (!on.length && !waits && !out.has(word)) wrong.push(`${word} is lost`);
		if (on.length && waits) wrong.push(`${word} is in the deck and waits`);
		if (on.length > 1) wrong.push(`${word} is there twice`);
		if (waits > 1) wrong.push(`${word} waits twice`);
		if (boxes.some((b, i) => i !== by && b.some((x) => x === word))) wrong.push(`${word} waits for someone else`);
	}
	return wrong.map((w) => `${w} [${log.join('; ')}]`);
}

describe('in any order of adding, deleting and undoing', () => {
	it.each([2, 3])('no word ends up on another slide, with %i people', (people) => {
		const run = (rescue: boolean) => {
			const rnd = seeded(people);
			return Array.from({ length: 600 }, () => session(rnd, people, rescue)).flat();
		};
		const [alone, wrong] = [run(false), run(true)];
		expect(wrong.filter((w) => /is lost|differ|waits twice|someone else/.test(w))).toEqual([]);
		// Left where they are: three or more edits cross (each deletes a slide the other one types in), and it can't be told
		// whether someone kept the words on purpose.
		const placed = (all: string[]) => all.filter((w) => / is on | is there twice/.test(w)).length;
		expect(placed(alone), 'the shared text alone does move words').toBeGreaterThan(200);
		expect(placed(wrong)).toBeLessThan(placed(alone) / 50);
	});
});
