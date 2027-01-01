import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { seeded } from '@/test/seeded';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import { fitsSession, SlideDoc, type SlideEvent } from './slide-doc';
import { keyBetween } from './slide-key';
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

it('words typed on a slide someone adds stay when that is taken back', () => {
	const { decks: [ann, ben], sync } = people(DECK, 2);
	const x = addSlideAfter(DECK, 0, '# New\n\nhers');
	ann.write(x.source, { slide: x.active, moved: x.moved });
	sync();
	put(ben, 'hers', ' and his');
	sync();
	ann.history.undo();
	agree(sync, [ann, ben], DECK.replace('# Two', ' and his\n\n---\n\n# Two'));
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

it('two people get two keys for one place, there is room between them, and a key grows only where there is no room', () => {
	const [one, two] = [keyBetween('V11', 'l11', '11'), keyBetween('V11', 'l11', '21')];
	expect(one < two).toBe(true);
	const between = keyBetween(one, two, '11');
	expect(one < between && between < two).toBe(true);
	expect(keyBetween('V11', 'W11', '11')).toHaveLength(4);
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

it('a message is looked at before it reaches the deck: one with more slides or longer names than people make is refused, and so is one that is no message', () => {
	const from = (f: (d: Y.Doc) => void) => {
		const doc = new Y.Doc();
		doc.transact(() => f(doc));
		return Y.encodeStateAsUpdate(doc);
	};
	const slides = (n: number) => from((d) => { for (let k = 0; k < n; k++) d.getText('letters').insertEmbed(0, { id: `c${k}`, key: 'm' }); });
	const host = new SlideDoc(new Y.Doc());
	host.seed(DECK.repeat(400));
	expect(fitsSession(Y.encodeStateAsUpdate(host.doc))).toBe(true);
	expect(fitsSession(slides(10_000))).toBe(true);
	expect(fitsSession(slides(10_001))).toBe(false);
	expect(fitsSession(from((d) => d.getText('letters').insertEmbed(0, { id: 'k', key: 'a'.repeat(20_000) })))).toBe(false);
	expect(fitsSession(from((d) => d.getMap('slides').set('k/place', 'a'.repeat(20_000))))).toBe(false);
	expect(fitsSession(from((d) => d.getMap('slides').set('a'.repeat(20_000), true)))).toBe(false);
	expect(fitsSession(from((d) => d.getText('letters').insert(0, 'words '.repeat(100_000))))).toBe(true);
	expect(fitsSession(new Uint8Array([1, 2, 3]))).toBe(false);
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
