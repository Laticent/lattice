import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { seeded } from '@/test/seeded';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import { fitsSession, SlideDoc, type SlideEvent } from './slide-doc';
import { firstKeys, keyBetween } from './slide-key';
import { editOf } from './text-carry';

type Rnd = (n: number) => number;
const RUNS = Number(process.env.RUNS ?? 150);
const BODY = ['body X', 'body X\n\n- one\n- two', 'body X\n\n```js\nlet a = 1;\n---\nrun()\n```', 'body X 🎉', 'body X\n\n<!-- @note{hint} -->', 'body X\n\n> q'];
const BREAKS = ['\n\n---\n\n', '\n\n\n---\n\n\n', '\n\n---\n', '\n\n---  \n\n', '\n\n***\n\n'];
const deck = (r: Rnd, n = 4) => (r(3) ? '' : '---\ntheme: x\n---\n\n') + Array.from({ length: n }, (_, i) => `# ${'ABCDEFGH'[i]}\n\n${BODY[r(BODY.length)].replace('X', 'ABCDEFGH'[i])}`).join(BREAKS[r(BREAKS.length)]) + ['', '\n', '\n\n', ' \n'][r(4)];

/** `n` people in one session on `text`. */
function people(text: string, n: number) {
	const docs = Array.from({ length: n }, (_, c) => Object.assign(new Y.Doc(), { clientID: c + 1 }));
	const decks = docs.map((d) => new SlideDoc(d));
	decks[0].seed(text);
	const pass = (a: number, b: number) => Y.applyUpdate(docs[b], Y.encodeStateAsUpdate(docs[a], Y.encodeStateVector(docs[b])), 'peer');
	const sync = () => { for (let k = 0; k < 2; k++) for (const a of docs.keys()) for (const b of docs.keys()) if (a !== b) pass(a, b); };
	sync();
	return { docs, decks, pass, sync };
}
/** The slide panel: deletes, moves, copies or adds a slide. */
function slideOp(d: SlideDoc, r: Rnd) {
	const was = d.toString();
	const n = buildDeckIndex(was).units.length;
	const [i, k] = [r(n), r(4)];
	const x = k === 0 && n > 1 ? deleteSlide(was, i) : k === 1 && n > 1 ? moveSlide(was, i, (i + 1 + r(n - 1)) % n) : k === 2 ? duplicateSlide(was, i) : addSlideAfter(was, i, '# N\n\nnew');
	d.write(x.source, { slide: x.active, moved: x.moved });
	return { what: `${['delete', 'move', 'copy', 'add'][k]} ${i}`, was, want: x.source };
}
const TYPED = ['x', '\n', ' word', '\n\n---\n\n# S\n\nnew', '---', '-', '```\n', '# T\n\n', '\n---\n', '---\na: 1\n---\n', '#'];
/** Typing, deleting or pasting anywhere in Source. */
function typeOp(d: SlideDoc, r: Rnd) {
	const was = d.toString();
	const half = (i: number) => (/[\udc00-\udfff]/.test(was[i] ?? '') ? i - 1 : i);
	const from = half(r(5) ? r(was.length + 1) : r(6));
	const size = r(3) ? 0 : r(3) ? 1 + r(3) : r(40);
	const to = half(Math.min(was.length, from + size));
	const insert = to > from && r(2) ? '' : TYPED[r(TYPED.length)];
	d.type([{ from: Math.min(from, to), to, insert }]);
	return { what: `${from}-${to} ${JSON.stringify(insert)}`, was, want: was.slice(0, from) + insert + was.slice(to) };
}

const eitherOp = (d: SlideDoc, r: Rnd) => (r(2) ? slideOp : typeOp)(d, r);

it.each([['the slide panel', slideOp], ['Source', typeOp], ['one and then the other', eitherOp]] as const)('one person: %s gives exactly the text meant, and Undo takes it back', (_, op) => {
	for (let seed = 1; seed <= RUNS; seed++) {
		const r = seeded(seed);
		const { decks: [d] } = people(deck(r), 1);
		for (let k = 0; k < 6; k++) {
			d.history.stopCapturing();
			const { what, was, want } = op(d, r);
			const at = `seed ${seed}, step ${k}: ${what} on ${JSON.stringify(was)}`;
			expect(d.toString(), at).toBe(want);
			if (was === want) continue;
			d.history.undo();
			expect(d.toString(), `${at}, undone`).toBe(was);
			d.history.redo();
			expect(d.toString(), `${at}, redone`).toBe(want);
		}
	}
}, 600_000);

it('three people: every copy ends the same, and each is told exactly what changed', () => {
	for (let seed = 1; seed <= RUNS; seed++) {
		const r = seeded(seed);
		const { docs, decks, pass, sync } = people(deck(r), 3);
		const shown = decks.map((d) => ({ text: d.toString() }));
		const log: string[] = [];
		for (const [i, d] of decks.entries()) {
			d.observe((e: SlideEvent) => {
				for (const s of e.steps) shown[i].text = shown[i].text.slice(0, s.from) + s.insert + shown[i].text.slice(s.to);
			});
		}
		for (let k = 0; k < 25; k++) {
			const [i, what] = [r(3), r(6)];
			if (what < 4) {
				const { what: did, want } = (what < 2 ? slideOp : typeOp)(decks[i], r);
				log.push(`${i} ${did}`);
				expect(decks[i].toString(), `seed ${seed}: ${log.join('; ')}`).toBe(want);
			} else if (what === 4) log.push(`${i} ${r(2) ? decks[i].history.undo() && 'undo' : decks[i].history.redo() && 'redo'}`);
			else pass(i, (i + 1 + r(2)) % 3);
			for (const [n, d] of decks.entries()) {
				const at = `seed ${seed}, person ${n}, after ${log.join('; ')}`;
				expect(shown[n].text, at).toBe(d.toString());
				expect(new SlideDoc(docs[n]).toString(), at).toBe(d.toString());
			}
		}
		sync();
		expect(new Set(decks.map(String)).size, `seed ${seed}: ${log.join('; ')}`).toBe(1);
	}
}, 600_000);

/** Breaks typed or pasted at a paragraph, words, new lines and slides: what people do, in any order. */
const CALM = ['x', '\n', ' word', '\n\n---\n\n', '---\n\n', '# T\n\n', '\n\n---\n\n# S\n\nnew'];
function calmOp(d: SlideDoc, r: Rnd) {
	const was = d.toString();
	const starts = [...was.matchAll(/(?<=\n)(?=\S)/g)].map((m) => m.index);
	const from = r(3) && starts.length ? starts[r(starts.length)] : r(was.length + 1);
	const half = (i: number) => (/[\udc00-\udfff]/.test(was[i] ?? '') ? i - 1 : i);
	const [a, b] = [half(from), half(Math.min(was.length, from + (r(4) ? 0 : r(60))))];
	const insert = b > a && r(2) ? '' : CALM[r(CALM.length)];
	d.type([{ from: Math.min(a, b), to: b, insert }]);
	return { what: `${a}-${b} ${JSON.stringify(insert)}`, was, want: was.slice(0, Math.min(a, b)) + insert + was.slice(b) };
}

