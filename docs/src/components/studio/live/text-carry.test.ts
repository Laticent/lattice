import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { editOf, type Span, TextCarry } from './text-carry';

const put = (t: string, e: Span | null) => (e ? t.slice(0, e.from) + e.insert + t.slice(e.to) : t);

/** mulberry32. */
const random = (seed: number) => {
	let s = seed;
	return (n: number) => {
		s = (s + 0x6d2b79f5) | 0;
		let x = Math.imul(s ^ (s >>> 15), 1 | s);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) % n;
	};
};

/** A shared text with its carry, as the session wires them, and the identity of every character in every text it has been. */
function sharedText(text: string) {
	const y = new Y.Doc().getText('t');
	y.insert(0, text);
	const carry = new TextCarry(text);
	let id = 0;
	let ids = [...text].map(() => id++);
	const idsOf = new Map([[text, ids]]);
	y.observe((e) => {
		carry.changed(e.delta, y.toString());
		const next = [...ids];
		let at = 0;
		for (const op of e.delta) {
			if (op.retain) at += op.retain;
			else if (typeof op.insert === 'string') {
				next.splice(at, 0, ...[...op.insert].map(() => id++));
				at += op.insert.length;
			} else next.splice(at, op.delete);
		}
		ids = next;
		idsOf.set(y.toString(), ids);
	});
	return {
		carry,
		now: () => y.toString(),
		ids: () => ids,
		idsOf: (t: string) => idsOf.get(t) ?? [],
		edit(from: number, gone: number, insert: string) {
			y.doc?.transact(() => {
				if (gone) y.delete(from, gone);
				if (insert) y.insert(from, insert);
			});
		},
		/** A write as the session makes it. False when it clashed. */
		write(on: string, next: string, who = ''): boolean {
			const placed = carry.viewOf(on)?.place(next);
			if (!placed) return false;
			if (placed.edit) this.edit(placed.edit.from, placed.edit.to - placed.edit.from, placed.edit.insert);
			carry.wrote(who, placed.after);
			return true;
		},
	};
}

describe('editOf', () => {
	it('is the smallest span, and never cuts an emoji in half', () => {
		expect(editOf('abc', 'abc')).toBeNull();
		expect(editOf('abc', 'axc')).toEqual({ from: 1, to: 2, insert: 'x' });
		expect(editOf('a 😀 b', 'a 😃 b')).toEqual({ from: 2, to: 4, insert: '😃' });
		const rnd = random(1);
		const text = () => Array.from({ length: rnd(6) }, () => ['a', 'b', '\n', '😀', '😃', '🎯'][rnd(6)]).join('');
		for (let i = 0; i < 20_000; i++) {
			const [a, b] = [text(), text()];
			const e = editOf(a, b);
			expect(put(a, e)).toBe(b);
			// A cut pair does not survive encoding.
			for (const part of e ? [e.insert, a.slice(e.from, e.to)] : []) expect(encodeURIComponent.bind(null, part)).not.toThrow();
		}
	});
	it('reads whole lines put in or taken out as starting at a line start', () => {
		expect(editOf('- a\n- b\n', '- a\n- a\n- b\n')).toEqual({ from: 4, to: 4, insert: '- a\n' });
	});
	it('reads a whole slide put in or taken out as starting at its separator, also beside one that begins alike', () => {
		const [one, two] = ['<!-- @meta{layout=content} -->\n\n# One', '<!-- @meta{layout=content} -->\n\n# Two'];
		const sep = '\n\n---\n\n';
		const [a, b] = [one + sep + two, one + sep + one + sep + two];
		// Put in: past the first line break, so that what someone types at the end of the slide above stays on it.
		expect(editOf(a, b)).toEqual({ from: one.length + 1, to: one.length + 1, insert: `${(sep + one).slice(1)}\n` });
		expect(editOf(b, a)).toEqual({ from: one.length, to: one.length + (sep + one).length, insert: '' });
	});
});

