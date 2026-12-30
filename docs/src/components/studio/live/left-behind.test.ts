import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { seeded } from '@/test/seeded';
import { addSlideAfter, deleteSlide, moveSlide } from '../deck-apply';
import type { DeckOpResult } from '../deck-ops';
import { type LeftBehind, leftBehind } from './left-behind';
import { TextCarry } from './text-carry';

const DECK = '# One\n\nalpha\n\n---\n\n# Two\n\nbeta\n\n---\n\n# Three\n\ngamma\n';

const others = (seen: Map<number, Record<string, number>>, me: Y.Doc) => new Map([...seen].filter(([who]) => who !== me.clientID));

/** People on one deck, none of whom hears of the others until `meet`. The first one typed the whole deck. */
function people(n = 2, deck = DECK) {
	const docs = Array.from({ length: n }, () => new Y.Doc());
	docs[0].getText('t').insert(0, deck);
	const seen = new Map<number, Record<string, number>>();
	const tell = () => {
		for (const d of docs) seen.set(d.clientID, Object.fromEntries(Y.decodeStateVector(Y.encodeStateVector(d))));
	};
	const ids = docs.map((d) => new Set([d.clientID]));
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
			if (!e.transaction.local) found[i].push(...leftBehind(before, e.delta, text(i), ids[i], others(seen, d)));
			before = text(i).toString();
		});
	});
	return {
		text: (i: number) => text(i).toString(),
		found,
		meet,
		/** A reloaded browser has the same text, and types on under another id. */
		reload: (i: number) => {
			docs[i].clientID = new Y.Doc().clientID;
			ids[i].add(docs[i].clientID);
		},
		add: (i: number, after: string, words: string) => text(i).insert(text(i).toString().indexOf(after) + after.length, words),
		edit: (i: number, edits: ReturnType<typeof studioEdits>) => docs[i].transact(() => {
			for (const { from, to, insert } of edits) {
				text(i).delete(from, to - from);
				text(i).insert(from, insert);
			}
		}),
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

	it('are found by a browser that reloaded since it typed them', () => {
		const p = people();
		p.add(0, 'beta', ' MINE');
		p.reload(0);
		p.cut(1, '# Two', '# Three');
		p.meet();
		expect(p.found[0].map((x) => x.words.map((w) => w.text))).toEqual([['beta MINE']]);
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
		['a slide is added next to the one that goes', (p) => { p.add(1, 'beta\n', '\n---\n\n# New\n\nMINE\n'); p.cut(0, '\n---\n\n# Three'); }],
		['a slide is added after the one that goes', (p) => { p.add(1, 'gamma', '\n\n---\n\n# New\n\nMINE'); p.cut(0, '\n---\n\n# Three'); }],
		['the new letters are only spaces', (p) => { p.add(1, 'beta', '  \n'); p.cut(0, '# Two', '# Three'); }],
	] as [string, (p: ReturnType<typeof people>) => void][])('are not looked for when %s', (_, act) => {
		const p = people();
		act(p);
		p.meet();
		expect(p.found).toEqual([[], []]);
	});
});

/** What the Studio writes for a slide op on `text`. */
function studioEdits(text: string, { source, moved, active: slide }: DeckOpResult) {
	return new TextCarry(text).viewOf(text)?.placeKnown(source, true, { slide, moved })?.edits ?? [];
}