it.each([['one person', 1], ['three people', 3]] as const)('%s: after several steps undone, redone and typed again, each change still gives exactly the text its writer meant', (_, n) => {
	// Yjs itself puts back other letters now and then, when the same words were taken out and brought back more than once.
	const wrong = { ours: [] as string[], yjs: 0 };
	const remade: string[] = [];
	for (let seed = 1; seed <= RUNS * 2; seed++) {
		const r = seeded(seed);
		const { decks, pass } = people(deck(r, 2 + r(2)), n);
		const log: string[] = [];
		const back = decks.map(() => [] as string[]);
		const plain = new Y.Doc().getText();
		plain.insert(0, decks[0].toString());
		const undo = new Y.UndoManager(plain);
		for (let k = 0; k < 18; k++) {
			const i = r(n);
			const d = decks[i];
			const what = r(8);
			d.history.stopCapturing();
			const steps = d.history.undoStack.length;
			if (what < 4) {
				const { what, was, want } = (r(4) ? calmOp : eitherOp)(d, r);
				log.push(`${i} ${what}`);
				expect(d.toString(), `seed ${seed}: ${log.join('; ')}, on ${JSON.stringify(was)}`).toBe(want);
				if (d.history.undoStack.length > steps) back[i].push(was);
				if (n === 1) {
					undo.stopCapturing();
					const e = editOf(was, want) ?? { from: 0, to: 0, insert: '' };
					plain.applyDelta([{ retain: e.from }, { insert: e.insert }, { delete: e.to - e.from }]);
				}
			} else if (what < 7) {
				const was = back[i].pop();
				if (was === undefined) continue;
				log.push(`${i} undo`);
				d.history.undo();
				if (n > 1) continue;
				undo.undo();
				if (plain.toString() !== was) wrong.yjs++;
				if (d.toString() !== was) wrong.ours.push(`seed ${seed}: ${log.join('; ')}`);
				// What follows would be compared with another text.
				if (plain.toString() !== was || d.toString() !== was) break;
			} else if (n > 1) pass(i, (i + 1 + r(n - 1)) % n);
		}
		if (decks.some((d) => d.remade)) remade.push(`seed ${seed}: ${log.join('; ')}`);
	}
	// New slides for text the steps did not reach are never needed.
	expect(remade, remade.join('\n')).toEqual([]);
	expect(wrong.ours.length, wrong.ours.join('\n')).toBeLessThanOrEqual(wrong.yjs);
}, 600_000);

it.each([[1, 2], [2, 1], [1, 0], [2, 0]])('words saved on slide %i in the very moment somebody else moves it to place %i are on that slide, and nowhere else', (i, to) => {
	const names = ['One', 'Two', 'Three'];
	const slide = (name: string) => `# ${name}\n\nBody ${name}.`;
	for (const words of ['\n\n<!-- @say{mine} -->', ' mine']) for (const order of [[0, 1], [1, 0]]) {
		const { decks, pass, sync } = people(names.map(slide).join('\n\n---\n\n'), 2);
		const was = decks[0].toString();
		const moved = moveSlide(was, i, to);
		// Neither has the other's change yet.
		decks[0].write(was.replace(slide(names[i]), slide(names[i]) + words));
		decks[1].write(moved.source, { slide: moved.active, moved: moved.moved });
		for (const from of order) pass(from, 1 - from);
		sync();
		const want = moved.source.replace(slide(names[i]), slide(names[i]) + words);
		expect(decks.map(String)).toEqual([want, want]);
	}
});

it.each(['typed in Source', 'saved by Compose'])('a word %s stays in one piece when somebody else moves its slide to the end and takes the move back', (how) => {
	const was = ['One', 'Two', 'Three'].map((n) => `# ${n}\n\nBody ${n}.`).join('\n\n---\n\n');
	// How many letters come before the writer has heard of the move, and after.
	for (const [early, late] of [[0, 1], [0, 3], [2, 1], [2, 3]]) {
		const { decks: [mover, writer], sync } = people(was, 2);
		let line = 'Body Two.';
		const letters = (n: number) => {
			for (let k = 0; k < n; k++) {
				const at = writer.toString().indexOf(line) + line.length;
				const c = 'abcdef'[line.length - 'Body Two.'.length];
				if (how === 'typed in Source') writer.type([{ from: at, to: at, insert: c }]);
				else writer.write(writer.toString().slice(0, at) + c + writer.toString().slice(at));
				line += c;
			}
		};
		const moved = moveSlide(was, 1, 2);
		mover.write(moved.source, { slide: moved.active, moved: moved.moved });
		letters(early);
		sync();
		letters(late);
		sync();
		mover.history.undo();
		sync();
		const want = was.replace('Body Two.', line);
		expect([mover, writer].map(String), `${early} letters before, ${late} after`).toEqual([want, want]);
	}
});

it('a word typed letter by letter stays in one piece, whatever others do to its slide and take back', () => {
	let whole = 0;
	for (let seed = 1; seed <= RUNS; seed++) {
		const r = seeded(seed);
		const { decks, pass, sync } = people(['One', 'Two', 'Three'].map((n) => `# ${n}\n\nBody ${n}.`).join('\n\n---\n\n'), 3);
		const log: string[] = [];
		const writer = decks[0];
		let word = '.w';
		writer.type([{ from: writer.toString().indexOf('Body Two.') + 9, to: writer.toString().indexOf('Body Two.') + 9, insert: 'w' }]);
		for (let k = 0; k < 24; k++) {
			const what = r(6);
			if (what < 2 && word.length < 15) {
				const at = writer.toString().indexOf(word);
				if (at < 0) break;
				const c = 'abcdefghijklm'[word.length - 2];
				writer.type([{ from: at + word.length, to: at + word.length, insert: c }]);
				word += c;
				log.push(c);
			} else if (what < 4) {
				const i = 1 + r(2);
				const was = decks[i].toString();
				const n = buildDeckIndex(was).units.length;
				if (n < 2) continue;
				const [s, kind] = [r(n), r(4)];
				const x = kind === 0 ? deleteSlide(was, s) : kind === 1 ? addSlideAfter(was, s, '# N\n\nnew') : moveSlide(was, s, (s + 1 + r(n - 1)) % n);
				decks[i].history.stopCapturing();
				decks[i].write(x.source, { slide: x.active, moved: x.moved });
				log.push(`${i} ${['delete', 'add', 'move', 'move'][kind]} ${s}`);
			} else if (what === 4) {
				const i = 1 + r(2);
				const back = r(3) ? 'undo' : 'redo';
				decks[i].history[back]();
				log.push(`${i} ${back}`);
			} else {
				const [a, b] = [r(3), r(2)];
				pass(a, (a + 1 + b) % 3);
				log.push(`${a}>${(a + 1 + b) % 3}`);
			}
		}
		sync();
		const text = writer.toString();
		// Gone with a slide that was deleted after its writer was heard is fine. In pieces is not.
		if (text.includes('.w')) expect(text, `seed ${seed}: ${log.join('; ')}`).toContain(word);
		if (text.includes(word) && word.length > 3) whole++;
	}
	expect(whole).toBeGreaterThan(RUNS / 2);
}, 600_000);

