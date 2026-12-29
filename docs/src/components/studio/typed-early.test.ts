// typed-early.ts: what a page typed before it had the deck's doc, kept as steps on a named state.
import { describe, expect, it } from 'vitest';
import { applied, type DeckDoc, docText, headOf, loadDoc, localSave, playSteps } from '@/lib/vault/deck-doc';
import { bothTyped, EARLY_PREFIX, type Early, earlyTyped, stepOf, stepped, sumOf } from './typed-early';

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

describe('a step', () => {
	it.each([
		[T, '# A\n\none\nnew\ntwo\n'],
		[T, '# A\n\ntwo\n'],
		[T, `${T}last without an end`],
		['', T],
		[T, ''],
		['a\na\na\n', 'a\na\n'],
		['x', 'xy'],
	])('from %j to %j gives the new text back', (a, b) => {
		expect(stepped(a, stepOf(a, b))).toBe(b);
	});
});

describe('steps put into a doc', () => {
	it('make the same letters every time, and a longer list only adds its new ones', () => {
		const doc = docOf(T);
		const head = headOf(doc);
		const one = [{ by: 99, steps: [stepOf(T, `${T}- a\n`)] }];
		const two = [{ by: 99, steps: [...one[0].steps, stepOf(`${T}- a\n`, `${T}- a\n- b\n`)] }];
		for (const runs of [one, one, two, two]) applied(doc, playSteps(doc, head, runs) as Uint8Array);
		expect(docText(doc)).toBe(`${T}- a\n- b\n`);
	});
	it('keep what others typed since that state', () => {
		const doc = docOf(T);
		const head = headOf(doc);
		localSave(doc, T, `- theirs\n${T}`);
		applied(doc, playSteps(doc, head, [{ by: 99, steps: [stepOf(T, `${T}- mine\n`)] }]) as Uint8Array);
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
		const theirs = { by: 5, steps: [stepOf(T, `${T}- theirs\n`)] };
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

describe('bothTyped: one text of two typed on the same one', () => {
	it.each([
		['mine first', 'a\nb\n', 'a\nb\nT\n', 'M\na\nb\n', 'M\na\nb\nT\n'],
		['theirs first', 'a\nb\n', 'T\na\nb\n', 'a\nb\nM\n', 'T\na\nb\nM\n'],
		['both at the end', 'a\n', 'a\nT\n', 'a\nM\n', 'a\nT\nM\n'],
		['both at an end with no line break', 'a', 'a\nT', 'a\nM', 'a\nT\nM\n'],
		['the same line', 'a\nb\n', 'aT\nb\n', 'aM\nb\n', 'aT\naM\nb\n'],
		['the same line, with a new slide after it', 'a\n---\nb', 'aT\n---\nbT', 'aM\n---\nb\n\n---\n\nM', 'aT\n---\nbT\naM\n\n---\n\nM\n'],
		['mine only deletes what they changed', 'a\nb\n', 'a\nbT\n', 'a\n', 'a\nbT\n'],
		['mine is what it was', 'a\n', 'a\nT\n', 'a\n', 'a\nT\n'],
	])('%s', (_, base, theirs, mine, both) => expect(bothTyped(base, theirs, mine)).toBe(both));
	it('keeps every line typed on either side, once, wherever they were typed', () => {
		const at = (n: number, k: number) => (n * 7919 + k * 104729) % 97;
		for (let n = 0; n < 3000; n++) {
			const base = Array.from({ length: at(n, 1) % 6 }, (_, i) => `line ${i}`);
			const edit = (who: string, k: number) => {
				const out = [...base];
				for (let i = 0; i < 1 + (at(n, k) % 3); i++) out.splice(at(n, k + i) % (out.length + 1), at(n, k + i + 9) % 4 ? 0 : 1, `${who} ${i}`);
				return out;
			};
			const [t, m] = [edit('theirs', 2), edit('mine', 5)];
			const got = bothTyped(base.map((l) => `${l}\n`).join(''), t.map((l) => `${l}\n`).join(''), m.map((l) => `${l}\n`).join('')).split('\n');
			for (const l of [...t, ...m].filter((x) => !x.startsWith('line'))) expect(got.filter((x) => x === l), `order ${n}: ${l}`).toHaveLength(1);
			expect(new Set(got.filter((x) => x.startsWith('line'))).size).toBe(got.filter((x) => x.startsWith('line')).length);
		}
	});
});
