import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { seeded } from '@/test/seeded';
import { addSlideAfter, deleteSlide, moveSlide } from '../deck-apply';
import type { DeckOpResult } from '../deck-ops';
import { afterChange, BreakKeeper } from './break-keeper';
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

	// The delete takes the separator above the slide, so my letters come right after the last letter of the slide above.
	it.each(['alpha', '- a bullet', 'alpha.'])('are found at the start of a line, and over a word, below a slide that ends in %j', (last) => {
		const deck = DECK.replace('alpha', last);
		for (const [typed, over, was] of [['MINE ', '', 'beta'], ['MINE', 'beta', '']]) for (const op of [deleteSlide(deck, 1), moveSlide(deck, 1, 2)]) {
			const p = people(2, deck);
			const at = deck.indexOf('beta');
			p.edit(1, [{ from: at, to: at + over.length, insert: typed }]);
			p.edit(0, studioEdits(deck, op));
			p.meet();
			expect(p.found[1].map((x) => x.words)).toEqual([[{ field: 'text', text: over ? 'MINE' : 'MINE beta', was }]]);
			expect(cleaned(p.text(1), p.found[1])).not.toContain('MINE');
		}
	});

	it.each([
		['nested bullets, with their indentation', '- Title', '\n  - body one', '  - body one', ''],
		['code, with its indentation', 'def f():', '\n    return 1', '    return 1', ''],
		['two paragraphs, apart', 'beta', '\n\nfirst\n\nsecond', 'first\n\nsecond', ''],
	])('are kept as they were typed: %s', (_, line, typed, text, was) => {
		const p = people(2, DECK.replace('beta', line));
		p.add(1, line, typed);
		p.cut(0, '# Two', '# Three');
		p.meet();
		expect(p.found[1].map((x) => x.words)).toEqual([[{ field: 'text', text, was }]]);
	});

	it('are one text when two lines of the slide have some, with what is between them', () => {
		const p = people(2, DECK.replace('beta', 'beta\n\n<!-- @say{said} -->\n\nmore'));
		p.add(1, '# Two', ' MINE1');
		p.add(1, 'more', ' MINE2');
		p.cut(0, '# Two', '# Three');
		p.meet();
		expect(p.found[1].map((x) => x.words)).toEqual([[{ field: 'text', text: '# Two MINE1\n\nbeta\n\nmore MINE2', was: '# Two\n\nbeta\n\nmore' }]]);
	});

	it('are not looked for when the other person had them and says so late: their change has the letters next to its own', () => {
		const [me, other] = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
		const [mine, theirs] = [me, other].map((d) => d.getText('t'));
		mine.insert(0, DECK);
		Y.applyUpdate(other, Y.encodeStateAsUpdate(me));
		const said = new Map([[2, { 1: DECK.length }]]);
		mine.insert(DECK.indexOf('beta') + 4, ' mine');
		Y.applyUpdate(other, Y.encodeStateAsUpdate(me));
		// They put slide Four in the place of slide Two, and their edit keeps the last letter of what I typed.
		const slide = '# Two\n\nbeta min';
		other.transact(() => {
			theirs.delete(theirs.toString().indexOf(slide), slide.length);
			theirs.insert(DECK.indexOf('# Two'), '# Four\n\ndelta on ');
			theirs.delete(theirs.toString().indexOf('\n---\n\n# Three'), 7);
		});
		const before = mine.toString();
		let found: LeftBehind[] | undefined;
		mine.observe((e) => { found = leftBehind(before, e.delta, mine, new Set([1]), said); });
		Y.applyUpdate(me, Y.encodeStateAsUpdate(other));
		expect(found).toEqual([]);
	});

	it.each([
		['the deleter had them', (p: ReturnType<typeof people>) => { p.add(1, 'beta', ' MINE'); p.meet(); p.cut(0, '# Two', '# Three'); }],
		['the slide is joined to the one above, and its text stays', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '\n---\n\n# Two\n\n', 'beta'); }],
		['the slide is only emptied', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '# Two', '\n\n---\n\n# Three'); }],
		['a part of the text goes', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, 'beta', '\n\n---\n\n# Three'); }],
		['another slide goes', (p) => { p.add(1, 'beta', ' MINE'); p.cut(0, '\n---\n\n# Three'); }],
		['a slide is added next to the one that goes', (p) => { p.add(1, 'beta\n', '\n---\n\n# New\n\nMINE\n'); p.cut(0, '\n---\n\n# Three'); }],
		['a slide is added after the one that goes', (p) => { p.add(1, 'gamma', '\n\n---\n\n# New\n\nMINE'); p.cut(0, '\n---\n\n# Three'); }],
		['they run on into a word that stays', (p) => { p.add(1, 'beta\n\n---\n\n# ', 'MINE'); p.cut(0, '\n---\n\n# Two', 'Three'); }],
		['they hold a slide break', (p) => { p.add(1, 'beta', ' MINE\n---\n\n# New\n\nnew'); p.cut(0, '# Two', '# Three'); }],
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
		for (const last of ['.', '']) for (const end of ['', '\n']) for (const author of [0, 1]) for (const h of NAMES) for (const [where, after, words] of [['in a line', `body ${h}`, last && 'MINE'], ['at the end', `body ${h}${last}`, ' MINE'], ['at the start of a line', `# ${h}\n\n`, 'MINE '], ['as a note', `body ${h}${last}`, '\n\n<!-- @say{MINE} -->']]) {
			if (!words) continue;
			// Nothing follows the last slide of such a deck, so a slide put in after it is in the same place as what is typed there.
			if (!end && h === 'D' && /^a[ts] (the end|a note)/.test(where) && /after D|to 3/.test(what)) continue;
			const p = people(2, NAMES.map((x) => `# ${x}\n\nbody ${x}${last}`).join('\n\n---\n\n') + end);
			p.add(author, after, words);
			p.edit(author ? 0 : 1, studioEdits(p.text(author ? 0 : 1), op(p.text(author ? 0 : 1))));
			p.meet();
			const deck = cleaned(p.text(author), p.found[author]);
			const on = deck.split('---').filter((x) => x.includes('MINE')).map((x) => x.match(/# \w/g)?.join());
			const waits = p.found[author].length;
			if (on.length + waits !== 1 || (on.length && on[0] !== `# ${h}`) || p.found[author ? 0 : 1].length) wrong.push(`${where} of ${h}, which ends in ${last || 'a letter'}, by ${author}${end && ', deck ends in a line break'}: on ${on}, waits ${waits}`);
		}
		expect(wrong, what).toEqual([]);
	});
});

