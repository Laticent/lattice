import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import { applyEdits, BreakKeeper, endLastLine } from './break-keeper';
import { Changes, packed, unpacked } from './changes';
import { slideSteps } from './slide-edits';
import { TextCarry } from './text-carry';

const slidesOf = (text: string) => buildDeckIndex(text).units.map((u) => text.slice(u.start, u.end));
const count = (all: string[], x: string) => all.filter((y) => y === x).length;

/** The same four slides, as people write them. All end alike in the first: a smallest change then borrows letters most (#4823). */
const DECKS = {
	'ends alike': '# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n\n---\n\n# Gamma\n\ngamma\n\n---\n\n# Delta\n\ndelta\n',
	'blank lines of all sizes, no last line break': '# Alpha\n\nalpha\n\n\n---\n\n\n# Beta\n\n- one\n  - two\n\n---\n# Gamma\n\ngamma 🎉\n\n---\n\n\n# Delta\n\n```js\nrun()\n```',
	'an empty slide': '# Alpha\n\nalpha\n\n---\n\n---\n\n# Gamma\n\ngamma\n\n---\n\n# Delta\n\ndelta\n',
	'front matter': '---\ntheme: feybon\n---\n\n# Alpha\n\nalpha.\n\n---\n\n# Beta\n\nbeta.\n\n---\n\n# Gamma\n\ngamma.\n\n---\n\n# Delta\n\ndelta.\n',
};

type Op = { name: string; slide: number; run: (text: string) => { source: string; active: number; moved?: readonly number[] } };
const ops = (who: string): Op[] =>
	[0, 1, 2, 3].flatMap((i) => [
		{ name: `deletes ${i}`, slide: i, run: (t: string) => deleteSlide(t, i) },
		{ name: `duplicates ${i}`, slide: -1, run: (t: string) => duplicateSlide(t, i) },
		{ name: `adds after ${i}`, slide: -1, run: (t: string) => addSlideAfter(t, i, `# New ${who}\n\nnew ${who}`) },
		...[0, 1, 2, 3].filter((to) => to !== i).map((to) => ({ name: `moves ${i} to ${to}`, slide: -1, run: (t: string) => moveSlide(t, i, to) })),
	]);

/** The watcher of `t`'s breaks, as a session starts it. */
function keepBreaks(t: Y.Text): BreakKeeper {
	const keeper = new BreakKeeper(t, undefined, (origin) => origin instanceof Y.UndoManager);
	t.observe((e) => keeper.changed(e, t.toString()));
	return keeper;
}

/** Mine and someone else's, both with the deck `text` that the first typed. */
function twoWith(text: string, writer = 0): Y.Text[] {
	const both = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }).getText('t'));
	both[writer].insert(0, text);
	Y.applyUpdate(both[1 - writer].doc as Y.Doc, Y.encodeStateAsUpdate(both[writer].doc as Y.Doc), 'peer');
	return both;
}
/** All that `from` has reaches `to` at once. */
function giveAll(from: Y.Text, to: Y.Text, keeper?: BreakKeeper): void {
	const all = Y.encodeStateAsUpdate(from.doc as Y.Doc);
	keeper?.hears(all);
	Y.applyUpdate(to.doc as Y.Doc, all, 'peer');
}

/** Two people, each with the deck. Runs what each does before hearing of the other, and returns the text they end with. `cutOff`:
 *  their connection was down, and each then gets what the other has. A reload forgets the single changes. `undone`: the first then undoes
 *  what they did. */