it('a break typed, undone, typed higher up, undone and typed again leaves every paragraph in its place', () => {
	const { decks: [d, other], sync } = people('# Plan\n\nAlpha one.\n\nBeta two.\n\n---\n\n# End\n\nbye\n', 2);
	const was = d.toString();
	for (const before of ['Beta', 'Alpha', 'Alpha']) {
		d.history.stopCapturing();
		const at = was.indexOf(before);
		for (const [k, c] of [...'---\n\n'].entries()) d.type([{ from: at + k, to: at + k, insert: c }]);
		expect(d.toString()).toBe(`${was.slice(0, at)}---\n\n${was.slice(at)}`);
		sync();
		expect(other.toString()).toBe(d.toString());
		if (before === 'Alpha' && d.history.undoStack.length > 1) break;
		d.history.undo();
		expect(d.toString()).toBe(was);
	}
});

it.each(['panel', 'Source'])('words written on a slide that came back stay when its first writer takes theirs back (deleted in %s)', (where) => {
	const text = '# One\n\n---\n\n# Two\n\nbody\n\n---\n\n# Three\n';
	const { decks: [ann, ben], sync } = people(text, 2);
	if (where === 'panel') {
		const x = deleteSlide(text, 1);
		ann.write(x.source, { slide: x.active, moved: x.moved });
	} else ann.type([{ from: text.indexOf('---\n\n# Two'), to: text.indexOf('---\n\n# Three'), insert: '' }]);
	const end = text.indexOf('body') + 4;
	ben.type([{ from: end, to: end, insert: ' ben' }]);
	sync();
	const at = ann.toString().indexOf(' ben') + 4;
	expect(at).toBeGreaterThan(4);
	ann.type([{ from: at, to: at, insert: ' ANN WROTE THIS' }]);
	sync();
	ben.history.undo();
	sync();
	expect(ann.toString()).toContain('body ANN WROTE THIS');
	expect(ben.toString()).toBe(ann.toString());
});

const DECK = '# One\n\nfirst\n\n---\n\n# Two\n\nline a\n\nline b\n\n---\n\n# Three\n\nthird\n';
/** Both hold the same, and no slide had to be made anew for it. */
const agree = (sync: () => void, decks: SlideDoc[], want: string) => {
	sync();
	expect(decks.map(String)).toEqual(decks.map(() => want));
	expect(decks.map((d) => d.remade)).toEqual(decks.map(() => 0));
};
const put = (d: SlideDoc, after: string, text: string) => d.insert(d.toString().indexOf(after) + after.length, text);

/** Ann has added a slide behind the first one, and Ben has it. */
const withNew = (text: string) => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const x = addSlideAfter(DECK, 0, text);
	ann.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	return { ann, ben, sync };
};

it('a slide someone adds stays whole when that is taken back, once somebody else has written in it', () => {
	const { ann, ben, sync } = withNew('# New\n\nhers');
	put(ben, 'hers', ' and his');
	sync();
	const told = vi.fn();
	ann.onStays = told;
	const kept = DECK.replace('# Two', '# New\n\nhers and his\n\n---\n\n# Two');
	ann.history.undo();
	expect(told).toHaveBeenCalledTimes(1);
	agree(sync, [ann, ben], kept);
	ann.history.redo();
	ann.history.undo();
	agree(sync, [ann, ben], kept);
});

it('words of somebody else that an Undo brought back still count as theirs', () => {
	for (const [me, other] of [[0, 1], [1, 0]]) {
		for (const times of [1, 2]) {
			const { decks, sync } = people(DECK, 2);
			const [ann, ben] = [decks[me], decks[other]];
			ann.history.captureTimeout = 0;
			const x = addSlideAfter(DECK, 0, '# New\n\nhers');
			ann.write(x.source, { slide: x.active, moved: x.moved });
			sync();
			put(ben, 'hers', '\n- HIS point');
			sync();
			const was = ann.toString();
			for (let k = 0; k < times; k++) {
				ann.write(ann.toString().replace('\n- HIS point', ''));
				sync();
				ann.history.undo();
				agree(sync, [ann, ben], was);
			}
			ann.history.undo();
			agree(sync, [ann, ben], was);
		}
	}
});

it('a slide that stays is whole: words its author took back and a place they gave it stay too', () => {
	for (const [me, other] of [[0, 1], [1, 0]]) {
		for (const change of ['title', 'line', 'move']) {
			const { decks, sync } = people(DECK, 2);
			const [ann, ben] = [decks[me], decks[other]];
			const added = addSlideAfter(DECK, 0, '# New\n\nhers\n\nlast');
			ann.write(added.source, { slide: added.active, moved: added.moved });
			if (change === 'move') {
				const moved = moveSlide(ann.toString(), added.active, 0);
				ann.write(moved.source, { slide: moved.active, moved: moved.moved });
			} else {
				ann.history.stopCapturing();
				ann.write(ann.toString().replace(change === 'title' ? '# New' : '\n\nlast', change === 'title' ? '# Title' : ''));
				ann.history.undo();
			}
			sync();
			put(ben, 'hers', ' HIS');
			sync();
			const was = ann.toString();
			expect(was).toContain('# New\n\nhers HIS\n\nlast');
			ann.history.undo();
			agree(sync, [ann, ben], was);
		}
	}
});

it('a step with nothing left in it: Undo goes on to the one before, and keeps that slide whole too', () => {
	for (const empty of [1, 3]) {
		const { decks: [ann, ben], sync } = people(DECK, 2);
		const told = vi.fn();
		ann.onStays = told;
		const added = addSlideAfter(DECK, 0, '# New\n\nhers');
		ann.write(added.source, { slide: added.active, moved: added.moved });
		for (let k = 0; k < empty; k++) {
			ann.history.stopCapturing();
			put(ann, 'line b', ' w');
		}
		sync();
		put(ben, 'hers', ' HIS');
		ben.write(ben.toString().replace(' w'.repeat(empty), ''));
		sync();
		const was = ann.toString();
		expect(was).toContain('# New\n\nhers HIS');
		ann.history.undo();
		agree(sync, [ann, ben], was);
		expect(told).toHaveBeenCalledOnce();
		expect(ann.history.undoStack).toHaveLength(0);
	}
});

