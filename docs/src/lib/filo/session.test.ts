// The edit session (engineering/decisions/2026-10-27-filo-undo-history.md §2.1): `begin(label, origin)` → `done` or
// `cancel`. Cancel puts back exactly the session's own changes and keeps other origins' writes, or refuses when another
// write touched the session's text. The fuzz arm checks it against a reference model that knows nothing of regions:
// every character carries who wrote it, and a cancel must equal the text with the session's characters taken out and
// the characters it deleted put back.
import { describe, expect, it } from 'vitest';
import { History } from './history';

const at = (h: History, from: number, to: number, insert: string, origin: string) => h.commit({ base: h.head, edits: [{ from, to, insert }], label: 'Typing', origin });

describe('an edit session', () => {
	it('is one step, with no quiet timeout, and done keeps it', () => {
		let t = 0;
		const h = new History('d', 'link: a', { now: () => t });
		const s = h.begin('Link edit', 'link');
		at(h, 6, 7, 'b', 'link');
		t += 60_000; // far past the 2 s a drag group waits
		at(h, 7, 7, 'c', 'link');
		s.done();
		expect(h.text).toBe('link: bc');
		expect(h.steps().map((x) => x.label)).toEqual(['Link edit']);
		expect(s.open).toBe(false);
		h.undo();
		expect(h.text).toBe('link: a');
	});

	it('cancel puts back only its own changes, keeps another origin’s, and is one undoable step', () => {
		const h = new History('d', 'title\n\nlink: a');
		const s = h.begin('Link edit', 'link');
		at(h, 13, 14, 'https://x', 'link');
		at(h, 0, 5, 'Heading', 'compose'); // someone else, elsewhere, mid-session
		at(h, h.text.length, h.text.length, '/y', 'link');
		expect(h.text).toBe('Heading\n\nlink: https://x/y');
		expect(s.cancel('Discard link edit')).toEqual({ ok: true, id: expect.any(Number) });
		expect(h.text).toBe('Heading\n\nlink: a');
		expect(h.state().undoLabel).toBe('Discard link edit');
		h.undo(); // Undo on the toast brings the edit back
		expect(h.text).toBe('Heading\n\nlink: https://x/y');
	});

	it('refuses to cancel when another write touched its text, and changes nothing', () => {
		const h = new History('d', 'link: a');
		const s = h.begin('Link edit', 'link');
		at(h, 6, 7, 'bcd', 'link');
		at(h, 7, 8, 'X', 'peer'); // inside the session's text
		const before = h.text;
		expect(s.cancel()).toEqual({ ok: false, reason: 'conflict' });
		expect(h.text).toBe(before);
		expect(s.open).toBe(false);
	});

	it('refuses when another write lands right against its text: which side wins would be a guess', () => {
		const h = new History('d', 'link: abc');
		const s = h.begin('Link edit', 'link');
		at(h, 6, 9, '', 'link'); // the session deleted "abc"
		at(h, 6, 6, 'Z', 'peer'); // a peer types exactly there: "Zabc" or "abcZ" after a cancel?
		expect(s.cancel()).toEqual({ ok: false, reason: 'conflict' });
		expect(h.text).toBe('link: Z');
	});

	it('refuses after an undo moved the history under it', () => {
		const h = new History('d', 'a');
		const s = h.begin('Edit', 'p');
		at(h, 1, 1, 'b', 'p');
		h.undo();
		expect(s.cancel()).toEqual({ ok: false, reason: 'conflict' });
	});

	it('a cancel with nothing left to put back records nothing', () => {
		const h = new History('d', 'a');
		const s = h.begin('Edit', 'p');
		at(h, 1, 1, 'b', 'p');
		at(h, 1, 2, '', 'p'); // typed and taken back
		const steps = h.steps().length;
		expect(s.cancel()).toEqual({ ok: true, id: null });
		expect(h.steps().length).toBe(steps);
	});

	it('an untouched session cancels cleanly, even after an undo or an outside change', () => {
		const h = new History('d', 'a');
		at(h, 1, 1, 'b', 'compose');
		const s = h.begin('Panel', 'panel');
		h.undo(); // someone else's step moves, but the panel wrote nothing
		h.sync('changed elsewhere');
		expect(s.cancel()).toEqual({ ok: true, id: null });
	});

	it('an undo or redo with nothing to move does not spoil the session', () => {
		const h = new History('d', 'a');
		const s = h.begin('Panel', 'p');
		expect(h.undo()).toBeNull();
		at(h, 1, 1, 'b', 'p');
		expect(h.redo()).toBeNull();
		expect(s.cancel()).toEqual({ ok: true, id: expect.any(Number) });
		expect(h.text).toBe('a');
	});

	// A redo can only follow an undo (a session's own commit clears the redo branch), and the undo already spoils.
	it('refuses after a restore moved the history under it', () => {
		const g = new History('d', 'abcdef');
		const t = g.begin('Edit', 'p');
		at(g, 0, 0, 'Z', 'p');
		const m = g.mark('After Z');
		at(g, 7, 7, 'X', 'compose');
		g.restore(m); // takes away only the far X, nowhere near the session's Z
		expect(g.text).toBe('Zabcdef');
		expect(t.cancel()).toEqual({ ok: false, reason: 'conflict' });
	});

	it('another origin’s commit or a mark splits the session into steps; cancel still takes back all of it', () => {
		const h = new History('d', 'one two');
		const s = h.begin('Panel', 'p');
		at(h, 0, 3, 'ONE', 'p');
		at(h, 7, 7, '!', 'compose');
		at(h, 4, 7, 'TWO', 'p');
		h.mark('Saved');
		at(h, 3, 3, ',', 'p');
		expect(h.steps().map((x) => x.label)).toEqual(['Panel', 'Typing', 'Panel', 'Panel']);
		expect(s.cancel('Discard panel')).toEqual({ ok: true, id: expect.any(Number) });
		expect(h.text).toBe('one two!');
	});

	it('a batch or a drag inside a session still records the session’s own change for cancel', () => {
		const h = new History('d', 'abc');
		const s = h.begin('Panel', 'p');
		h.batch('Fix all', () => {
			at(h, 0, 1, 'A', 'p');
			at(h, 2, 3, 'C', 'p');
		});
		h.openGroup('Drag');
		at(h, 1, 2, 'B', 'p');
		h.closeGroup();
		expect(h.text).toBe('ABC');
		expect(s.cancel()).toEqual({ ok: true, id: expect.any(Number) });
		expect(h.text).toBe('abc');
	});

	it('cancel holds when the caps fold old steps away mid-session', () => {
		const h = new History('d', 'abc', { limits: { entries: 2 } });
		const s = h.begin('Panel', 'p');
		at(h, 3, 3, 'd', 'p');
		for (let i = 0; i < 5; i++) at(h, 0, 0, String(i), `o${i}`); // five steps from other origins fold the session's away
		expect(s.cancel()).toEqual({ ok: true, id: expect.any(Number) });
		expect(h.text).toBe('43210abc');
	});

	it('a newer begin ends the old one as done; a stale handle refuses', () => {
		const h = new History('d', 'a');
		const s1 = h.begin('One', 'p');
		at(h, 1, 1, 'b', 'p');
		const s2 = h.begin('Two', 'q');
		expect(s1.open).toBe(false);
		expect(s1.cancel()).toEqual({ ok: false, reason: 'closed' });
		expect(s2.open).toBe(true);
		expect(h.text).toBe('ab');
	});

	it('closeGroup from the host does not split the session’s step', () => {
		const h = new History('d', 'a');
		const s = h.begin('Edit', 'p');
		at(h, 1, 1, 'b', 'p');
		h.closeGroup();
		at(h, 2, 2, 'c', 'p');
		s.done();
		expect(h.steps().map((x) => x.label)).toEqual(['Edit']);
	});
});