describe('TextCarry', () => {
	it('places a write made on an older text: over 4,000 random orders, only what its author removed is gone, and what they wrote is where they wrote it', () => {
		const rnd = random(2);
		const wrong: string[] = [];
		let [placed, refused] = [0, 0];
		for (let run = 0; run < 4000; run++) {
			const t = sharedText('one\ntwo\nthree\nfour\n');
			const change = (text: string): [number, number, string] => {
				const from = rnd(text.length + 1);
				const kind = rnd(4);
				if (kind === 0) return [from, Math.min(rnd(6), text.length - from), ''];
				if (kind === 1) return [text.lastIndexOf('\n', from) + 1, 0, `L${rnd(100)}\n`];
				return [from, kind === 2 ? 0 : Math.min(rnd(3), text.length - from), 'xyz'[rnd(3)]];
			};
			let screen = t.now();
			// What a writer that keeps its own words shows, and the identity of each character in it.
			let mine: { text: string; ids: number[] } | null = null;
			for (let i = 0; i < 10; i++) {
				const what = rnd(10);
				if (what < 4) t.edit(...change(t.now()));
				else if (what < 6) {
					screen = t.now();
					t.carry.drawn(screen);
					mine = null;
				} else {
					const own = what > 7;
					const base: { text: string; ids: number[] } = own && mine ? mine : { text: screen, ids: t.idsOf(screen) };
					const [from, gone, insert] = change(base.text);
					const next = put(base.text, { from, to: from + gone, insert });
					const e = editOf(base.text, next);
					if (!e) continue;
					const before = t.ids();
					if (!t.write(base.text, next, own ? 'own' : '')) {
						refused++;
						if (own) mine = null; // it goes back to the deck
						if (t.ids() !== before) wrong.push(`run ${run}: a refused write changed the text`);
						continue;
					}
					placed++;
					const after = t.ids();
					const were = new Set(before);
					const removed = new Set(base.ids.slice(e.from, e.to));
					const added = after.filter((c) => !were.has(c));
					if (after.filter((c) => were.has(c)).join() !== before.filter((c) => !removed.has(c)).join()) wrong.push(`run ${run}: it took someone else's words`);
					if (added.length !== e.insert.length) wrong.push(`run ${run}: its words are not all there`);
					const at = new Map(after.map((c, n) => [c, n]));
					const [first, last] = [at.get(added[0]) ?? 0, at.get(added[added.length - 1]) ?? 0];
					const out = base.ids.some((c, n) => {
						const p = at.get(c);
						return p !== undefined && added.length > 0 && (n < e.from ? p > first : n >= e.to && p < last);
					});
					if (out) wrong.push(`run ${run}: its words are in another place`);
					if (own) mine = { text: next, ids: [...base.ids.slice(0, e.from), ...added, ...base.ids.slice(e.to)] };
				}
			}
		}
		expect(wrong).toEqual([]);
		expect(placed).toBeGreaterThan(10_000);
		expect(refused).toBeGreaterThan(100);
	});

	it('refuses a write whose place is gone, or that would remove words someone just added', () => {
		const t = sharedText('one two three');
		t.edit(4, 3, '');
		expect(t.write('one two three', 'one TWO three')).toBe(false);
		const u = sharedText('one two three');
		u.edit(5, 0, 'THEIRS');
		expect(u.write('one two three', 'one  three')).toBe(false);
		expect(u.now()).toBe('one tTHEIRSwo three');
	});

	it("puts a whole new line above the line it was made at, not inside a co-editor's letter there", () => {
		const t = sharedText('a: 1\nabc\n');
		t.edit(5, 0, 'T');
		t.write('a: 1\nabc\n', 'a: 1\nb: 2\nabc\n');
		expect(t.now()).toBe('a: 1\nb: 2\nTabc\n');
	});

	it('knows the text drawn before the last one, for a pane that takes a draw to follow, and none before that', () => {
		const t = sharedText('a');
		for (const c of 'bcd') {
			t.edit(0, 0, c);
			t.carry.drawn(t.now());
		}
		expect(t.now()).toBe('dcba');
		expect(!!t.carry.viewOf('cba')).toBe(true);
		expect(t.carry.viewOf('ba')).toBeUndefined();
	});

	it('keeps the text a gallery opened on, whatever is drawn, and gives it up after a very long time', () => {
		const t = sharedText('one\ntwo\n');
		t.carry.pin('pin', 'one\ntwo\n');
		const draw = () => {
			t.edit(0, 0, 'x');
			t.carry.drawn(t.now());
		};
		for (let i = 0; i < 50; i++) draw();
		expect(t.write('one\ntwo\n', 'one\nNEW\ntwo\n')).toBe(true);
		expect(t.now()).toBe(`${'x'.repeat(50)}one\nNEW\ntwo\n`);
		t.carry.pin('pin', t.now());
		const opened = t.now();
		for (let i = 0; i < 20_001; i++) {
			t.carry.changed([{ insert: 'x' }], `${i}`);
			t.carry.drawn(`${i}`);
		}
		expect(t.carry.viewOf(opened)?.place(`${opened}y`)).toBeNull();
	});

	it("a writer's own words last until its change is drawn, not until the deck reads as it did before", () => {
		const t = new Y.Doc().getText('t');
		t.insert(0, 'a');
		const carry = new TextCarry('a');
		t.observe((e) => carry.changed(e.delta, t.toString()));
		t.insert(0, 'P'); // theirs
		const placed = carry.viewOf('a')?.place('ax');
		t.insert(2, 'x'); // mine: Compose shows `ax`, and the shared text is `Pax`
		if (placed) carry.wrote('compose', placed.after);
		t.delete(2, 1);
		t.delete(0, 1); // both taken back: `a` again
		carry.drawn('Pa');
		carry.drawn('a'); // a render from before either change can still be the one that lands
		expect(carry.viewOf('ax')?.place('axy')).toEqual(expect.objectContaining({ edit: { from: 1, to: 1, insert: 'y' } }));
	});
});