it('two people at random: when Undo says that a slide stays, no word in the deck changes', () => {
	// What it added elsewhere still goes: an empty line at the end of the slide above.
	const words = (d: SlideDoc) => d.toString().replace(/\n{3,}---/g, '\n\n---');
	let stayed = 0;
	// The first four lost words when the step was guessed from the letters.
	for (const seed of [4408, 7267, 9826, 13709, ...Array.from({ length: RUNS }, (_, k) => k + 1)]) {
		const r = seeded(seed);
		const { decks, sync } = people('# A\n\nbody a\n\n---\n\n# B\n\nbody b', 2);
		let stays = false;
		for (const d of decks) {
			d.history.captureTimeout = 0;
			d.onStays = () => { stays = true; };
		}
		for (let k = 0; k < 26; k++) {
			const [d, c, a, b] = [decks[r(2)], r(12), r(1000), r(1000)];
			const was = d.toString();
			const n = was.split('\n---\n').length;
			const at = a % (was.length + 1);
			if (c < 4) {
				const before = words(d);
				stays = false;
				d.history.undo();
				if (stays) {
					stayed++;
					expect(words(d), `seed ${seed}, step ${k}`).toBe(before);
				}
			} else if (c === 4) d.history.redo();
			else if (c < 7) d.type([{ from: at, to: at, insert: ` w${k}` }]);
			else if (c === 7) d.type([{ from: Math.max(0, at - 1 - (b % 5)), to: at, insert: b % 2 ? '' : 'new' }]);
			else if (n > 1 || c === 8 || c === 11) {
				const i = a % n;
				const x = c === 9 ? deleteSlide(was, i) : c === 10 ? moveSlide(was, i, (i + 1 + (b % (n - 1))) % n) : c === 8 && b % 3 === 0 ? duplicateSlide(was, i) : addSlideAfter(was, i, `# N${k}\n\nhers\n\nlast`);
				d.write(x.source, { slide: x.active, moved: x.moved });
			}
			if (r(4)) sync();
		}
	}
	expect(stayed).toBeGreaterThan(0);
});

it('an Undo frees the room of words typed in a slide, and none of a new slide', () => {
	const { decks: [ann] } = people(DECK, 1);
	const last = () => ann.freedBy(ann.history.undoStack.at(-1) as (typeof ann.history.undoStack)[number]);
	put(ann, 'line b', ' more');
	expect(last()).toBe(' more');
	ann.history.stopCapturing();
	const x = addSlideAfter(ann.toString(), 0, '# New\n\nhers');
	ann.write(x.source, { slide: x.active, moved: x.moved });
	expect(last().trim()).toBe('');
});

it('after a slide that stays, the next Undo takes back the step before it', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	ann.history.captureTimeout = 0;
	put(ann, 'line b', ' ann');
	const before = ann.toString();
	const x = addSlideAfter(before, 0, '# New\n\nhers');
	ann.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	put(ben, 'hers', ' and his');
	sync();
	ann.history.undo();
	expect(ann.toString()).toContain('line b ann');
	ann.history.undo();
	agree(sync, [ann, ben], DECK.replace('# Two', '# New\n\nhers and his\n\n---\n\n# Two'));
});

it('a slide someone adds goes when that is taken back, with the breaks somebody typed in it, and Redo brings all of it', () => {
	for (const typed of ['', '\n\n---\n\n']) {
		const { ann, ben, sync } = withNew('# New\n\nhers\n\nlast');
		if (typed) put(ben, 'hers', typed);
		sync();
		const was = ann.toString();
		ann.onStays = () => expect.unreachable('it goes');
		ann.history.undo();
		agree(sync, [ann, ben], DECK);
		ann.history.redo();
		agree(sync, [ann, ben], was);
	}
});

it('a slide someone adds stays whole when that is taken back while somebody else is typing in it', () => {
	for (const [typed, want] of [[' and his', ''], ['\n\n---\n\n# His', '# His\n\nlast']]) {
		const { ann, ben, sync } = withNew('# New\n\nhers\n\nlast');
		put(ben, 'hers', typed);
		const was = ben.toString();
		ann.history.undo();
		expect(ann.toString()).toBe(DECK);
		agree(sync, [ann, ben], want ? DECK.replace('# Two', `${want}\n\n---\n\n# Two`) : was);
	}
});

it('a slide rewritten line by line leaves what someone else types in a line that stays beside it', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	ann.type([{ from: DECK.indexOf('# Two'), to: DECK.indexOf('line b') + 6, insert: '# Two\n\nline a\n\nline b\n\nline c' }]);
	put(ben, 'line a', ' his');
	agree(sync, [ann, ben], DECK.replace('line a\n\nline b', 'line a his\n\nline b\n\nline c'));
});

it('a slide pasted over one that runs on into the next: what ran on still does', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	// The break between Two and Three goes, then all words that were Two's.
	ann.delete(DECK.indexOf('\n---\n\n# Three'), 6);
	sync();
	const joined = DECK.replace('\n---\n\n# Three', '# Three');
	agree(sync, [ann, ben], joined);
	ann.type([{ from: joined.indexOf('# Two'), to: joined.indexOf('line b') + 6, insert: '# New\n\npasted' }]);
	agree(sync, [ann, ben], joined.replace('# Two\n\nline a\n\nline b', '# New\n\npasted'));
});

it('slides that two people add in one place at once keep their order, and there is room for one between them', () => {
	const { docs, decks, sync } = people(DECK, 2);
	for (const [k, d] of decks.entries()) {
		const x = addSlideAfter(DECK, 0, `# N${k}\n\nnew`);
		d.write(x.source, { slide: x.active, moved: x.moved });
	}
	sync();
	const both = decks[0].toString();
	const keys = (docs[0].getText('letters').toDelta() as { insert: { key?: string } }[]).flatMap((x) => x.insert.key ?? []);
	expect(new Set(keys).size).toBe(keys.length);
	expect(both.match(/^# .*/gm)?.slice().sort()).toEqual(['# N0', '# N1', '# One', '# Three', '# Two']);
	const x = addSlideAfter(both, 1, '# Between');
	decks[1].write(x.source, { slide: x.active, moved: x.moved });
	agree(sync, decks, x.source);
});

it('a slide changed and deleted, both taken back and done again, is deleted', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	put(ann, 'line b', ' more');
	ann.history.stopCapturing();
	const was = ann.toString();
	const x = deleteSlide(was, 1);
	ann.write(x.source, { slide: x.active, moved: x.moved });
	for (let k = 0; k < 2; k++) ann.history.undo();
	expect(ann.toString()).toBe(DECK);
	for (let k = 0; k < 2; k++) ann.history.redo();
	agree(sync, [ann, ben], x.source);
});

it('a deck of thousands of slides keeps short keys, with room in front of each, so it fits in the one message a newcomer gets', () => {
	for (const n of [1, 5, 61, 5000]) {
		const keys = firstKeys(n);
		expect(keys).toEqual([...new Set(keys)].sort());
		expect(Math.max(...keys.map((k) => k.length))).toBeLessThan(6);
		for (const [i, key] of keys.entries()) expect(keyBetween(keys[i - 1] ?? '', key, '11').length).toBeLessThan(9);
	}
});

it('half a slide whose other half someone deletes stays a slide when the cut is taken back, and can be cut again at its start', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const at = DECK.indexOf('line b');
	ann.type([{ from: at, to: at, insert: '---\n\n' }]);
	sync();
	const cut = ben.toString();
	const x = deleteSlide(cut, 1);
	ben.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	ann.history.undo();
	const left = ann.toString();
	expect(left).toContain('line b');
	const start = left.indexOf('line b');
	ann.type([{ from: start, to: start, insert: '---\n\n' }]);
	agree(sync, [ann, ben], `${left.slice(0, start)}---\n\n${left.slice(start)}`);
});