function together(text: string, how: { cutOff?: boolean | 'and reloaded'; undone?: boolean }, ...did: Op[][]): string {
	const { cutOff, undone } = how;
	const docs = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
	docs[0].getText('t').insert(0, text);
	endLastLine(docs[0].getText('t'));
	Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]), 'peer');
	const inbox: Uint8Array[][] = [[], []];
	const own = docs.map(() => new Changes());
	const keepers = docs.map((d, i) => {
		const t = d.getText('t');
		const keeper = keepBreaks(t);
		d.on('update', (u: Uint8Array, origin: unknown) => {
			if (origin === 'peer') return;
			own[i].add(u);
			inbox[1 - i].push(packed([u]));
		});
		return keeper;
	});
	const undo = new Y.UndoManager(docs[0].getText('t'), { captureTimeout: 0 });
	did.forEach((all, i) => {
		const t = docs[i].getText('t');
		for (const op of all) {
			const was = t.toString();
			const { source, active, moved } = op.run(was);
			const edits = new TextCarry(was).viewOf(was)?.placeKnown(source, true, { slide: active, moved })?.edits ?? [];
			docs[i].transact(() => applyEdits(t, edits));
			expect(t.toString()).toBe(source);
		}
	});
	const whole = () => {
		for (const [i, d] of docs.entries()) inbox[1 - i] = [bare ? packed([Y.encodeStateAsUpdate(d)]) : own[i].all(d)];
	};
	const bare = cutOff === 'and reloaded';
	if (cutOff) whole();
	const hear = () => {
		for (const [i, d] of docs.entries())
			for (const message of inbox[i].splice(0))
				for (const u of unpacked(message, d)) {
					keepers[i].hears(u);
					Y.applyUpdate(d, u, 'peer');
				}
	};
	while (inbox.some((x) => x.length)) hear();
	if (undone) undo.undo();
	while (inbox.some((x) => x.length)) hear();
	// Another blip, with nothing new on either side, changes nothing.
	const settled = docs[0].getText('t').toString();
	whole();
	hear();
	expect(docs[0].getText('t').toString()).toBe(settled);
	expect(docs[1].getText('t').toString()).toBe(docs[0].getText('t').toString());
	return docs[0].getText('t').toString();
}

