import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import { applyEdits, BreakKeeper, endLastLine } from './break-keeper';
import { slideSteps } from './slide-edits';
import { TextCarry } from './text-carry';

const slidesOf = (text: string) => buildDeckIndex(text).units.map((u) => text.slice(u.start, u.end));
const count = (all: string[], x: string) => all.filter((y) => y === x).length;

/** The same four slides, as people write them. All end alike in the first: a smallest change then borrows letters most (#4823). */
const DECKS = {
	'ends alike': '# Alpha\n\nalpha\n\n---\n\n# Beta\n\nbeta\n\n---\n\n# Gamma\n\ngamma\n\n---\n\n# Delta\n\ndelta\n',
	'blank lines of all sizes, no last line break': '# Alpha\n\nalpha\n\n\n---\n\n\n# Beta\n\n- one\n  - two\n\n---\n# Gamma\n\ngamma 🎉\n\n---\n\n\n# Delta\n\n```js\nrun()\n```',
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

/** Two people, each with the deck. `both` runs what each does before hearing of the other, and returns the text they end with. */
function together(text: string, ...did: Op[]): string {
	const docs = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
	docs[0].getText('t').insert(0, text);
	endLastLine(docs[0].getText('t'));
	Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]), 'peer');
	const inbox: Uint8Array[][] = [[], []];
	const keepers = docs.map((d, i) => {
		const t = d.getText('t');
		const keeper = new BreakKeeper(t);
		t.observe((e) => keeper.changed(e, t.toString()));
		d.on('update', (u: Uint8Array, origin: unknown) => origin !== 'peer' && inbox[1 - i].push(u));
		return keeper;
	});
	did.forEach((op, i) => {
		const t = docs[i].getText('t');
		const was = t.toString();
		const { source, active, moved } = op.run(was);
		const edits = new TextCarry(was).viewOf(was)?.placeKnown(source, true, { slide: active, moved })?.edits ?? [];
		docs[i].transact(() => applyEdits(t, edits));
		expect(t.toString()).toBe(source);
	});
	while (inbox.some((x) => x.length))
		docs.forEach((d, i) => {
			for (const u of inbox[i].splice(0)) {
				keepers[i].hears(u);
				Y.applyUpdate(d, u, 'peer');
			}
		});
	expect(docs[1].getText('t').toString()).toBe(docs[0].getText('t').toString());
	return docs[0].getText('t').toString();
}

describe('two slide changes made at once', () => {
	it.each(Object.entries(DECKS))('keep every slide whole and apart: all pairs, in a deck with %s', (_, text) => {
		const wrong: string[] = [];
		for (const a of ops('A'))
			for (const b of ops('B')) {
				const end = slidesOf(together(text, a, b)).map((s) => s.trim());
				const kept = slidesOf(text).filter((_, i) => i !== a.slide && i !== b.slide);
				const bad = kept.some((s) => !count(end, s.trim())) || end.some((s) => (s.match(/^# /gm)?.length ?? 0) > 1);
				if (bad) wrong.push(`${a.name} | ${b.name}: ${JSON.stringify(end)}`);
			}
		expect(wrong).toEqual([]);
	});
});

describe('Undo of a slide change', () => {
	it.each(Object.entries(DECKS))('brings back the exact text, and Redo the change: every one, in a deck with %s', (_, text) => {
		for (const op of ops('A')) {
			const t = new Y.Doc().getText('t');
			t.insert(0, text);
			endLastLine(t);
			const keeper = new BreakKeeper(t);
			t.observe((e) => keeper.changed(e, t.toString()));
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