it('half a slide that somebody works on stays a slide of its own, also when its other half is back', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const at = DECK.indexOf('line b');
	ann.type([{ from: at, to: at, insert: '---\n\n' }]);
	sync();
	const x = deleteSlide(ben.toString(), 1);
	ben.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	ann.history.undo();
	sync();
	ben.insert(ben.toString().indexOf('line b'), 'x');
	const slides = buildDeckIndex(ben.toString()).units.length;
	ben.history.stopCapturing();
	ben.history.undo();
	ben.history.undo();
	sync();
	expect(buildDeckIndex(ben.toString()).units.length).toBe(slides + 1);
	expect(ann.toString()).toBe(ben.toString());
});

it('two people get two keys for one place, there is room between them, and a key grows only where there is no room', () => {
	const [one, two] = [keyBetween('V11', 'l11', '11'), keyBetween('V11', 'l11', '21')];
	expect(one < two).toBe(true);
	const between = keyBetween(one, two, '11');
	expect(one < between && between < two).toBe(true);
	expect(keyBetween('V11', 'W11', '11')).toHaveLength(4);
});

it('a deleted slide that came back because somebody typed in it stays, whoever takes back what: what others wrote on it since is theirs', () => {
	for (const steps of [1, 2]) {
		const { decks: [ann, ben], sync } = people(DECK, 2);
		const x = deleteSlide(DECK, 1);
		ann.write(x.source, { slide: x.active, moved: x.moved });
		put(ben, 'line b', ' ben');
		sync();
		ben.history.stopCapturing();
		if (steps === 2) put(ben, 'line b', ' more');
		sync();
		put(ann, 'line b', ' ANN');
		sync();
		for (let k = 0; k < steps; k++) ben.history.undo();
		sync();
		for (const d of [ann, ben]) expect(d.toString()).toContain(' ANN');
	}
	// The other way round: the one who had worked on the deleted slide takes that back after its delete was taken back.
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const x = deleteSlide(DECK, 1);
	put(ben, 'line b', ' ben');
	ann.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	ben.history.stopCapturing();
	put(ben, 'line b', ' more');
	ann.history.undo();
	put(ann, 'line b', ' ANN');
	sync();
	for (let k = 0; k < 2; k++) ben.history.undo();
	sync();
	for (const d of [ann, ben]) expect(d.toString()).toContain(' ANN');
});

it('a slide whose adding was taken back, with only the letters of a break left in it, stays when that becomes a break', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const x = addSlideAfter(DECK, 0, '# N');
	ann.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	const end = ben.toString().indexOf('# N') + 3;
	ben.insert(end, '---\n\n'); // no break yet: it stands behind words
	ann.history.undo();
	sync();
	const was = ben.toString();
	ben.insert(0, 'x');
	expect(ben.toString()).toBe(`x${was}`);
	expect(ben.remade).toBe(0);
});

it('a slide added where one was just deleted stands behind that one, should somebody else\'s words bring it back', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	put(ben, 'line b', ' ben');
	const x = deleteSlide(DECK, 1);
	ann.write(x.source, { slide: x.active, moved: x.moved });
	const y = addSlideAfter(ann.toString(), 0, '# N');
	ann.write(y.source, { slide: y.active, moved: y.moved });
	sync();
	expect(ann.toString().indexOf(' ben')).toBeLessThan(ann.toString().indexOf('# N'));
});

it('breaks somebody typed in a copy that was taken back can be deleted, all at once with what stands above them', () => {
	const text = '# A\n\nbody A\n\n- one\n- two';
	const { decks: [ann, ben], sync } = people(text, 2);
	ann.insert(24, '\n\n---\n\n# S\n\nnew');
	ben.insert(ben.length, `\n\n---\n\n${text}`);
	sync();
	ann.insert(65, '\n\n---\n\n---\n\n');
	ben.history.undo();
	sync();
	const was = ben.toString();
	expect(was).toBe(`${text}\n\n---\n\n# S\n\nnew\n\n---\n\n---\n\n`);
	ben.delete(31, 20);
	expect(ben.toString()).toBe(was.slice(0, 31) + was.slice(51));
	expect(ben.remade).toBe(0);
});

it('two people add a slide in the same place: both stand there, and one more fits between them', () => {
	const { docs, decks: [ann, ben], sync } = people(DECK, 2);
	docs[1].clientID = docs[0].clientID + 1296 * 7;
	for (const [d, name] of [[ann, 'ann'], [ben, 'ben']] as const) {
		const x = addSlideAfter(DECK, 0, `# ${name}`);
		d.write(x.source, { slide: x.active, moved: x.moved });
	}
	sync();
	const was = ann.toString();
	const at = was.indexOf('# ann') + 5;
	ann.insert(at, '\n\n---\n\n# between');
	expect(ann.toString()).toBe(`${was.slice(0, at)}\n\n---\n\n# between${was.slice(at)}`);
	expect(ann.remade).toBe(0);
});