type Word = { word: string; by: number; slide: string };
/** What went wrong with a word: `end` is the deck's slides, `boxes` what waits for each person, `known` the same without their
 *  new letters, `chosen` that someone took it out. */
function wrongOf({ word, by, slide }: Word, end: string[], boxes: string[][], known: string[][], chosen: boolean): string[] {
	// The heading above the word: when each of two people took a separator, two slides are one, each word still under its own.
	// Words alone on a slide are on no other: someone emptied it, and its separators stayed.
	const on = end.flatMap((x) => x.split(word).slice(0, -1).map((above) => above.match(/# \w/g)?.at(-1)?.[2] ?? (/body|#/.test(x) ? 'no slide' : slide)));
	const alone = on.length > 0 && end.some((x) => x.includes(word) && !/body|#/.test(x)) && end.some((x) => x.includes(`# ${slide}`));
	const waits = boxes[by].filter((x) => x.includes(word)).length;
	const checks: [boolean, string][] = [
		[on.some((x) => x !== slide), `is on ${on}, not ${slide}`],
		[alone, `is on a page of its own, not on ${slide}`],
		[!on.length && !waits && !chosen, boxes.some((b) => b.some((x) => x.includes(word))) ? 'waits only for someone else' : 'is lost'],
		// The box shows the whole line. A word on it that the others had went along with the slide they moved.
		[on.length > 0 && boxes[by].some((x, i) => x.includes(word) && !known[by][i].includes(word)), 'is in the deck and waits'],
		[on.length > 1, 'is there twice'],
		[waits > 1, 'waits twice'],
		[boxes.some((b, i) => i !== by && b.some((x) => x === word)), 'waits for someone else'],
	];
	return checks.filter(([bad]) => bad).map(([, what]) => `${word} ${what}`);
}

/** Types `word` on the slide `slide` that starts at `at`: at its end, at the start of a line, over a word, or as a note. When people
 *  undo (`inside`), after its first word instead of at its end: a slide put back right after words at the end can take them. */
function typeOn(text: Y.Text, { at, slide }: { at: number; slide: string }, word: string, how: number, inside: boolean) {
	const body = slide.indexOf('body');
	const end = inside && body >= 0 ? body + 4 : slide.trimEnd().length;
	if (how === 1) text.insert(at + (inside ? slide.trimEnd().length - 1 : end), `\n\n<!-- @say{${word}} -->`);
	else if (how < 2 || body < 0) text.insert(at + end, ` ${word}`);
	else (text.doc as Y.Doc).transact(() => {
		if (how === 3) text.delete(at + body, 4);
		text.insert(at + body, how === 3 ? word : `${word} `);
	});
}

/** `people` copies of one deck of four slides, each ending in `end`, with what waits for each person. `send` takes one's changes to another. */
function crowd(people: number, rescue: boolean, end: string, stale: (n: number) => number = () => 0) {
	const docs = Array.from({ length: people }, (_, i) => Object.assign(new Y.Doc(), { clientID: i + 1 }));
	const text = (i: number) => docs[i].getText('t');
	text(0).insert(0, ['A', 'B', 'C', 'D'].map((h) => `# ${h}\n\nbody ${h}${end}`).join('\n\n---\n\n').concat('\n'));
	const seen = docs.map(() => new Map<number, Record<string, number>>());
	const boxes: string[][] = docs.map(() => []);
	/** What waits for each person as it was without their new letters: what everyone had. */
	const known: string[][] = docs.map(() => []);
	const undo = docs.map((_, i) => new Y.UndoManager(text(i), { captureTimeout: 0 }));
	const clocks = (i: number) => Object.fromEntries(docs.map((d) => [d.clientID, Y.getState(docs[i].store, d.clientID)]));
	/** `a`'s changes and what `a` has seen, as they arrive at `b`. */
	const breaks: BreakKeeper[] = [];
	/** The changes each person made or heard, in order, and how many of them each other one was sent. */
	const made = docs.map((d) => [Y.encodeStateAsUpdate(d)]);
	const told = docs.map(() => docs.map(() => 0));
	docs.forEach((d, i) => void d.on('update', (update: Uint8Array) => made[i].push(update)));
	const send = (a: number, b: number) => {
		const says = clocks(a);
		// Each change by itself, as a session sends them.
		for (const update of made[a].slice(told[a][b])) {
			breaks[b]?.hears(update);
			Y.applyUpdate(docs[b], update, 'peer');
		}
		told[a][b] = made[a].length;
		// `stale`: what `a` has reaches `b` late, so `b` may know less than is true.
		if (!stale(2)) seen[b].set(docs[a].clientID, says);
	};
	const dropped: string[] = [];
	const all = () => { for (let k = 0; k < 3; k++) for (const a of docs.keys()) for (const b of docs.keys()) if (a !== b) send(a, b); };
	all();
	docs.forEach((d, i) => {
		let before = text(i).toString();
		const keeper = new BreakKeeper(text(i), undefined, (origin) => origin === undo[i]);
		breaks[i] = keeper;
		text(i).observe((e) => {
			const found = e.transaction.local || !rescue ? [] : leftBehind(before, e.delta, text(i), new Set([d.clientID]), seen[i]);
			const had = before;
			before = text(i).toString();
			boxes[i].push(...found.flatMap((x) => x.words.map((w) => w.text)));
			known[i].push(...found.flatMap((x) => x.words.map((w) => w.was)));
			const places = found.flatMap((x) => x.now).sort((a, b) => b.from - a.from);
			if (places.length) afterChange(d, () => d.transact(() => { for (const { from, to } of places) text(i).delete(from, to - from); }, 'left-behind'));
			keeper.changed(e, before, places);
			// The promise: each word the deck had before letters were taken out is still in it, or waits for me.
			if (e.transaction.origin === 'left-behind') dropped.push(...(had.match(/w\d+w/g) ?? []).filter((w) => !before.includes(w) && !boxes[i].some((x) => x.includes(w))).map((w) => `${w} was taken out and not kept`));
		});
	});
	return { docs, text, boxes, known, undo, send, all, dropped };
}

/**
 * People who add words, delete and move slides and undo, while each one's messages reach each other one in any order. Returns,
 * for every word that went wrong, what happened to it. `rescue` off: what the shared text does by itself.
 * `mix`: they add slides too, and undo in a session with moves.
 */
function session(rnd: (n: number) => number, people: number, rescue = true, moves = false, late = false, mix = false) {
	// A slide's text ends in a full stop, or in a letter, as a bullet does.
	const end = rnd(2) ? '.' : '';
	const { docs, text, boxes, known, undo, send, all, dropped } = crowd(people, rescue, end, late ? rnd : undefined);
	const out = new Set<string>();
	const words: Word[] = [];
	const slides = (i: number) => text(i).toString().split('\n\n---\n\n');
	const log: string[] = [];
	const studio = (i: number, op: DeckOpResult) => docs[i].transact(() => { for (const { from, to, insert } of studioEdits(text(i).toString(), op)) { text(i).delete(from, to - from); text(i).insert(from, insert); } });
	const undoes = rnd(2) === 1;
	let added = 0;
	/** Slide `n` of person `i`'s deck: its heading, its text, and where it starts. */
	const slideOf = (i: number, n: number) => {
		const all = slides(i);
		return { head: /^# (\w)/m.exec(all[n])?.[1], slide: all[n], count: all.length, at: all.slice(0, n).join('\n\n---\n\n').length + (n ? 7 : 0) };
	};
	const types = (i: number, n: number) => {
		const { head, slide, at } = slideOf(i, n);
		const word = `w${words.length}w`;
		words.push({ word, by: i, slide: head as string });
		typeOn(text(i), { at, slide }, word, rnd(4), undoes);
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
		const what = rnd(mix ? 12 : 10);
		if (what < 3 && head) types(i, n);
		else if (what < 5 && count > 1) changes(i, n, false);
		else if (what < 6 && moves && count > 1) changes(i, n, true);
		else if (what >= 10) {
			const name = String.fromCharCode(69 + added++);
			studio(i, addSlideAfter(text(i).toString(), n, `# ${name}\n\nbody ${name}${end}`));
			log.push(`${i} adds slide ${name} after ${head}`);
		} else if (what < (mix ? 7 : 6) && undoes) {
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
	const wrong = [...(differ ? ['the decks differ'] : []), ...dropped, ...words.flatMap((w) => wrongOf(w, slides(0), boxes, known, out.has(w.word)))];
	return wrong.map((w) => `${w} [${log.join('; ')}]`);
}

describe('in any order of adding, deleting and undoing', () => {
	// The last column: they add slides too, and undo in a session with moves.
	const SESSIONS: [number, boolean, boolean][] = [false, true].flatMap((mix) => [false, true].flatMap((moves) => [2, 3].map((people): [number, boolean, boolean] => [people, moves, mix])));
	const RUNS = Number(process.env.LEFT_BEHIND_RUNS ?? 600);
	const count = (all: string[], what: RegExp) => all.filter((w) => what.test(w)).length;

	it.each(SESSIONS)('no word ends up on another slide, with %i people, moving slides too: %s, adding slides too: %s', (people, moves, mix) => {
		const run = (rescue: boolean) => {
			const rnd = seeded(people);
			return Array.from({ length: RUNS }, () => session(rnd, people, rescue, moves, false, mix)).flat();
		};
		const [alone, wrong] = [run(false), run(true)];
		expect(wrong.filter((w) => /is lost|differ|not kept/.test(w))).toEqual([]);
		// Left where they are: three or more edits cross (each deletes a slide the other one types in), and it can't be told
		// whether someone kept the words on purpose.
		const placed = (all: string[]) => count(all, / is on (?!a page)| is there twice/);
		expect(placed(alone), 'the shared text alone does move words').toBeGreaterThan(100);
		// A move is "take out here, put in there", and so is Undo of a delete: of several that cross, some still leave words
		// behind (#4767).
		expect(placed(wrong)).toBeLessThan(placed(alone) / (moves || mix ? 4 : 50));
		// Kept, and in the deck: someone moved the slide, or brought it back, before they heard that the words were taken out.
		expect(count(wrong, /deck and waits|waits twice|someone else/)).toBeLessThan(RUNS / 40);
	});

	// Taking words out rests on what the others said they have. Said late, it can be wrong, and then too no word may go.
	it.each(SESSIONS)('no word is lost when what people have is said late, with %i people, moving slides too: %s, adding slides too: %s', (people, moves, mix) => {
		const rnd = seeded(people + 10);
		const wrong = Array.from({ length: RUNS }, () => session(rnd, people, true, moves, true, mix)).flat();
		expect(wrong.filter((w) => /is lost|differ|not kept/.test(w))).toEqual([]);
	});
});
describe('what crosses in a session, against the shared text alone', () => {
	type Op = 'types' | 'moves' | 'deletes' | 'adds';
	/** Everyone has the same deck, then each `op` is made by someone who has none of the others'. Then all arrive, in any order. */
	function round(rnd: (n: number) => number, plan: [who: number, op: Op][], rescue: boolean): string[] {
		const people = Math.max(...plan.map(([who]) => who)) + 1;
		const end = rnd(2) ? '.' : '';
		const { docs, text, boxes, known, send, all } = crowd(people, rescue, end);
		// Who has the lower id comes first where two people write in one place, so either may.
		const turn = rnd(people);
		const words: Word[] = [];
		const out = new Set<string>();
		plan.forEach(([who, op], k) => {
			const i = (who + turn) % people;
			const all = text(i).toString().split('\n\n---\n\n');
			const n = rnd(all.length);
			const had = text(i).toString();
			if (op === 'types') {
				words.push({ word: 'w0w', by: i, slide: /^# (\w)/m.exec(all[n])?.[1] as string });
				typeOn(text(i), { at: all.slice(0, n).join('\n\n---\n\n').length + (n ? 7 : 0), slide: all[n] }, 'w0w', rnd(4), false);
			} else {
				const to = (n + 1 + rnd(all.length - 1)) % all.length;
				const made = op === 'moves' ? moveSlide(had, n, to) : op === 'deletes' ? deleteSlide(had, n) : addSlideAfter(had, n, `# ${'WXYZ'[k]}\n\nbody ${'WXYZ'[k]}${end}`);
				docs[i].transact(() => { for (const { from, to: end, insert } of studioEdits(had, made)) { text(i).delete(from, end - from); text(i).insert(from, insert); } });
			}
			if (had.includes('w0w') && !text(i).toString().includes('w0w')) out.add('w0w');
		});
		for (let k = 0; k < people * 2; k++) {
			const a = rnd(people);
			send(a, (a + 1 + rnd(people - 1)) % people);
		}
		all();
		return words.flatMap((w) => wrongOf(w, text(0).toString().split('\n\n---\n\n'), boxes, known, out.has(w.word)));
	}
	const RUNS = Number(process.env.LEFT_BEHIND_RUNS ?? 400);
	it.each<[string, [number, Op][], perThousand: number]>([
		['one move', [[0, 'types'], [1, 'moves']], 0],
		['one delete', [[0, 'types'], [1, 'deletes']], 0],
		['one added slide', [[0, 'types'], [1, 'adds']], 0],
		['two moves by one person', [[0, 'types'], [1, 'moves'], [1, 'moves']], 0],
		['a move, then a delete, by one person', [[0, 'types'], [1, 'moves'], [1, 'deletes']], 40],
		['moves by two people', [[0, 'types'], [1, 'moves'], [2, 'moves']], 0],
		['a move and a delete by two people', [[0, 'types'], [1, 'moves'], [2, 'deletes']], 0],
		['a move and an added slide by two people', [[0, 'types'], [1, 'moves'], [2, 'adds']], 0],
		// My own delete just before I type: the shared text puts my letters after what I deleted, and a new slide goes between.
		['my own delete, and one added slide', [[0, 'deletes'], [0, 'types'], [1, 'adds']], 100],
	])('%s: nothing is lost, and nothing goes wrong that the shared text alone gets right', (_what, plan, perThousand) => {
		const arm = (rescue: boolean) => {
			const rnd = seeded(7);
			return Array.from({ length: RUNS }, () => round(rnd, plan, rescue));
		};
		const [alone, here] = [arm(false), arm(true)];
		expect(here.flat().filter((w) => /is lost|waits twice|someone else/.test(w))).toEqual([]);
		expect(here.filter((w, k) => w.length > 0 && alone[k].length === 0)).toEqual([]);
		expect(here.filter((w) => w.length > 0).length * 1000 / RUNS).toBeLessThanOrEqual(perThousand);
	});
});

describe('what the others have', () => {
	it('cannot be read from their change: a delete that left my words on purpose is the same change', () => {
		const change = (had: boolean) => {
			const [me, other] = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
			me.getText('t').insert(0, DECK);
			Y.applyUpdate(other, Y.encodeStateAsUpdate(me));
			me.getText('t').insert(DECK.indexOf('beta') + 4, ' mine');
			if (had) Y.applyUpdate(other, Y.encodeStateAsUpdate(me));
			const t = other.getText('t');
			// Slide Two and the separator above it, but not my words if they are there.
			const take = (what: string) => t.delete(t.toString().indexOf(what), what.length);
			other.transact(() => take('\n\n---\n\n# Two\n\nbeta'));
			return Buffer.from(Y.encodeStateAsUpdate(other, Y.encodeStateVector(me))).toString('hex');
		};
		expect(change(true)).toBe(change(false));
	});
});