describe('two slide changes made at once', () => {
	it.each(Object.entries(DECKS).flatMap(([deck, text]) => [[deck, 'one by one', text] as const, [deck, 'after a dropped connection', text] as const]))('keep every slide whole and apart: all pairs, in a deck with %s, heard %s', (_, how, text) => {
		const wrong: string[] = [];
		for (const a of ops('A'))
			for (const b of ops('B')) {
				const end = slidesOf(together(text, { cutOff: how !== 'one by one' }, [a], [b])).map((s) => s.trim());
				const kept = slidesOf(text).filter((s, i) => s.trim() && i !== a.slide && i !== b.slide);
				const bad = kept.some((s) => !count(end, s.trim())) || end.some((s) => (s.match(/^# /gm)?.length ?? 0) > 1);
				if (bad) wrong.push(`${a.name} | ${b.name}: ${JSON.stringify(end)}`);
			}
		expect(wrong).toEqual([]);
	});
});

/** A word typed over the first word of the last line of the slide titled `title`, in a deck that has it once. */
const typesIn = (title: string): Op => ({
	name: `types in ${title}`,
	slide: -1,
	run: (t) => {
		const at = t.indexOf(title.toLowerCase());
		return { source: at < 0 ? t : `${t.slice(0, at)}word${t.slice(at + title.length)}`, active: -1 };
	},
});

describe('someone back from a dropped connection', () => {
	it('finds exactly what they had, when nobody else changed anything', () => {
		const text = DECKS['ends alike'];
		for (const op of ops('A'))
			for (const title of ['Alpha', 'Beta', 'Gamma', 'Delta'])
				for (const did of [[op, typesIn(title)], [typesIn(title), op]]) {
					const mine = did.reduce((t, x) => x.run(t).source, text);
					for (const cutOff of [true, 'and reloaded'] as const) {
						expect(together(text, { cutOff }, [], did)).toBe(mine);
						expect(together(text, { cutOff }, did, [])).toBe(mine);
					}
				}
	});
});

describe('one change by one person and two by another, made at once', () => {
	const text = DECKS['ends alike'];
	const twice = (first: Op[], then: Op[]) => first.flatMap((b) => then.map((c) => [b, c]));
	it('keep every slide apart', () => {
		const wrong: string[] = [];
		for (const a of ops('A').filter((x) => /^(moves|deletes) 0/.test(x.name)))
			for (const did of twice(ops('B'), ops('B').filter((x) => /[01]$/.test(x.name)))) {
				const end = together(text, {}, [a], did);
				if (slidesOf(end).some((s) => (s.match(/^# /gm)?.length ?? 0) > 1)) wrong.push(`${a.name} | ${did.map((x) => x.name)}: ${JSON.stringify(end)}`);
			}
		expect(wrong).toEqual([]);
	});
	it('make no slide of a word whose slide went', () => {
		const some = ops('B').filter((x) => /^(moves|deletes) 0/.test(x.name));
		for (const did of twice(some.filter((x) => x.name === 'deletes 0'), some)) expect(slidesOf(together(text, {}, [typesIn('Alpha')], did)).map((s) => s.trim()), did.map((x) => x.name).join()).not.toContain('word');
	});
});

describe('two people who both were away for long, or reloaded', () => {
	it('still have their slides apart, when one typed on a slide and the other changed the slides', () => {
		const text = DECKS['ends alike'];
		const wrong: string[] = [];
		for (const op of ops('A'))
			for (const title of ['Alpha', 'Beta', 'Gamma', 'Delta'])
				for (const did of [[[op], [typesIn(title)]], [[typesIn(title)], [op]]]) {
					const end = together(text, { cutOff: 'and reloaded' }, did[0], did[1]);
					if (/\S\n---$/m.test(end) || slidesOf(end).some((s) => (s.match(/^# /gm)?.length ?? 0) > 1)) wrong.push(`${op.name} | ${title}: ${JSON.stringify(end)}`);
				}
		expect(wrong).toEqual([]);
	});
});

/** Everyone hears everyone, until nobody has news. */
function allHear(docs: Y.Text[], keepers: BreakKeeper[]): void {
	for (let n = 0; n < 4; n++) {
		const news = docs.map((t) => Y.encodeStateAsUpdate(t.doc as Y.Doc));
		for (const [i, t] of docs.entries())
			for (const [k, u] of news.entries()) {
				if (k === i) continue;
				keepers[i].hears(u);
				Y.applyUpdate(t.doc as Y.Doc, u, 'peer');
			}
	}
}
const ABCD = '# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n\n---\n\n# Gamma\n\ngamma\n\n---\n\n# Delta\n\ndelta\n';
const written = (t: Y.Text) => slidesOf(t.toString()).map((x) => x.trim()).filter(Boolean);
const deletesSlide = (t: Y.Text, name: string) => t.delete(t.toString().indexOf(name) - 5, t.toString().indexOf('---', t.toString().indexOf(name)) + 5 - t.toString().indexOf(name));

it.each([[0], [1]])('two browsers can each put a break in one gap: no slide is lost or joined, and at most one empty slide stays; person %i pastes', (who) => {
	const docs = twoWith(ABCD);
	const keepers = docs.map(keepBreaks);
	const [pastes, deletes] = who ? [docs[1], docs[0]] : docs;
	const [from, to] = [ABCD.indexOf('# Beta'), ABCD.indexOf('gamma\n') + 5];
	pastes.doc?.transact(() => applyEdits(pastes, [{ from, to, insert: '# New\n\nnew' }]));
	deletesSlide(deletes, '# Beta');
	allHear(docs, keepers);
	for (const t of docs) {
		expect(written(t)).toEqual(['# Alpha\n\nalpha', '# New\n\nnew', '# Delta\n\ndelta']);
		expect(slidesOf(t.toString()).length).toBeLessThanOrEqual(4);
	}
});

describe('text that lands right behind the last letter of mine', () => {
	/** I typed `mine` at the end of the first of two slides. They put `theirs` right behind it. */
	const behind = (mine: string, theirs: string) => {
		const [t, other] = twoWith('# Alpha\n\n\n\n---\n\n# Beta\n\nbeta\n', 1);
		const keeper = keepBreaks(t);
		t.insert('# Alpha\n\n'.length, mine);
		giveAll(t, other);
		other.insert(other.toString().indexOf(mine) + mine.length, theirs);
		giveAll(other, t, keeper);
		return slidesOf(t.toString()).map((x) => x.trim());
	};
	it('does not keep my code block open, which would swallow the next slide', () => {
		expect(behind('```js\nrun()\n```', 'It says this now.')).toEqual(['# Alpha\n\n```js\nrun()\n```\n\nIt says this now.', '# Beta\n\nbeta']);
	});
	it('is code when they paste it into my code block, however much it looks like a slide', () => {
		const [t, other] = twoWith('# Alpha\n\n\n\n---\n\n# Beta\n\nbeta\n', 1);
		const keeper = keepBreaks(t);
		t.insert('# Alpha\n\n'.length, '```sh\nnpm install\nnpm test\n```');
		giveAll(t, other);
		other.insert(other.toString().indexOf('install') + 7, ' # first\nnpm ci\n');
		giveAll(other, t, keeper);
		expect(t.toString()).toContain('```sh\nnpm install # first\nnpm ci\n\nnpm test\n```');
	});
	it('may still name the language of a code block I only began', () => {
		expect(behind('```', 'js')[0]).toMatch(/^# Alpha\n\n```js\n/);
	});
	it('is a slide of its own when it is one', () => {
		expect(behind('alpha', '# Gamma\n\ngamma\n')).toEqual(['# Alpha\n\nalpha', '# Gamma\n\ngamma', '# Beta\n\nbeta']);
	});
	it('stays on my slide when it is a part of one', () => {
		expect(behind('alpha', '## More\n\nmore\n')).toEqual(['# Alpha\n\nalpha\n\n## More\n\nmore', '# Beta\n\nbeta']);
	});
});

describe('all that someone has, at once', () => {
	const END = { text: 'mine', 'a code block with a break in it': '```md\n---\n```' };
	/** I put a slide in after the first of two. They change the deck, having seen it or not, and I get all they have. */
	function lump(end: string, seen: boolean, theyDo: (t: Y.Text) => void): string {
		const [t, theirs] = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }).getText('t'));
		const give = (from: Y.Text, to: Y.Text) => {
			const all = Y.encodeStateAsUpdate(from.doc as Y.Doc);
			if (to === t) keeper.hears(all);
			Y.applyUpdate(to.doc as Y.Doc, all, 'peer');
		};
		t.insert(0, '# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n');
		const keeper = keepBreaks(t);
		give(t, theirs);
		t.insert('# Alpha\n\nalpha\n'.length, `\n---\n\n# Mine\n\n${end}\n\n`);
		if (seen) give(t, theirs);
		theyDo(theirs);
		give(theirs, t);
		return t.toString();
	}
	it.each(Object.entries(END))('gets the break back that went from under my slide before they had seen it: a slide that ends in %s', (_, end) => {
		const text = lump(end, false, (t) => t.delete(0, t.toString().indexOf('# Beta')));
		expect(slidesOf(text).map((x) => x.trim()).filter(Boolean)).toEqual([`# Mine\n\n${end}`, '# Beta\n\nbeta']);
	});
	it('gets the break back that I took from under their slide, before they had heard that I deleted the one above', () => {
		// I only delete in it.
		const [t, theirs] = twoWith('# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n', 1);
		const keeper = keepBreaks(t);
		// They have heard all that I ever typed.
		t.insert(t.length, 'z');
		Y.applyUpdate(theirs.doc as Y.Doc, Y.encodeStateAsUpdate(t.doc as Y.Doc), 'peer');
		t.delete(0, t.toString().indexOf('# Beta'));
		theirs.insert('# Alpha\n\nalpha\n'.length, '\n---\n\n# Theirs\n\ntheirs\n\n');
		giveAll(theirs, t, keeper);
		expect(slidesOf(t.toString()).map((x) => x.trim()).filter(Boolean)).toEqual(['# Theirs\n\ntheirs', '# Beta\n\nbeta\nz']);
	});
	it.each(['', ' and more'])('leaves two slides together that I joined, though they had seen none of it, after I typed %j', (typed) => {
		const [t, theirs] = twoWith(DECKS['ends alike']);
		const keeper = keepBreaks(t);
		if (typed) t.insert(t.toString().indexOf('alpha') + 5, typed);
		t.delete(t.toString().indexOf('---'), 5);
		const joined = t.toString();
		theirs.insert(theirs.toString().indexOf('delta') + 5, ' too');
		giveAll(theirs, t, keeper);
		expect(t.toString()).toBe(joined.replace('delta', 'delta too'));
	});
	const JOINS: Record<string, (t: Y.Text, undo: Y.UndoManager) => void> = {
		'a slide I had put in, with the one above': (t) => {
			t.insert('# Alpha\n\nalpha\n'.length, '\n---\n\n# Mine\n\nmine\n');
			t.delete(t.toString().indexOf('---'), 5);
		},
		'a slide I had put in, with the one below': (t) => {
			t.insert('# Alpha\n\nalpha\n'.length, '\n---\n\n# Mine\n\nmine\n');
			t.delete(t.toString().lastIndexOf('---'), 5);
		},
		'two slides, undone and done again': (t, undo) => {
			t.delete(t.toString().indexOf('---'), 5);
			undo.undo();
			undo.redo();
		},
	};
	it.each(Object.entries(JOINS))('leaves together what I joined: %s', (_, join) => {
		const [t, theirs] = twoWith('# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n');
		const keeper = keepBreaks(t);
		join(t, new Y.UndoManager(t, { captureTimeout: 0 }));
		const joined = t.toString();
		theirs.insert(theirs.toString().indexOf('beta') + 4, ' too');
		giveAll(theirs, t, keeper);
		expect(t.toString()).toBe(joined.replace('beta', 'beta too'));
	});
	it('leaves two slides together that they joined when they had seen mine', () => {
		const text = lump('mine', true, (t) => t.delete(t.toString().lastIndexOf('---'), 5));
		expect(slidesOf(text).map((x) => x.trim())).toEqual(['# Alpha\n\nalpha', expect.stringMatching(/^# Mine\n\nmine\n+# Beta\n\nbeta$/)]);
	});
});

describe('Undo and Redo of any edit', () => {
	const PARTS = ['#', '# ', '## Sub', ' ', 'x', '- ', '\n', '\n\n', '---', '---\n', '\n---\n\n', '\n---\n\n# New\n\nnew\n', '<!-- @meta{layout=content} -->', '```\n'];
	it.each(Object.entries(DECKS))('give back exactly what was there, whatever I did, in a deck with %s', (_, deck) => {
		const wrong: string[] = [];
		for (let seed = 1; seed <= 400; seed++) {
			let n = seed;
			const rnd = (max: number) => {
				n = (n * 48271) % 2147483647;
				return n % max;
			};
			const t = Object.assign(new Y.Doc(), { clientID: 1 }).getText('t');
			t.insert(0, deck.replace('# Beta', '## Sub\n\n# Beta').replace('🎉', 'x')); // an edit in the middle of an emoji is no edit
			keepBreaks(t);
			const undo = new Y.UndoManager(t, { captureTimeout: 0 });
			const texts = [t.toString()];
			for (let k = 0; k < 6; k++) {
				const text = t.toString();
				// Near a heading or a break, as often as anywhere.
				const marks = [...text.matchAll(/#|---|<!--/g)].map((m) => m.index);
				const from = Math.max(0, Math.min(text.length, rnd(2) && marks.length ? marks[rnd(marks.length)] + rnd(5) - 2 : rnd(text.length + 1)));
				const gone = Math.min(text.length - from, rnd(3) ? rnd(4) : rnd(30));
				const put = rnd(3) ? PARTS[rnd(PARTS.length)] : '';
				t.doc?.transact(() => {
					if (gone) t.delete(from, gone);
					if (put) t.insert(from, put);
				});
				if (t.toString() !== text || gone) texts.push(t.toString());
			}
			const back = texts.slice(0, -1).reverse().map((want) => [undo.undo() && t.toString(), want]);
			const again = texts.slice(1).map((want) => [undo.redo() && t.toString(), want]);
			const bad = [...back, ...again].find(([is, want]) => is !== want);
			if (bad) wrong.push(`${seed}: ${JSON.stringify(bad)}`);
		}
		expect(wrong.slice(0, 3)).toEqual([]);
	});
});

describe('Undo of a slide change', () => {
	it('brings a slide back whole and apart, after someone else moved or deleted two slides', () => {
		const text = DECKS['ends alike'];
		const wrong: string[] = [];
		const some = (who: string) => ops(who).filter((x) => /^(moves|deletes)/.test(x.name));
		for (const a of some('A'))
			for (const b of some('B'))
				for (const c of some('B').filter((x) => !/3/.test(x.name))) {
					const end = together(text, { undone: true }, [a], [b, c]);
					if (/\S\n---$/m.test(end) || slidesOf(end).some((s) => (s.match(/^# /gm)?.length ?? 0) > 1)) wrong.push(`${a.name}, undone | ${b.name}, ${c.name}: ${JSON.stringify(end)}`);
				}
		expect(wrong).toEqual([]);
	});

	it('leaves a word someone typed in the slide meanwhile on that slide', () => {
		const text = DECKS['ends alike'];
		for (const [i, title] of ['Alpha', 'Beta', 'Gamma', 'Delta'].entries())
			for (const a of ops('A').filter((x) => new RegExp(`^(moves|deletes) ${i}`).test(x.name))) {
				const on = slidesOf(together(text, { undone: true }, [a], [typesIn(title)])).filter((s) => s.includes('word'));
				expect(on.map((s) => s.includes(`# ${title}`)), a.name).toEqual([true]);
			}
	});

	it('leaves the text of a slide, pasted into another one, in there', () => {
		const t = new Y.Doc().getText('t');
		t.insert(0, DECKS['ends alike']);
		endLastLine(t);
		keepBreaks(t);
		const undo = new Y.UndoManager(t, { captureTimeout: 0 });
		const edit = (next: string) => t.doc?.transact(() => applyEdits(t, new TextCarry(t.toString()).viewOf(t.toString())?.placeKnown(next, true, { slide: -1 })?.edits ?? []));
		const [alpha, beta] = slidesOf(t.toString()).map((x) => x.trim());
		edit(deleteSlide(t.toString(), 1).source);
		edit(t.toString().replace(alpha, `${alpha}\n\n${beta}`));
		const pasted = t.toString();
		undo.undo();
		undo.redo();
		expect(t.toString()).toBe(pasted);
	});

	it('makes no heading of the text it brings back, when the words that replaced it were taken out for me', () => {
		const [t, theirs] = twoWith('# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n');
		keepBreaks(t);
		const undo = new Y.UndoManager(t, { captureTimeout: 0 });
		t.doc?.transact(() => applyEdits(t, [{ from: 9, to: 14, insert: 'my words' }]));
		theirs.delete(0, theirs.toString().indexOf('# Beta'));
		Y.applyUpdate(t.doc as Y.Doc, Y.encodeStateAsUpdate(theirs.doc as Y.Doc), 'peer');
		// left-behind-watch.ts keeps them in the box.
		const at = t.toString().indexOf('my words');
		t.doc?.transact(() => t.delete(at, t.toString().indexOf('# Beta') - at), 'left-behind');
		undo.undo();
		expect(t.toString()).toBe('alpha\n\n# Beta\n\nbeta\n');
	});
	it('makes no heading of the text it brings back, when only the break under it is left', () => {
		const text = '# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n';
		const [t, theirs] = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }).getText('t'));
		t.insert(0, text);
		Y.applyUpdate(theirs.doc as Y.Doc, Y.encodeStateAsUpdate(t.doc as Y.Doc));
		const keeper = keepBreaks(t);
		const undo = new Y.UndoManager(t, { captureTimeout: 0 });
		// I write the slide anew, with one more under it, while they delete the slide. Their connection drops: I get all they have.
		t.doc?.transact(() => applyEdits(t, [{ from: 9, to: 14, insert: 'new words' }, { from: 19, to: 19, insert: '\n---\n\n# More\n\nmore\n' }]));
		theirs.delete(0, text.indexOf('# Beta'));
		giveAll(theirs, t, keeper);
		// My words go to the waiting box, and a break stays.
		t.doc?.transact(() => t.delete(0, t.toString().indexOf('---')), 'left-behind');
		undo.undo();
		expect(t.toString()).toBe('alpha\n\n---\n\n# Beta\n\nbeta\n');
	});

	it.each(Object.entries(DECKS))('brings back the exact text, and Redo the change: every one, in a deck with %s', (_, text) => {
		for (const op of ops('A')) {
			const t = new Y.Doc().getText('t');
			t.insert(0, text);
			endLastLine(t);
			keepBreaks(t);
			const undo = new Y.UndoManager(t, { captureTimeout: 0 });
			const was = t.toString();
			const { source, active, moved } = op.run(was);
			t.doc?.transact(() => applyEdits(t, new TextCarry(was).viewOf(was)?.placeKnown(source, true, { slide: active, moved })?.edits ?? []));
			undo.undo();
			expect(t.toString()).toBe(was);
			undo.redo();
			expect(t.toString()).toBe(source);
		}
	});
});

describe('slideSteps', () => {
	it('puts in and takes out whole lines, and touches no letter of another slide', () => {
		const text = DECKS['ends alike'];
		for (const op of ops('A')) {
			const { source, active, moved } = op.run(text);
			let now = text;
			for (const { edit } of slideSteps(text, source, { slide: active, moved }) ?? []) {
				expect([edit.from, now[edit.from - 1] ?? '\n']).toEqual([edit.from, '\n']);
				now = now.slice(0, edit.from) + edit.insert + now.slice(edit.to);
			}
			expect(now).toBe(source);
		}
	});
	it('says which of two slides that read the same is the new one', () => {
		const text = '# One\n\n---\n\n# Two\n';
		const steps = slideSteps(text, '# One\n\n---\n\n# One\n\n---\n\n# Two\n', { slide: 1 });
		expect(steps?.map((s) => s.edit)).toEqual([{ from: 6, to: 6, insert: '\n---\n\n# One\n' }]);
	});
	it('leaves a slide cut in two or joined to the next to a smallest change', () => {
		expect(slideSteps('# One\n\na\n\nb\n', '# One\n\na\n\n---\n\nb\n')).toBeNull();
	});
});

describe('someone who only views', () => {
	it('puts nothing right', () => {
		const doc = new Y.Doc();
		const t = doc.getText('t');
		t.insert(0, 'x\n\n---\n\ny');
		const keeper = new BreakKeeper(t, () => false);
		t.observe((e) => keeper.changed(e, t.toString()));
		const peer = new Y.Doc();
		Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
		peer.getText('t').insert(1, '# Slide\n\n');
		const update = Y.encodeStateAsUpdate(peer);
		keeper.hears(update);
		Y.applyUpdate(doc, update, 'peer');
		expect(t.toString()).toBe(peer.getText('t').toString());
	});
});