const LATE = ['\n', '\n\n---\n\n', '---\n\n', '# T\n\n', '\n\n---\n\n# S\n\nnew', '-', '```\n', '\n---\n', '#'];
/** A word nobody else has, or something that changes lines or breaks, mostly where a line starts. */
function lateType(d: SlideDoc, r: Rnd, word: string) {
	const was = d.toString();
	const half = (i: number) => (/[\udc00-\udfff]/.test(was[i] ?? '') ? i - 1 : i);
	const starts = [...was.matchAll(/(?<=\n)(?=\S)/g)].map((m) => m.index);
	const from = half(r(3) && starts.length ? starts[r(starts.length)] : r(was.length + 1));
	const to = Math.max(from, half(Math.min(was.length, from + (r(4) ? 0 : r(50)))));
	const insert = to > from && r(2) ? '' : r(2) ? word : LATE[r(LATE.length)];
	d.type([{ from, to, insert }]);
	return { what: `${from}-${to} ${JSON.stringify(insert)}`, was, want: was.slice(0, from) + insert + was.slice(to) };
}
it.each([2, 3, 5])('%i people whose changes come late and twice, and who take back many at once: each edit gives the text meant, and no Undo takes what somebody else wrote', (n) => {
	const first = Number(process.env.SEED ?? 1);
	for (const seed of Array.from({ length: RUNS }, (_, k) => first + k)) {
		const r = seeded(seed);
		const docs: Y.Doc[] = [];
		const box: { from: number; u: Uint8Array }[][] = [];
		const text = Array.from({ length: 1 + r(4) }, (_, i) => `# ${'ABCD'[i]}\n\n${BODY[r(BODY.length)].replace('X', 'ABCD'[i])}`).join('\n\n---\n\n') + ['', '\n', '\n\n'][r(3)];
		const decks = Array.from({ length: n }, (_, c) => {
			const doc = Object.assign(new Y.Doc(), { clientID: r(2) ? c + 1 : 10 + r(4_000_000_000) });
			const d = new SlideDoc(doc);
			if (c) Y.applyUpdate(doc, Y.encodeStateAsUpdate(docs[0]), 'wire');
			else d.seed(text);
			doc.on('update', (u: Uint8Array, from: unknown) => { if (from !== 'wire') for (const [k, b] of box.entries()) if (k !== c) b.push({ from: c, u }); });
			docs.push(doc);
			box.push([]);
			return d;
		});
		/** One person's changes come in their order, as on the real connection. Those of different people do not. */
		const hear = (i: number, at = 0) => {
			const [{ u }] = box[i].splice(box[i].findIndex((x) => x.from === box[i][at].from), 1);
			for (let k = r(3) ? 1 : 2; k > 0; k--) Y.applyUpdate(docs[i], u, 'wire');
		};
		/** Words in the deck, who wrote them, and who can take them out: of a copy, whoever made it; of what was deleted, everybody. */
		const words = new Map<string, { by: number; free: Set<number> }>();
		const log: string[] = [];
		const say = () => `seed ${seed}: ${log.join('; ')}`;
		const times = (t: string, w: string) => t.split(w).length;
		for (let k = 0; k < 16; k++) {
			const [i, what] = [r(n), r(12)];
			const d = decks[i];
			const was = d.toString();
			if (!r(3)) d.history.stopCapturing();
			if (what >= 9) {
				for (let m = 1 + r(3); m > 0 && box[i].length; m--) hear(i, r(3) ? 0 : r(box[i].length));
				log.push(`${i} hears`);
			} else if (what >= 6) {
				d.history[what === 8 ? 'redo' : 'undo']();
				log.push(`${i} ${what === 8 ? 'redo' : 'undo'}`);
				if (what < 8) expect([...words].filter(([w, x]) => x.by !== i && !x.free.has(i) && was.includes(w) && !d.toString().includes(w)), say()).toEqual([]);
			} else {
				const word = ` w${k}w`;
				const x = what < 4 ? lateType(d, r, word) : slideOp(d, r);
				log.push(`${i} ${x.what}`);
				if (d.toString() !== x.want || d.remade) expect([d.toString(), d.remade], say()).toEqual([x.want, 0]);
				for (const [w, { free }] of words) {
					const more = times(x.want, w) - times(x.was, w);
					if (more > 0) free.add(i);
					if (more < 0) for (const all of decks.keys()) free.add(all);
				}
				if (x.want.includes(word)) words.set(word, { by: i, free: new Set() });
			}
		}
		for (const i of decks.keys()) while (box[i].length) hear(i);
		expect(new Set(decks.map(String)).size, say()).toBe(1);
	}
});

it('one watcher that fails stops none of the others', () => {
	const { decks: [d] } = people(DECK, 1);
	const seen: string[] = [];
	d.observe(() => {
		throw new Error('mine');
	});
	d.observe(() => seen.push(d.toString()));
	expect(() => d.insert(0, 'x')).toThrow('mine');
	expect(seen).toEqual([`x${DECK}`]);
});

it('a whole slide replaced by text that starts with a blank line keeps the blank lines under its break, and no other slide is made anew', () => {
	for (const insert of ['\n\n---\n\n# S\n\nnew', '\n# S', '\n', '']) {
		const d = new SlideDoc(new Y.Doc());
		d.seed('# A\n\nbody A\n\n\n\n---\n\n# B\n\n---\n\n');
		// Moved to the front of the others, slide A stands behind blank lines that are in nobody's letters.
		const text = '# B\n\n---\n\n# A\n\nbody A\n\n\n\n---\n\n';
		d.write(text);
		d.history.stopCapturing();
		const [from, to] = [text.indexOf('# A'), text.lastIndexOf('---') - 1];
		d.type([{ from, to, insert }]);
		expect(d.toString()).toBe(text.slice(0, from) + insert + text.slice(to));
		expect(d.remade, JSON.stringify(insert)).toBe(0);
		d.history.undo();
		expect(d.toString()).toBe(text);
	}
});

it('a break that becomes plain letters leaves the next one a break, also where the two stand without words between them', () => {
	const text = '# A\n\nbody A\n\n- one\n- two\n\n---\n\n# B\n\nbody B';
	const { decks: [ann, ben], sync } = people(text, 2);
	ann.insert(26, '\n---\n');
	const x = addSlideAfter(text, 0, '# N');
	ben.write(x.source, { slide: x.active, moved: x.moved });
	ann.delete(5, 18);
	sync();
	const was = ann.toString();
	const at = was.indexOf('---') + 3;
	ann.insert(at, '# T\n\n');
	expect(ann.toString()).toBe(`${was.slice(0, at)}# T\n\n${was.slice(at)}`);
	expect(ann.remade).toBe(0);
});

