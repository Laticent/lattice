// typed-early.ts: what a page typed before it had the deck's doc, kept as steps on a named state.
import { describe, expect, it } from 'vitest';
import { applied, type DeckDoc, docText, headOf, loadDoc, localSave, playSteps } from '@/lib/vault/deck-doc';
import { stepsOf } from '@/lib/vault/text-steps';
import { EARLY_PREFIX, type Early, earlyTyped, sumOf } from './typed-early';

const store = (limit = Number.POSITIVE_INFINITY) => {
	const m = new Map<string, string>();
	return {
		m,
		setItem: (k: string, v: string) => {
			if ([...m].reduce((n, [a, b]) => n + (a === k ? 0 : b.length), 0) + v.length > limit) throw new Error('full');
			m.set(k, v);
		},
		removeItem: (k: string) => void m.delete(k),
	};
};
const T = '# A\n\none\ntwo\n';
const docOf = (text: string, client = 7): DeckDoc => {
	const { doc } = loadDoc(client, null, []);
	localSave(doc, '', text);
	return doc;
};
const on = (doc: DeckDoc) => ({ on: { head: btoa(String.fromCharCode(...headOf(doc))) }, runs: [], from: '' });

it('sumOf: a text it was asked for before gets the same sum, and another one of the same length its own', () => {
	const texts = ['', 'a', 'b', 'ab', 'ba', 'a', '', 'ba', 'abc', 'b'];
	expect(texts.map(sumOf)).toEqual(texts.map((x) => `${x.length}:${([...x].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5) >>> 0).toString(36)}`));
});

describe('steps put into a doc', () => {
	it('make the same letters every time, and a longer list only adds its new ones', () => {
		const doc = docOf(T);
		const head = headOf(doc);
		const one = [{ by: 99, steps: [...stepsOf(T, `${T}- a\n`)] }];
		const two = [{ by: 99, steps: [...one[0].steps, ...stepsOf(`${T}- a\n`, `${T}- a\n- b\n`)] }];
		for (const runs of [one, one, two, two]) applied(doc, playSteps(doc, head, runs) as Uint8Array);
		expect(docText(doc)).toBe(`${T}- a\n- b\n`);
	});
	it('keep what others typed since that state', () => {
		const doc = docOf(T);
		const head = headOf(doc);
		localSave(doc, T, `- theirs\n${T}`);
		applied(doc, playSteps(doc, head, [{ by: 99, steps: [...stepsOf(T, `${T}- mine\n`)] }]) as Uint8Array);
		expect(docText(doc)).toBe(`- theirs\n${T}- mine\n`);
	});
	it('are refused by a doc that does not hold their state', () => {
		const doc = docOf(T);
		localSave(doc, T, `${T}- later\n`);
		expect(playSteps(docOf(T, 8), headOf(doc), [{ by: 99, steps: [] }])).toBeNull();
	});
});

describe('what a page notes', () => {
	const entry = (s: ReturnType<typeof store>) => JSON.parse(s.m.get(`${EARLY_PREFIX}p-d`) ?? 'null') as { sum: string; list: Early[] } | null;

	it('is one entry with every edit since the known text, written at once', () => {
		const s = store();
		const early = earlyTyped('p', { local: s });
		const doc = docOf(T);
		early.know('d', T, on(doc));
		const first = early.note('d', T, `${T}- a\n`);
		expect(early.note('d', `${T}- a\n`, `${T}- a\n- b\n`)).toBe(first);
		expect(entry(s)?.sum).toBe(sumOf(`${T}- a\n- b\n`));
		expect(entry(s)?.list).toEqual([first]);
		applied(doc, playSteps(doc, headOf(doc), first?.runs ?? []) as Uint8Array);
		expect(docText(doc)).toBe(`${T}- a\n- b\n`);
	});
	it('carries the steps the shown text was made with, under their author’s id', () => {
		const early = earlyTyped('p', { local: store() });
		const theirs = { by: 5, steps: [...stepsOf(T, `${T}- theirs\n`)] };
		early.know('d', `${T}- theirs\n`, { ...on(docOf(T)), runs: [theirs] });
		const e = early.note('d', `${T}- theirs\n`, `${T}- theirs\n- mine\n`);
		expect(e?.runs[0]).toEqual(theirs);
		expect(e?.runs[1].by).not.toBe(5);
	});
	it('goes when the doc has it, and an edit the doc has not stays', () => {
		const s = store();
		const early = earlyTyped('p', { local: s });
		const a = early.note('d', T, `${T}- a\n`) as Early;
		const b = early.note('d', '# Another text\n', '# Another text\n- b\n') as Early;
		early.took('d', new Set([a]), () => true);
		expect(entry(s)?.list).toEqual([b]);
		early.took('d', new Set([b]), () => true);
		expect(s.m.size).toBe(0);
	});
	it('still says how the text it ends on is made once the doc has it, unless it went in as plain text', () => {
		const next = `${T}- a\n`;
		const says = (asSteps: boolean) => {
			const early = earlyTyped('p', { local: store() });
			early.know('d', T, on(docOf(T)));
			const a = early.note('d', T, next) as Early;
			early.took('d', new Set([a]), () => asSteps);
			return [early.borrowed('d', next) === a, early.note('d', next, `${next}- b\n`)?.runs.length];
		};
		expect([says(true), says(false)]).toEqual([[true, 2], [false, 1]]);
	});
	it('with the storage full, takes the place of the cache, then goes to this tab’s own storage', () => {
		const local = store(400);
		const session = store();
		local.setItem('cache', 'x'.repeat(390));
		const early = earlyTyped('p', { local, session, spare: 'cache' });
		early.note('d', T, `${T}- a\n`);
		expect([local.m.has('cache'), !!entry(local), session.m.size]).toEqual([false, true, 0]);
		early.note('d', `${T}- a\n`, `${T}- a\n${'y'.repeat(500)}\n`);
		expect(entry(session)?.sum).toBe(sumOf(`${T}- a\n${'y'.repeat(500)}\n`));
	});
});