// ── The reference model ───────────────────────────────────────────────────────────────────────────────────────────────
// A character is { ch, by, gone }: `by` is 'base', 'own' or 'other'; `gone` marks a character the session deleted (a
// tombstone, kept so the model knows what a cancel restores). Only visible characters are in the text. A cancel is
// expected to succeed when no other write touched the session's characters (nor sat right against them), and then to
// equal the text with own characters removed and tombstones revived.

type Ch = { ch: string; by: 'base' | 'own' | 'other'; gone: boolean };

function rng(seed: number) {
	let s = seed;
	return () => {
		s = (s * 1103515245 + 12345) & 0x7fffffff;
		return s / 0x7fffffff;
	};
}

/** The per-character model of one session's text. */
class Model {
	chars: Ch[];
	constructor(base: string) {
		this.chars = [...base].map((ch) => ({ ch, by: 'base', gone: false }));
	}
	/** The text a person sees. */
	vis(): string {
		return this.chars.filter((c) => !c.gone).map((c) => c.ch).join('');
	}
	/** The model index of visible position `p` (the model's length for the end). */
	idx(p: number): number {
		let n = 0;
		for (let i = 0; i < this.chars.length; i++) {
			if (this.chars[i].gone) continue;
			if (n === p) return i;
			n++;
		}
		return this.chars.length;
	}
	/** Does another writer's [from, to) touch the session's characters? Everything from the visible neighbor on the
	 *  left to the one on the right counts, tombstones included. */
	touches(from: number, to: number): boolean {
		const len = this.vis().length;
		const left = from > 0 ? this.idx(from - 1) : 0;
		const right = Math.min(to < len ? this.idx(to) : this.chars.length - 1, this.chars.length - 1);
		return this.chars.slice(left, right + 1).some((c) => c.gone || c.by === 'own');
	}
	/** Replace visible [from, to) with `insert`. The session's delete of anyone else's text leaves a tombstone; any
	 *  other delete is gone for good. */
	write(from: number, to: number, insert: string, own: boolean): void {
		const lo = this.idx(from);
		const hi = this.idx(to);
		const fresh: Ch[] = [...insert].map((ch) => ({ ch, by: own ? 'own' : 'other', gone: false }));
		const next: Ch[] = [];
		this.chars.forEach((c, i) => {
			if (i === hi) next.push(...fresh);
			if (i < lo || i >= hi || c.gone) next.push(c);
			else if (own && c.by !== 'own') next.push({ ...c, gone: true });
		});
		if (hi >= this.chars.length) next.push(...fresh);
		this.chars = next;
	}
	/** What a cancel must leave: the session's characters out, its tombstones back. */
	cancelled(): string {
		return this.chars.filter((c) => c.by !== 'own').map((c) => c.ch).join('');
	}
}