it('a message is looked at before it reaches the deck: one with more slides or longer names than people make is refused, and so is one that is no message', () => {
	const from = (f: (d: Y.Doc) => void) => {
		const doc = new Y.Doc();
		doc.transact(() => f(doc));
		return Y.encodeStateAsUpdate(doc);
	};
	const slides = (n: number) => from((d) => { for (let k = 0; k < n; k++) d.getText('letters').insertEmbed(0, { id: `c${k}`, key: 'm' }); });
	const host = new SlideDoc(new Y.Doc());
	host.seed(DECK.repeat(400));
	const empty = new Y.Doc();
	const fits = (u: Uint8Array) => fitsSession(empty, u);
	expect(fits(Y.encodeStateAsUpdate(host.doc))).toBe(true);
	expect(fits(slides(20_000))).toBe(true);
	expect(fits(slides(20_001))).toBe(false);
	// The deck counts, not the message: else a newcomer, who gets all of it at once, could not come in.
	const full = new Y.Doc();
	Y.applyUpdate(full, slides(12_000));
	expect(fitsSession(full, slides(8_000))).toBe(true);
	expect(fitsSession(full, slides(8_001))).toBe(false);
	expect(fitsSession(full, Y.encodeStateAsUpdate(full))).toBe(true);
	// So it does where the markers stand in another text, and where the messages come the last one first.
	const other = (n: number) => from((d) => { for (let k = 0; k < n; k++) d.getText('other').insertEmbed(0, { k }); });
	const aside = new Y.Doc();
	Y.applyUpdate(aside, other(12_000));
	expect(fitsSession(aside, slides(8_001))).toBe(false);
	const parts: Uint8Array[] = [];
	const writer = new Y.Doc();
	writer.on('update', (u: Uint8Array) => parts.push(u));
	for (const n of [8_000, 8_000, 8_000]) writer.transact(() => { for (let k = 0; k < n; k++) writer.getText('letters').insertEmbed(0, { id: `p${k}`, key: 'm' }); });
	const late = new Y.Doc();
	let taken = 0;
	for (const u of parts.toReversed()) {
		if (!fitsSession(late, u)) continue;
		Y.applyUpdate(late, u);
		taken++;
	}
	expect(taken).toBe(2);
	expect(fits(Y.encodeStateAsUpdate(late))).toBe(true);
	// A note written a second time comes without its name.
	const twice = new Y.Doc();
	twice.getMap('slides').set('k/place', 'a');
	const before = Y.encodeStateVector(twice);
	twice.getMap('slides').set('k/place', 'a'.repeat(20_000));
	expect(fits(Y.encodeStateAsUpdate(twice, before))).toBe(false);
	expect(fits(from((d) => d.getText('letters').insertEmbed(0, { id: 'k', key: 'a'.repeat(20_000) })))).toBe(false);
	expect(fits(from((d) => d.getMap('slides').set('k/place', 'a'.repeat(20_000))))).toBe(false);
	expect(fits(from((d) => d.getMap('slides').set('a'.repeat(20_000), true)))).toBe(false);
	expect(fits(from((d) => d.getText('letters').insert(0, 'words '.repeat(100_000))))).toBe(true);
	expect(fits(new Uint8Array([1, 2, 3]))).toBe(false);
});

it("a newcomer's deck has arrived only once the whole of it is there, not with somebody's next letter", () => {
	const { docs, decks: [ann] } = people(DECK, 1);
	const all = Y.encodeStateAsUpdate(docs[0]);
	const next: Uint8Array[] = [];
	docs[0].on('update', (u: Uint8Array) => next.push(u));
	ann.insert(0, 'x');
	const ben = new SlideDoc(new Y.Doc());
	for (const u of next) Y.applyUpdate(ben.doc, u);
	expect(ben.arrived).toBe(false);
	Y.applyUpdate(ben.doc, all);
	expect(ben.arrived).toBe(true);
	expect(ben.toString()).toBe(ann.toString());
});

it('a message that takes away a marker is refused, so a newcomer never waits for a deck that has lost its first one', () => {
	const { docs, decks: [ann, ben] } = people(DECK, 2);
	const sent: Uint8Array[] = [];
	docs[1].on('update', (u: Uint8Array) => sent.push(u));
	ben.delete(3, 2);
	expect(sent.every((u) => fitsSession(docs[0], u))).toBe(true);
	sent.length = 0;
	docs[1].getText('letters').delete(0, 1);
	expect(ann.arrived).toBe(true);
	expect(fitsSession(docs[0], sent[0])).toBe(false);
});

it('two people never make one key, whatever their numbers are', () => {
	const keys = [5, 317, 62, 4_294_967_295].flatMap((clientID) => {
		const d = new SlideDoc(Object.assign(new Y.Doc(), { clientID })) as unknown as { who: string };
		return Array.from({ length: 4_000 }, () => d.who);
	});
	expect(new Set(keys).size).toBe(keys.length);
});

it('front matter that is broken apart or put together while someone types leaves exactly their text, in place', () => {
	const cases: [text: string, from: number, to: number, insert: string][] = [
		// A word on the empty line above the first break.
		['---\na: 1\n---\n\n---\n', 13, 13, 'x'],
		['---\na: 1\n---\n\n- x\n- y\n---\n\n\n---\n\n', 2, 21, ''],
		// The closing line gets more letters, and they start a quote: no heading.
		['---\na: 1\n---\nx  \n---\n\n', 10, 10, '-->'],
		// It ends at a later line now, in several pieces.
		['***\n---> q\n---\n', 0, 0, '---\n'],
		['---\na: 1\n---\n\n----- \n---\n\nx', 11, 11, 'x'],
	];
	for (const [text, from, to, insert] of cases) {
		const { decks: [d] } = people(text, 1);
		expect(d.toString()).toBe(text);
		d.type([{ from, to, insert }]);
		expect(d.toString()).toBe(text.slice(0, from) + insert + text.slice(to));
		expect(d.remade, JSON.stringify(text)).toBe(0);
		d.history.undo();
		expect(d.toString()).toBe(text);
	}
});

/** Broken pieces of Markdown: front matter that opens late or never closes, comments and code over several slides, breaks of each kind. */
const ODD = ['---\n', 'a: 1\n', '\n', '\n\n', '# T\n', 'word\n', '- x\n', '---\n\n', '\n---\n', '\n\n---\n\n', '\n\n---\n\n# A\n\nbody', ' ', '```\n', '--', '***\n', '> q\n', '<!-- c -->\n', '  \n', '| a |\n', '-', '---- \n', 'x', '🎉'];
const ODD_TYPED = ['', '', '-', '--', '---', '\n', '-->', '```\n', 'x', '---\n', '\n---\n', ' ', '\n\n', ' word', '\n\n---\n\n# S\n\nnew'];

