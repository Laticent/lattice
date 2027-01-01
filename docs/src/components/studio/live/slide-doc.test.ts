import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { seeded } from '@/test/seeded';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import { SlideDoc, type SlideEvent } from './slide-doc';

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
			if (what < 4) log.push(`${i} ${(what < 2 ? slideOp : typeOp)(decks[i], r).what}`);
			else if (what === 4) log.push(`${i} ${r(2) ? decks[i].history.undo() && 'undo' : decks[i].history.redo() && 'redo'}`);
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