describe('one person types while another adds, moves or deletes one slide', () => {
	const NAMES = ['A', 'B', 'C', 'D'];
	const ops: [string, (deck: string) => DeckOpResult][] = NAMES.flatMap((h, n) => [
		[`deletes ${h}`, (deck: string) => deleteSlide(deck, n)] as [string, (deck: string) => DeckOpResult],
		[`adds after ${h}`, (deck: string) => addSlideAfter(deck, n, '# E\n\nbody E.')] as [string, (deck: string) => DeckOpResult],
		...NAMES.flatMap((_, to) => (to === n ? [] : [[`moves ${h} to ${to}`, (deck: string) => moveSlide(deck, n, to)] as [string, (deck: string) => DeckOpResult]])),
	]);
	it.each(ops)('%s', (what, op) => {
		const wrong: string[] = [];
		for (const end of ['', '\n']) for (const author of [0, 1]) for (const h of NAMES) for (const [where, after, words] of [['in a line', `body ${h}`, 'MINE'], ['at the end', `body ${h}.`, ' MINE'], ['as a note', `body ${h}.`, '\n\n<!-- @say{MINE} -->']]) {
			// Nothing follows the last slide of such a deck, so a slide put in after it is in the same place as what is typed there.
			if (!end && h === 'D' && where !== 'in a line' && /after D|to 3/.test(what)) continue;
			const p = people(2, NAMES.map((x) => `# ${x}\n\nbody ${x}.`).join('\n\n---\n\n') + end);
			p.add(author, after, words);
			p.edit(author ? 0 : 1, studioEdits(p.text(author ? 0 : 1), op(p.text(author ? 0 : 1))));
			p.meet();
			const deck = cleaned(p.text(author), p.found[author]);
			const on = deck.split('---').filter((x) => x.includes('MINE')).map((x) => x.match(/# \w/g)?.join());
			const waits = p.found[author].length;
			if (on.length + waits !== 1 || (on.length && on[0] !== `# ${h}`) || p.found[author ? 0 : 1].length) wrong.push(`${where} of ${h}, by ${author}${end && ', deck ends in a line break'}: on ${on}, waits ${waits}`);
		}
		expect(wrong, what).toEqual([]);
	});
});

type Word = { word: string; by: number; slide: string };
/** What went wrong with a word: `end` is the deck's slides, `boxes` what waits for each person, `chosen` that someone took it out. */
function wrongOf({ word, by, slide }: Word, end: string[], boxes: string[][], chosen: boolean): string[] {
	// The heading above the word: when each of two people took a separator, two slides are one, each word still under its own.
	// Words alone on a slide are on no other: someone emptied it, and its separators stayed.
	const on = end.flatMap((x) => x.split(word).slice(0, -1).map((above) => above.match(/# \w/g)?.at(-1)?.[2] ?? (/body|#/.test(x) ? 'no slide' : slide)));
	const waits = boxes[by].filter((x) => x.includes(word)).length;
	const checks: [boolean, string][] = [
		[on.some((x) => x !== slide), `is on ${on}, not ${slide}`],
		[!on.length && !waits && !chosen, 'is lost'],
		[on.length > 0 && waits > 0, 'is in the deck and waits'],
		[on.length > 1, 'is there twice'],
		[waits > 1, 'waits twice'],
		[boxes.some((b, i) => i !== by && b.some((x) => x === word)), 'waits for someone else'],
	];
	return checks.filter(([bad]) => bad).map(([, what]) => `${word} ${what}`);
}

/** `people` copies of one deck of four slides, with what waits for each person. `send` takes one's changes to another. */
function crowd(people: number, rescue: boolean) {
	const docs = Array.from({ length: people }, (_, i) => Object.assign(new Y.Doc(), { clientID: i + 1 }));
	const text = (i: number) => docs[i].getText('t');
	text(0).insert(0, ['A', 'B', 'C', 'D'].map((h) => `# ${h}\n\nbody ${h}.`).join('\n\n---\n\n').concat('\n'));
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
			const found = e.transaction.local || !rescue ? [] : leftBehind(before, e.delta, text(i), new Set([d.clientID]), seen[i]);
			before = text(i).toString();
			boxes[i].push(...found.flatMap((x) => x.words.map((w) => w.text)));
			const places = found.flatMap((x) => x.now).sort((a, b) => b.from - a.from);
			if (places.length) d.once('afterAllTransactions', () => d.transact(() => { for (const { from, to } of places) text(i).delete(from, to - from); }, 'left-behind'));
		});
	});
	return { docs, text, boxes, undo, send, all };
}

/**
 * People who add words, delete and move slides and undo, while each one's messages reach each other one in any order. Returns,
 * for every word that went wrong, what happened to it. `rescue` off: what the shared text does by itself.
 */
function session(rnd: (n: number) => number, people: number, rescue = true, moves = false) {
	const { docs, text, boxes, undo, send, all } = crowd(people, rescue);
	const out = new Set<string>();
	const words: Word[] = [];
	const slides = (i: number) => text(i).toString().split('\n\n---\n\n');
	const log: string[] = [];
	const studio = (i: number, op: DeckOpResult) => docs[i].transact(() => { for (const { from, to, insert } of studioEdits(text(i).toString(), op)) { text(i).delete(from, to - from); text(i).insert(from, insert); } });
	// Words go at the end of a slide, or inside it when people undo: a slide put back right after them can take words at the end.
	const undoes = rnd(2) === 1;
	/** Slide `n` of person `i`'s deck: its heading, its text, and where it starts. */
	const slideOf = (i: number, n: number) => {
		const all = slides(i);
		return { head: /^# (\w)/m.exec(all[n])?.[1], slide: all[n], count: all.length, at: all.slice(0, n).join('\n\n---\n\n').length + (n ? 7 : 0) };
	};
	const types = (i: number, n: number) => {
		const { head, slide, at } = slideOf(i, n);
		const word = `w${words.length}w`;
		words.push({ word, by: i, slide: head as string });
		text(i).insert(at + (undoes ? slide.indexOf('.') : slide.trimEnd().length), rnd(2) ? ` ${word}` : `\n\n<!-- @say{${word}} -->`);
		log.push(`${i} adds ${word} to ${head}`);
	};
	const changes = (i: number, n: number, moving: boolean) => {
		const { head, count } = slideOf(i, n);
		const to = moving ? (n + 1 + rnd(count - 1)) % count : null;
		studio(i, to === null ? deleteSlide(text(i).toString(), n) : moveSlide(text(i).toString(), n, to));
		log.push(`${i} ${to === null ? 'deletes' : 'moves'} ${head}${to === null ? '' : ` to ${to}`}`);
	};
	/** Person `i` does one thing. False when they only sent what they have. */
	const turn = (i: number): boolean => {
		const n = rnd(slides(i).length);
		const { head, count } = slideOf(i, n);
		const what = rnd(10);
		if (what < 3 && head) types(i, n);
		else if (what < 5 && count > 1) changes(i, n, false);
		else if (what < 6 && moves && count > 1) changes(i, n, true);
		else if (what < 6 && undoes) {
			undo[i].undo();
			log.push(`${i} undoes`);
		} else {
			const to = (i + 1 + rnd(people - 1)) % people;
			send(i, to);
			log.push(`${i} to ${to}`);
			return false;
		}
		return true;
	};
	for (let step = 0; step < 14; step++) {
		const i = rnd(people);
		const had = text(i).toString();
		// Words a person had and took out are not lost: they chose to.
		if (turn(i)) for (const { word } of words) if (had.includes(word) && !text(i).toString().includes(word)) out.add(word);
	}
	all();
	const differ = docs.some((_, i) => text(i).toString() !== text(0).toString());
	const wrong = [...(differ ? ['the decks differ'] : []), ...words.flatMap((w) => wrongOf(w, slides(0), boxes, out.has(w.word)))];
	return wrong.map((w) => `${w} [${log.join('; ')}]`);
}

describe('in any order of adding, deleting and undoing', () => {
	it.each([[2, false], [3, false], [2, true], [3, true]])('no word ends up on another slide, with %i people, moving slides too: %s', (people, moves) => {
		const run = (rescue: boolean) => {
			const rnd = seeded(people);
			return Array.from({ length: 600 }, () => session(rnd, people, rescue, moves)).flat();
		};
		const [alone, wrong] = [run(false), run(true)];
		expect(wrong.filter((w) => /is lost|differ|waits twice|someone else/.test(w))).toEqual([]);
		// Left where they are: three or more edits cross (each deletes a slide the other one types in), and it can't be told
		// whether someone kept the words on purpose.
		const placed = (all: string[]) => all.filter((w) => / is on | is there twice/.test(w)).length;
		expect(placed(alone), 'the shared text alone does move words').toBeGreaterThan(200);
		// A move is "take out here, put in there": of several that cross, some still leave words behind (#4767).
		expect(placed(wrong)).toBeLessThan(placed(alone) / (moves ? 4 : 50));
	});
});