/** One random write against a text of length `len`, or null when it would change nothing. */
function randomWrite(r: () => number, text: string): { from: number; to: number; insert: string; own: boolean } | null {
	const int = (n: number) => Math.floor(r() * n);
	const from = int(text.length + 1);
	const to = Math.min(text.length, from + (r() < 0.5 ? 0 : int(4)));
	const own = r() < 0.6;
	const insert = r() < 0.2 && to > from ? '' : 'xyz'.slice(0, 1 + int(3));
	// A write that leaves the text as it was is no write: history records nothing, so neither does the model.
	if (text.slice(0, from) + insert + text.slice(to) === text) return null;
	return { from, to, insert, own };
}

function fuzz(seed: number, ops: number): { cancelled: boolean; refused: boolean; checked: boolean } {
	const r = rng(seed);
	const base = 'The quick brown fox jumps.';
	const h = new History('d', base);
	const model = new Model(base);
	let touched = false;
	const s = h.begin('Edit', 'own');
	for (let k = 0; k < ops; k++) {
		const w = randomWrite(r, model.vis());
		if (!w) continue;
		if (!w.own && model.touches(w.from, w.to)) touched = true;
		model.write(w.from, w.to, w.insert, w.own);
		const res = at(h, w.from, w.to, w.insert, w.own ? 'own' : 'other');
		expect(res.ok || res.reason === 'noop').toBe(true);
		expect(h.text, `seed ${seed} op ${k}: history and model disagree`).toBe(model.vis());
	}
	return judge(seed, h, s, model, touched);
}

/** Cancel, and hold the result to the model. */
function judge(seed: number, h: History, s: ReturnType<History['begin']>, model: Model, touched: boolean): { cancelled: boolean; refused: boolean; checked: boolean } {
	const before = h.text;
	const out = s.cancel();
	if (out.ok) {
		// Untouched, a cancel must equal the model. Touched, it may still succeed: the tracker knows where the session's
		// net change came to nothing (a "y" replaced with "y"), which the per-character model cannot see.
		if (!touched) expect(h.text, `seed ${seed}: a successful cancel must equal the model`).toBe(model.cancelled());
		return { cancelled: true, refused: false, checked: !touched };
	}
	expect(out.reason).toBe('conflict');
	expect(h.text, `seed ${seed}: a refused cancel changes nothing`).toBe(before);
	expect(touched, `seed ${seed}: refused, but no other write touched the session's text`).toBe(true);
	return { cancelled: false, refused: true, checked: false };
}

describe('the edit session against the reference model', () => {
	it('every cancel equals the model, and refuses only when another write touched its text (2,000 seeds)', () => {
		let cancelled = 0;
		let refused = 0;
		let checked = 0;
		for (let seed = 1; seed <= 2000; seed++) {
			const r = fuzz(seed, 3 + (seed % 12));
			if (r.cancelled) cancelled++;
			if (r.refused) refused++;
			if (r.checked) checked++;
		}
		// Both arms must actually run, or the test proves nothing.
		expect(cancelled).toBeGreaterThan(200);
		expect(refused).toBeGreaterThan(200);
		expect(checked, 'untouched cancels compared against the model').toBeGreaterThan(200);
	});
});