it('a deck of broken Markdown, and edits that break it further: always exactly the text each writer meant', () => {
	// Each of these once needed the whole deck put down anew.
	const once: [seed: number, people: number][] = [[555, 3], [931, 3], [3596, 3], [6876, 3], [106146, 1], [111050, 3], [117510, 2], [122268, 1], [126032, 2], [128972, 2], [5_040_054, 3], [11_078_348, 3], [11_091_260, 3]];
	const all = [...once, ...Array.from({ length: RUNS }, (_, k): [number, number] => [200_000 + k, 1 + (k % 3)])];
	for (const [seed, n] of all) {
		const r = seeded(seed * 104729 + 7);
		const text = (r(4) ? `---\na: 1\n---\n${r(2) ? '\n' : ''}` : '') + Array.from({ length: 2 + r(9) }, () => ODD[r(ODD.length)]).join('');
		const { decks, pass, sync } = people(text, n);
		for (const d of decks) d.history.captureTimeout = 0;
		for (let step = 0; step < 14; step++) {
			const d = decks[r(n)];
			const was = d.toString();
			const kind = r(9);
			let want: string | undefined;
			if (kind < 5 || kind === 8) {
				const half = (i: number) => (/[\udc00-\udfff]/.test(was[i] ?? '') ? i - 1 : i);
				const from = half(r(was.length + 1));
				const to = half(r(2) ? from : Math.min(was.length, from + r(25)));
				const insert = ODD_TYPED[r(ODD_TYPED.length)];
				if (to < from) continue;
				want = was.slice(0, from) + insert + was.slice(to);
				if (kind === 8) d.write(want);
				else d.type([{ from, to, insert }]);
			} else if (kind === 5) d.history.undo();
			else if (kind === 6) {
				const units = buildDeckIndex(was).units.length;
				const [i, k] = [r(units), r(4)];
				const x = k === 0 && units > 1 ? deleteSlide(was, i) : k === 1 && units > 1 ? moveSlide(was, i, (i + 1 + r(units - 1)) % units) : k === 2 ? duplicateSlide(was, i) : addSlideAfter(was, i, '# N\n\nnew');
				want = x.source;
				d.write(x.source, { slide: x.active, moved: x.moved });
			} else if (r(2)) sync();
			else {
				const from = r(n);
				if (from !== decks.indexOf(d)) pass(from, decks.indexOf(d));
			}
			if (want !== undefined) expect(d.toString(), `${seed}, step ${step}`).toBe(want);
			expect(d.remade, `${seed}, step ${step}`).toBe(0);
		}
		sync();
		expect(new Set(decks.map(String)).size, `${seed}`).toBe(1);
	}
});

it('a deck starts as exactly its text, also where its front matter closes on a line with more on it', () => {
	for (const text of ['---\n\n---- <!-- c -->\n---\n- x\n', '---\na: 1\n--->--\nx  \n---\n\n- y', '---\na: 1\n----- \n---\n\nx']) {
		const { decks: [d] } = people(text, 1);
		expect(d.toString()).toBe(text);
		expect(d.remade).toBe(0);
	}
});

it('as many slides as a session can hold, all joined to one, still read', () => {
	const { decks: [d] } = people(DECK, 1);
	const ids = d.doc.getText('letters').toDelta().flatMap((x: { insert: { id?: string } }) => x.insert.id ?? []);
	d.doc.transact(() => { for (let k = 0; k < 19_000; k++) d.doc.getText('letters').insertEmbed(0, { id: `c${k}`, key: 'm', under: ids[1] }); });
	expect(() => d.insert(0, 'x')).not.toThrow();
	expect(d.toString()).toContain('line b');
});

it('two slides that two people joined both ways round: what anyone does there next changes only what they meant', () => {
	for (const act of ['cut', 'delete'] as const) {
		const { docs, decks: [ann, ben], sync } = people('# A\n\nbody A\n\n---\n\n# B\n\nbody B\n', 2);
		const [a, b] = [...docs[0].getText('letters').toDelta()].flatMap((x) => (x.insert as { id?: string }).id ?? []).filter((id) => !id.endsWith('.fm'));
		docs[0].getMap('slides').set(`${a}/under`, b);
		docs[1].getMap('slides').set(`${b}/under`, a);
		sync();
		const was = ann.toString();
		expect(was).toBe(ben.toString());
		for (const text of ['body A', 'body B']) expect(was).toContain(text);
		const at = was.indexOf('body A');
		const want = act === 'cut' ? `${was.slice(0, at)}---\n\n${was.slice(at)}` : was.slice(at);
		ann.type([act === 'cut' ? { from: at, to: at, insert: '---\n\n' } : { from: 0, to: at, insert: '' }]);
		expect(ann.toString()).toBe(want);
		expect(ann.remade, act).toBe(0);
		ann.history.undo();
		expect(ann.toString()).toBe(was);
		sync();
		expect(ben.toString()).toBe(was);
	}
});

/** What a changed browser can send: `f` writes straight into the document. */
const hostile: [string, (d: Y.Doc) => void][] = [
	['a slide under a cut that is under itself', (d) => {
		d.getText('letters').insertEmbed(0, { id: 'x', key: 'm', under: 'x' });
		d.getText('letters').insertEmbed(0, { id: 'y', key: 'm', under: 'x' });
		d.getText('letters').insert(1, 'hostile');
	}],
	['notes that go round in a ring', (d) => {
		const ids = [...d.getText('letters').toDelta()].flatMap((x) => (x.insert as { id?: string }).id ?? []).filter((id) => !id.endsWith('.fm'));
		for (const [k, id] of ids.entries()) d.getMap('slides').set(`${id}/under`, ids[(k + 1) % ids.length]);
	}],
	['no slides at all', (d) => d.getText('letters').delete(0, d.getText('letters').length)],
	['no front matter slide', (d) => d.getText('letters').delete(0, 1)],
	['a chain of 3,000 slides', (d) => {
		for (let k = 0; k < 3000; k++) d.getText('letters').insertEmbed(0, { id: `c${k}`, key: 'm', under: '' });
		for (let k = 0; k < 3000; k++) d.getMap('slides').set(`c${k}/under`, `c${k + 1}`);
	}],
	['a key of 200,000 letters', (d) => d.getText('letters').insertEmbed(0, { id: 'k', key: `a${'0'.repeat(200_000)}`, under: '' })],
	['a key no browser makes', (d) => d.getText('letters').insertEmbed(0, { id: 'k', key: '~!', under: '' })],
	['a break that is none', (d) => d.getText('letters').insertEmbed(0, { id: 'k', key: 'm', brk: 'words\n\nand more' })],
	['a deletion in no known form', (d) => d.getMap('slides').set('1.0/gone', { by: 9, heard: { 1: 'x', 2: null } })],
];

it.each(hostile)('a browser that sends %s stops nobody: each can still write, and sees what the others see', (what, f) => {
	const { docs, decks: [d, other], sync } = people('# A\n\nbody A\n\n---\n\n# B\n\nbody B\n\n---\n\n# C\n', 2);
	docs[1].transact(() => f(docs[1]));
	sync();
	if (!/no slides|deletion/.test(what)) for (const body of ['body A', 'body B', '# C']) expect(d.toString()).toContain(body);
	for (const put of ['x', '\n\n---\n\n# S\n\nnew']) {
		const was = d.toString();
		const at = was.length >> 1;
		d.type([{ from: at, to: at, insert: put }]);
		expect(d.toString()).toBe(was.slice(0, at) + put + was.slice(at));
		const more = addSlideAfter(d.toString(), 0, '# N\n\nnew');
		d.write(more.source, { slide: more.active, moved: more.moved });
		expect(d.toString()).toBe(more.source);
	}
	sync();
	expect(other.toString()).toBe(d.toString());
	expect(new SlideDoc(docs[1]).toString()).toBe(d.toString());
	expect(d.toString()).not.toContain('and more');
	// The time limit is far above what it takes: only a hang, or work that grows with the square of what was sent, reaches it.
}, 20_000);
