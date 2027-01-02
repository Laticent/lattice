// The deck doc kernel (deck-doc.ts) against the spike #3443 findings it rests on. Every random section is seeded,
// and the seed is printed (design §10 proof rules): rerun one with DECK_DOC_SEED=<seed>.

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { flat, heapHeld } from '../heap-held.test-helper';
import { adoptOutside, appliedApart, applyEdit, applyLineDiff, clientIdFor, compactDoc, DECK_TEXT, deckDoc, docText, encodeDoc, firstVersion, hasPending, headOf, holds, loadDoc, localSave, onlyOnce, partLines, playSteps, spliceTo, textAt } from './deck-doc';
import { bothTyped, diffOf, newPageId, stepsOf } from './text-steps';

const SEED = Number(process.env.DECK_DOC_SEED ?? 20261128) >>> 0;
console.log(`deck-doc.test seed ${SEED} (DECK_DOC_SEED to rerun)`);

/** mulberry32, the spike's generator. */
function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const deckText = (r: () => number, lines: number) =>
	Array.from({ length: lines }, (_, i) => (i % 12 === 0 ? `---\n\n# Slide ${i / 12 + 1}` : `- point ${i} ${Math.floor(r() * 1e9).toString(36)}`)).join('\n');
/** Reword, insert or delete lines; every reword and insert carries `<tag><k>`, so a test can find it again. */
const mutate = (r: () => number, text: string, n: number, tag: string, deletes = true) => {
	const L = text.split('\n');
	for (let k = 0; k < n; k++) {
		const x = Math.floor(r() * L.length);
		const kind = r();
		if (kind < 0.5) L[x] = `${L[x].replace(/ \S+$/, '')} ${tag}${k}`;
		else if (kind < 0.75 || !deletes) L.splice(x, 0, `- new ${tag}${k} ${Math.floor(r() * 1e6)}`);
		else if (L.length > 4) L.splice(x, 1);
	}
	return L.join('\n');
};
const markers = (text: string, tag: string) => text.match(new RegExp(`${tag}\\d+`, 'g')) ?? [];
const withText = (clientID: number, text: string) => {
	const d = deckDoc(clientID);
	d.getText(DECK_TEXT).insert(0, text);
	return d;
};
const clone = (doc: Y.Doc, clientID: number) => {
	const d = deckDoc(clientID);
	Y.applyUpdate(d, encodeDoc(doc));
	return d;
};

const lineDiff = (a: string, b: string) => diffOf(a.split('\n'), b.split('\n'));
/** The edits the line-by-line applyLineDiff made, one per changed line: [position, characters deleted, text inserted]. */
function perLineEdits(from: string, to: string): [number, number, string][] {
	const total = from.split('\n').length;
	const edits: [number, number, string][] = [];
	let pos = 0;
	let src = 0;
	for (const [op, line] of lineDiff(from, to)) {
		if (op === '+') {
			const text = src === total ? `\n${line}` : `${line}\n`;
			edits.push([pos, 0, text]);
			pos += text.length;
			continue;
		}
		const last = src++ === total - 1;
		if (op === '=') pos += line.length + (last ? 0 : 1);
		else if (last && pos > 0) edits.push([--pos, line.length + 1, '']); // the '\n' before the last line goes with it
		else edits.push([pos, line.length + (last ? 0 : 1), '']);
	}
	return edits;
}

/** The applyLineDiff the run-of-adds version replaced: the reference its bytes must match. */
function applyLineDiffByLine(ytext: Y.Text, from: string, to: string) {
	for (const [at, del, text] of perLineEdits(from, to)) {
		if (del) ytext.delete(at, del);
		if (text) ytext.insert(at, text);
	}
	spliceTo(ytext, to);
}

describe('a run of added lines goes in as one insert (2026-12-22)', () => {
	/** Apply from → to both ways on twin docs (same client, same history) and compare the bytes each wrote. */
	const both = (base: string, from: string, to: string) => {
		const make = () => {
			const d = deckDoc(41);
			if (base) localSave(d, '', base);
			if (from !== base) localSave(d, base, from);
			return d;
		};
		const a = make();
		const b = make();
		const sv = Y.encodeStateVector(a);
		a.transact(() => applyLineDiff(a.getText(DECK_TEXT), from, to));
		b.transact(() => applyLineDiffByLine(b.getText(DECK_TEXT), from, to));
		return { a, b, delta: [Y.encodeStateAsUpdate(a, sv), Y.encodeStateAsUpdate(b, sv)] };
	};
	it(`writes byte-identical first bases, so old and new devices still merge one genesis (seed ${SEED ^ 0x51})`, () => {
		const r = rng(SEED ^ 0x51);
		for (let k = 0; k < 60; k++) {
			const text = (r() < 0.2 ? '\n' : '') + deckText(r, 1 + Math.floor(r() * 400)) + (r() < 0.5 ? '\n' : '') + (r() < 0.1 ? '\n\n' : '');
			const { a, b } = both('', '', text);
			expect(docText(a)).toBe(text);
			expect(encodeDoc(a)).toEqual(encodeDoc(b));
		}
	});
	it(`writes byte-identical updates for edits, pastes and deletes on a deck with history (seed ${SEED ^ 0x52})`, () => {
		const r = rng(SEED ^ 0x52);
		for (let k = 0; k < 200; k++) {
			const base = deckText(r, 5 + Math.floor(r() * 60)) + (r() < 0.3 ? '\n' : '');
			const from = mutate(r, base, Math.floor(r() * 4), 'F');
			let to = mutate(r, from, 1 + Math.floor(r() * 8), 'T');
			if (r() < 0.3) {
				// A paste: a block of new lines in one place, the case the runs are for.
				const L = to.split('\n');
				L.splice(Math.floor(r() * (L.length + 1)), 0, ...deckText(r, 2 + Math.floor(r() * 30)).split('\n'));
				to = L.join('\n');
			}
			const { a, b, delta } = both(base, from, to);
			expect(docText(a)).toBe(to);
			expect(delta[0]).toEqual(delta[1]);
			expect(encodeDoc(a)).toEqual(encodeDoc(b));
		}
	});
});

describe('line diffs', () => {
	it(`apply exactly, and stay minimal (seed ${SEED ^ 0x1})`, () => {
		const r = rng(SEED ^ 0x1);
		for (let k = 0; k < 300; k++) {
			const a = deckText(r, 5 + Math.floor(r() * 40)) + (r() < 0.3 ? '\n' : '');
			const b = mutate(r, a, 1 + Math.floor(r() * 6), 'E');
			const d = withText(7, a);
			applyLineDiff(d.getText(DECK_TEXT), a, b);
			expect(docText(d)).toBe(b);
		}
		// One reworded line is one delete and one insert, not the deck.
		const ops = lineDiff('a\nb\nc', 'a\nB\nc');
		expect(ops.filter(([o]) => o !== '=')).toEqual([['-', 'b'], ['+', 'B']]);
	});
	it('refuses a text that is not at `from`', () => {
		expect(() => applyLineDiff(withText(1, 'x').getText(DECK_TEXT), 'y', 'z')).toThrow();
	});
});

describe('clientIdFor', () => {
	it('is stable, 30-bit and never 0', () => {
		expect(clientIdFor('tab:dev:0')).toBe(clientIdFor('tab:dev:0'));
		expect(clientIdFor('tab:dev:0')).not.toBe(clientIdFor('tab:dev:1'));
		for (const k of ['', 'a', 'tab:x:9']) {
			const id = clientIdFor(k);
			expect(id).toBeGreaterThan(0);
			expect(id).toBeLessThan(2 ** 30);
		}
	});
});

describe('localSave: three-way from a stale tab (finding 3)', () => {
	it(`never deletes newer text, and never loses the stale tab's own edits (seed ${SEED ^ 0x3})`, () => {
		const r = rng(SEED ^ 0x3);
		let newerLost = 0;
		let staleLost = 0;
		let naiveLost = 0;
		const trials = 300;
		for (let k = 0; k < trials; k++) {
			const loaded = deckText(r, 40);
			const live = withText(11, loaded);
			// Another tab saves first: its edits insert or reword (no deletes, so no true delete-vs-edit overlap).
			const newer = mutate(r, loaded, 3, `NEW${k}-`, false);
			const other = clone(live, 12);
			localSave(other, loaded, newer);
			Y.applyUpdate(live, encodeDoc(other));
			// This tab still shows `loaded`, edits it, and saves.
			const stale = mutate(r, loaded, 3, `OLD${k}-`, false);
			const control = clone(live, 13);
			applyLineDiff(control.getText(DECK_TEXT), docText(control), stale); // the naive save
			if (markers(newer, `NEW${k}-`).some((m) => !docText(control).includes(m))) naiveLost++;
			const { merged, delta } = localSave(live, loaded, stale);
			expect(delta).not.toBeNull();
			expect(merged).toBe(docText(live));
			if (markers(newer, `NEW${k}-`).some((m) => !merged.includes(m))) newerLost++;
			if (markers(stale, `OLD${k}-`).some((m) => !merged.includes(m))) staleLost++;
		}
		expect(naiveLost).toBeGreaterThan(trials / 2); // the control proves the test can fail
		expect(newerLost).toBe(0);
		expect(staleLost).toBe(0);
	});
	it('a save from an up-to-date tab is the plain diff, and a no-op makes no update', () => {
		const d = withText(5, 'a\nb');
		expect(localSave(d, 'a\nb', 'a\nb').delta).toBeNull();
		const res = localSave(d, 'a\nb', 'a\nc');
		expect(res.merged).toBe('a\nc');
		expect(res.delta).not.toBeNull();
	});
});

describe('loadDoc: an update on a rebuilt base (finding 2b-ii)', () => {
	it('sets the update aside instead of letting it sit silently in pendingStructs', () => {
		const original = withText(21, 'one\ntwo\nthree');
		const sv = Y.encodeStateVector(original);
		original.getText(DECK_TEXT).insert(0, 'zero\n');
		const update = Y.encodeStateAsUpdate(original, sv);
		// `.feybon/` rebuilt from deck.md: the same text with new history.
		const rebuilt = encodeDoc(withText(99, 'one\ntwo\nthree'));
		// The silent failure, shown: applying it raises nothing and changes nothing.
		const raw = deckDoc(5);
		Y.applyUpdate(raw, rebuilt);
		Y.applyUpdate(raw, update);
		expect(docText(raw)).toBe('one\ntwo\nthree');
		expect(hasPending(raw)).toBe(true);
		// The loader names it and returns a clean doc.
		const { doc, pending } = loadDoc(5, rebuilt, [{ name: 'u-1', bytes: update }]);
		expect(pending).toEqual(['u-1']);
		expect(hasPending(doc)).toBe(false);
		expect(docText(doc)).toBe('one\ntwo\nthree');
	});
	it('places an update listed before the one it depends on (path order is not causal order)', () => {
		const base = withText(1, 'a');
		const baseBytes = encodeDoc(base);
		const t = clone(base, 8);
		const u1 = localSave(t, 'a', 'a\nb').delta as Uint8Array;
		const u2 = localSave(t, 'a\nb', 'a\nb\nc').delta as Uint8Array;
		const { doc, pending } = loadDoc(9, baseBytes, [{ name: 'dev-10', bytes: u2 }, { name: 'dev-9', bytes: u1 }]);
		expect(pending).toEqual([]);
		expect(docText(doc)).toBe('a\nb\nc');
		expect(doc.clientID).toBe(9);
	});
	it('merges per-tab update files in any order, and a duplicate is a no-op', () => {
		const base = withText(1, 'a\nb\nc');
		const baseBytes = encodeDoc(base);
		const tabs = [2, 3, 4].map((id) => clone(base, id));
		const ups = tabs.map((t, i) => ({ name: `t${i}`, bytes: localSave(t, 'a\nb\nc', `a\nb\nc\nT${i}`).delta as Uint8Array }));
		const one = docText(loadDoc(9, baseBytes, ups).doc);
		const rev = docText(loadDoc(9, baseBytes, [...ups].reverse()).doc);
		const dup = docText(loadDoc(9, baseBytes, [...ups, ups[0]]).doc);
		expect(rev).toBe(one);
		expect(dup).toBe(one);
		for (const i of [0, 1, 2]) expect(one).toContain(`T${i}`);
	});
});

describe('adoptOutside: an outside edit on a fork at the chained base (findings 2c-i, 2c-ii, 2c-iii)', () => {
	const trials = 200;
	/** Two devices at one state; A then edits locally; both adopt the same outside revision; then they sync. */
	function trial(r: () => number, k: number, onFork: boolean) {
		const origin = withText(31, deckText(r, 30));
		const head = headOf(origin);
		const baseText = docText(origin);
		const outside = mutate(r, baseText, 3, `DRV${k}-`);
		const A = clone(origin, 41);
		const B = clone(origin, 42);
		const local = mutate(r, baseText, 3, `LOC${k}-`);
		localSave(A, baseText, local);
		const rev = `rev-${k}`;
		for (const d of [A, B]) {
			if (onFork) expect(adoptOutside(d, head, outside, rev)).not.toBeNull();
			else {
				// The design as first written: the diff straight onto the live doc as the synthetic client.
				const saved = d.clientID;
				d.clientID = clientIdFor(`outside:${rev}`);
				const cur = docText(d);
				d.transact(() => applyLineDiff(d.getText(DECK_TEXT), cur, bothTyped(baseText, cur, outside)));
				d.clientID = saved;
			}
		}
		Y.applyUpdate(A, encodeDoc(B));
		Y.applyUpdate(B, encodeDoc(A));
		const t = docText(A);
		return {
			diverged: t !== docText(B),
			dup: markers(outside, `DRV${k}-`).some((m) => t.split(m).length - 1 > 1),
			lostLocal: markers(local, `LOC${k}-`).some((m) => !t.includes(m)),
		};
	}
	it(`the live-doc control diverges, the fork never does (seed ${SEED ^ 0xc})`, () => {
		const r = rng(SEED ^ 0xc);
		const live = { diverged: 0, dup: 0, lostLocal: 0 };
		const fork = { diverged: 0, dup: 0, lostLocal: 0 };
		for (let k = 0; k < trials; k++) {
			for (const [onFork, tally] of [[false, live], [true, fork]] as const) {
				const res = trial(rng((SEED ^ 0xc) + k), k, onFork);
				for (const key of ['diverged', 'dup', 'lostLocal'] as const) if (res[key]) tally[key]++;
			}
			r();
		}
		expect(live.diverged).toBeGreaterThan(0); // the failing arm: 2c-ii reproduces
		expect(fork).toEqual({ diverged: 0, dup: 0, lostLocal: 0 });
	});
	it('adopting the same revision twice adds nothing, and a doc without the base returns null', () => {
		const origin = withText(31, 'a\nb\nc');
		const head = headOf(origin);
		const d = clone(origin, 50);
		adoptOutside(d, head, 'a\nB\nc', 'rev-1');
		const once = docText(d);
		const again = adoptOutside(d, head, 'a\nB\nc', 'rev-1');
		expect(again?.merged).toBe(once);
		expect(once).toBe('a\nB\nc');
		expect(textAt(d, head)).toBe('a\nb\nc');
		expect(adoptOutside(withText(77, 'other'), head, 'x', 'rev-2')).toBeNull();
	});
});

describe(`many tabs, random saves from stale bases (seed ${SEED ^ 0x7})`, () => {
	it('every tab converges on one text that holds every tab’s inserts', () => {
		const r = rng(SEED ^ 0x7);
		for (let round = 0; round < 40; round++) {
			const start = deckText(r, 24);
			const root = withText(1, start);
			const tabs = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, i) => ({ doc: clone(root, clientIdFor(`tab:dev:${i}`)), base: start, inserts: [] as string[] }));
			const outbox: Uint8Array[] = [];
			for (let step = 0; step < 30; step++) {
				const t = tabs[Math.floor(r() * tabs.length)];
				if (r() < 0.35 && outbox.length) {
					// Hear a random subset of the other tabs' updates, in a random order, then reload from the doc.
					for (const u of outbox.filter(() => r() < 0.6)) Y.applyUpdate(t.doc, u);
					t.base = docText(t.doc);
					continue;
				}
				const tag = `R${round}S${step}-`;
				// Inserts only: a reword replaces a line's tail, which may be a marker another save wrote.
				const lines = t.base.split('\n');
				for (let k = 0; k < 2; k++) lines.splice(Math.floor(r() * (lines.length + 1)), 0, `- new ${tag}${k}`);
				const next = lines.join('\n');
				t.inserts.push(...markers(next, tag));
				const { merged, delta } = localSave(t.doc, t.base, next);
				t.base = merged;
				if (delta) outbox.push(delta);
			}
			for (const t of tabs) for (const u of outbox) Y.applyUpdate(t.doc, u);
			const texts = tabs.map((t) => docText(t.doc));
			expect(new Set(texts).size).toBe(1);
			for (const t of tabs) for (const m of t.inserts) expect(texts[0]).toContain(m);
		}
	});
});

/** A compaction that must go through. */
const compacted = (...args: Parameters<typeof compactDoc>) => {
	const out = compactDoc(...args);
	if (!out) throw new Error('the merge would not load again');
	return out;
};

describe('loadDoc: files that need each other (#4696)', () => {
	const type = (doc: Y.Doc, text: string) => {
		const before = Y.encodeStateVector(doc);
		doc.getText(DECK_TEXT).insert(doc.getText(DECK_TEXT).length, text);
		return Y.encodeStateAsUpdate(doc, before);
	};
	/** Two tabs type in turn: `x` holds B's edit and A's last one, `y` A's first two. `x` needs `y` for A's second edit, and
	 *  `y` needs `x` for B's. */
	function knot() {
		const [a, b] = [deckDoc(2), deckDoc(3)];
		const a1 = type(a, 'one ');
		Y.applyUpdate(b, a1);
		const b1 = type(b, 'two ');
		Y.applyUpdate(a, b1);
		const a2 = type(a, 'three ');
		const a3 = type(a, 'four ');
		return { base: a1, a, files: [{ name: 'x', bytes: Y.mergeUpdates([b1, a3]) }, { name: 'y', bytes: Y.mergeUpdates([a1, a2]) }] };
	}
	const load = (files: { name: string; bytes: Uint8Array }[], base: Uint8Array | null = null) => {
		const { doc, pending } = loadDoc(7, base, files);
		return { text: docText(doc), pending: pending.sort(), client: doc.clientID };
	};

	it('places both, in either order, where applying them in turn leaves both waiting', () => {
		const { base, files } = knot();
		const turn = deckDoc(8);
		const all = [files[0], { name: 'first', bytes: base }, files[1]]; // no compaction yet, so no base file
		for (const u of all) Y.applyUpdate(turn, u.bytes);
		expect(hasPending(turn), 'the control: applied in turn').toBe(true);
		for (const list of [all, [...all].reverse()]) expect(load(list)).toEqual({ text: 'one two three four ', pending: [], client: 7 });
	});

	it('a missing file sets aside only what needs it', () => {
		const { base, a, files } = knot();
		type(a, 'missing ');
		const late = { name: 'late', bytes: type(a, 'late ') };
		const out = load([...files, late], base);
		expect(out).toMatchObject({ text: 'one two three four ', pending: ['late'] });
		expect(out.client, 'a set-aside file may hold clocks of this id').not.toBe(7);
		expect(load([files[0]], base)).toMatchObject({ text: 'one ', pending: ['x'] });
	});

	it('another history beside them is set aside, and what needs it too', () => {
		const { base, files } = knot();
		const other = deckDoc(9);
		type(other, 'gone ');
		const stray = { name: 'stray', bytes: type(other, 'stray ') };
		const after = clone(other, 10);
		const behind = { name: 'behind', bytes: type(after, 'behind ') };
		expect(load([stray, ...files, behind], base)).toMatchObject({ text: 'one two three four ', pending: ['behind', 'stray'] });
	});

	it('a damaged file fails the load, as it always did: nothing is built from half a deck', () => {
		const { base, files } = knot();
		expect(() => load([...files, { name: 'damaged', bytes: files[0].bytes.slice(0, 9) }], base)).toThrow();
	});

	it('compaction takes them all into one base that loads whole', () => {
		const { base, files } = knot();
		const all = [files[0], { name: 'first', bytes: base }, files[1]];
		const out = compacted([], all);
		expect(out.absorbed.sort()).toEqual(['first', 'x', 'y']);
		expect(load([], out.base).text).toBe('one two three four ');
		for (const u of all) expect(holds([out.base], u.bytes)).toBe(true);
	});

	it('compaction leaves two bases alone when the merge would lose the text of one (#4703)', () => {
		const [one, two] = [deckDoc(2), deckDoc(2)];
		const bases = [type(one, 'AAAA'), type(two, 'BBBB')];
		expect(compactDoc(bases, [])).toBeNull();
		expect(docText(loadDoc(1, compacted([bases[0], type(clone(one, 3), ' and B')], []).base, []).doc)).toBe('AAAA and B');
	});

	it('compaction frees one of two files that share a client’s clocks, and keeps the one whose text the base lacks (#4703)', () => {
		const root = deckDoc(20);
		const base = type(root, 'one two ');
		const at = (name: string, pos: number, text: string) => {
			const doc = clone(root, 2);
			const sv = Y.encodeStateVector(doc);
			doc.getText(DECK_TEXT).insert(pos, text);
			return { name, bytes: Y.encodeStateAsUpdate(doc, sv) };
		};
		const first = at('first', 0, 'AAAA');
		// Other text at the same clocks, then the same text typed in another place.
		for (const other of [at('other', 0, 'BBBB'), at('other', 4, 'AAAA')]) {
			const out = compacted([base], [first, other]);
			const lost = [first, other].filter((u) => !out.absorbed.includes(u.name));
			expect(lost, 'one of the two stays').toHaveLength(1);
			expect(holds([out.base], lost[0].bytes)).toBe(false);
			expect(compacted([out.base], lost).absorbed, 'and stays at the next compaction').toEqual([]);
		}
		expect(compacted([base], [first, { ...first, name: 'copy' }]).absorbed).toEqual(['first', 'copy']);
	});

	/** A deck deleted and made again: a tab writes as client 2 from clock 0 in both, and a file of the first life is back. */
	function twoLives() {
		const life = (genesis: number, text: string) => {
			const root = deckDoc(genesis);
			const base = type(root, text);
			return { base, a: clone(root, 2) };
		};
		const back = type(life(20, 'old ').a, 'gone ');
		const { base, a } = life(21, 'new ');
		const mine = type(a, 'from A ');
		const next = type(clone(a, 3), 'from B ');
		return { base, back: { name: 'back', bytes: back }, mine: { name: 'mine', bytes: mine }, next: { name: 'next', bytes: next } };
	}

	it('a file of the deck’s earlier life is set aside, and pushes out none of this life', () => {
		const { base, back, mine, next } = twoLives();
		for (const list of [[back, mine, next], [back, next, mine]]) expect(load(list, base)).toMatchObject({ text: 'new from A from B ', pending: ['back'] });
	});

	it('compaction names only what its base holds, so nothing else is deleted', () => {
		const { base, back, mine, next } = twoLives();
		for (const list of [[next, mine, back], [back, mine, next], [mine, next, back]]) {
			const out = compacted([base], list);
			for (const u of list) if (out.absorbed.includes(u.name)) expect(holds([out.base], u.bytes), u.name).toBe(true);
			expect(load([], out.base).pending).toEqual([]);
		}
	});

	it('compaction answers null when the merge would not open again, so nothing is written or deleted', () => {
		const at = (doc: Y.Doc, index: number, text: string) => {
			const before = Y.encodeStateVector(doc);
			doc.getText(DECK_TEXT).insert(index, text);
			return Y.encodeStateAsUpdate(doc, before);
		};
		const life = (genesis: number, text: string) => {
			const root = deckDoc(genesis);
			return { base: type(root, text), a: clone(root, 2), b: clone(root, 3) };
		};
		const back = at(life(20, 'b0').a, 1, 'xyz');
		const { base, a, b } = life(21, 'b1');
		const b1 = at(b, 2, 'xy');
		Y.applyUpdate(a, b1);
		const a1 = at(a, 4, 'x');
		const a2 = at(a, 3, 'xy');
		const list = [a2, a1, back, b1].map((bytes, i) => ({ name: `${i}`, bytes }));
		const merged = deckDoc(8);
		Y.applyUpdate(merged, Y.mergeUpdates([base, ...list.map((u) => u.bytes)]));
		expect(hasPending(merged), 'the control: the merge does not open').toBe(true);
		expect(compactDoc([base], list)).toBeNull();
	});
});

describe('compaction (§6.4): one lossless base, never a pending update', () => {
	/** A base and three update files: the deck's history as a device holds it. */
	function history() {
		const doc = deckDoc(clientIdFor('a'));
		localSave(doc, '', 'one\n');
		const base = encodeDoc(doc);
		const ups: { name: string; bytes: Uint8Array }[] = [];
		let text = 'one\n';
		for (const w of ['two', 'three', 'four']) {
			const sv = Y.encodeStateVector(doc);
			localSave(doc, text, `${text}${w}\n`);
			text = `${text}${w}\n`;
			ups.push({ name: `u-${w}`, bytes: Y.encodeStateAsUpdate(doc, sv) });
		}
		return { doc, base, ups, text };
	}

	it('merges every base and update into one base that holds each of them', () => {
		const { base, ups, text } = history();
		const out = compacted([base], ups);
		expect(out.absorbed).toEqual(['u-two', 'u-three', 'u-four']);
		expect(docText(loadDoc(1, out.base, []).doc)).toBe(text);
		for (const u of ups) expect(holds([out.base], u.bytes)).toBe(true);
		expect(holds([out.base], base)).toBe(true);
	});

	it('leaves out an update that would sit pending, so the base stays a whole document and the file is kept', () => {
		const { base, ups } = history();
		// Drop the middle update: the last one depends on it and cannot apply.
		const out = compacted([base], [ups[0], ups[2]]);
		expect(out.absorbed).toEqual(['u-two']);
		expect(() => loadDoc(1, out.base, [])).not.toThrow();
		expect(holds([out.base], ups[2].bytes)).toBe(false);
		expect(holds([out.base], ups[1].bytes)).toBe(false);
	});

	it('does not count an update as held when the bases lack it, or when there is no base', () => {
		const { base, ups } = history();
		expect(holds([base], ups[0].bytes)).toBe(false);
		expect(holds([], ups[0].bytes)).toBe(false);
	});
});

describe('what an open deck doc keeps in memory', () => {
	// `applyLineDiff` ends in `spliceTo` only for a trailing-line edge case, so each is measured on its own.
	it.each([
		['applyLineDiff', applyLineDiff],
		['spliceTo', (ytext: Y.Text, _from: string, to: string) => spliceTo(ytext, to)],
	] as const)('%s keeps the lines each save changed, not the deck each save came from', (_name, write) => {
		const lines = Array.from({ length: 20_000 }, (_, i) => `- point ${i}, which says something at length`);
		const d = withText(1, lines.join('\n'));
		const ytext = d.getText(DECK_TEXT);
		const before = heapHeld();
		for (let k = 0; k < 30; k++) {
			const from = ytext.toString();
			lines[k * 600] = `- point ${k}, which now says something else`;
			write(ytext, from, flat(lines.join('\n')));
		}
		expect(heapHeld() - before).toBeLessThan(10); // MB: 30 decks are 25 MB or more
		expect(ytext.toString()).toBe(lines.join('\n'));
	});
});

describe('appliedApart: two pages’ words on one empty line', () => {
	const start = (text: string) => {
		const d = deckDoc(7);
		localSave(d, '', text || '\n');
		if (!text) localSave(d, '\n', '');
		return d;
	};
	/** A page's edits from `on` to each of `texts`. */
	const page = (on: Y.Doc, by: number, ...texts: string[]) => {
		let from = docText(on);
		const steps = texts.flatMap((to) => {
			const made = stepsOf(from, to);
			from = to;
			return made;
		});
		return playSteps(on, headOf(on), [{ by: 3 * 2 ** 50 + by, steps }]) as Uint8Array;
	};
	const into = (on: Y.Doc, ...updates: Uint8Array[]) => {
		const d = clone(on, 99);
		for (const u of updates) appliedApart(d, u);
		return d;
	};
	/** Every order the updates can come in. */
	const orders = <T,>(x: readonly T[]): T[][] => (x.length < 2 ? [[...x]] : x.flatMap((it, i) => orders([...x.slice(0, i), ...x.slice(i + 1)]).map((rest) => [it, ...rest])));

	it.each([['an empty deck', ''], ['a deck whose last line is empty', '# A\n']])('on %s: each keeps its own line, in any order they come', (_what, text) => {
		const on = start(text);
		const typed = [page(on, 1001, `${text}one`), page(on, 1002, `${text}tw`, `${text}two`), page(on, 1003, `${text}three`)];
		const got = orders(typed).map((o) => docText(into(on, ...o)));
		expect(new Set(got).size).toBe(1);
		expect(got[0].slice(text.length).split('\n').sort()).toEqual(['one', 'three', 'two']);
	});
	it('a line that one page typed and the next one typed on, before, in and after its words: one line', () => {
		for (const next of ['Hello world', '# Hello', 'Hel-lo', 'Hell']) {
			const on = start('');
			const first = page(on, 1001, 'Hello');
			const seen = into(on, first);
			expect(docText(into(on, first, page(seen, 1002, next)))).toBe(next);
			expect(docText(into(on, page(seen, 1002, next)))).toBe(''); // it stands on letters that are not here yet
		}
	});
	it('what one page types on in its line after the break came: it lands on its own line', () => {
		const on = start('');
		const [one, two] = [page(on, 1001, 'one'), page(on, 1002, 'two')];
		const more = (by: number, first: Uint8Array, to: string) => page(into(on, first), by, to);
		const d = into(on, one, two, more(1003, one, 'one more'), more(1004, two, 'two more'));
		expect(docText(d).split('\n').sort()).toEqual(['one more', 'two more']);
	});
	it('a break a person took out does not come back with the same updates', () => {
		const on = start('');
		const updates = [page(on, 1001, 'one'), page(on, 1002, 'two')];
		const d = into(on, ...updates);
		const joined = docText(d).replaceAll('\n', ' ');
		localSave(d, docText(d), joined);
		for (const u of updates) appliedApart(d, u);
		expect(docText(d)).toBe(joined);
	});
	it('a deck with no line break in it, emptied, then typed in on two pages: each keeps its own line', () => {
		const on = start('old');
		localSave(on, 'old', '');
		expect(docText(into(on, page(on, 1001, 'one'), page(on, 1002, 'two'))).split('\n').sort()).toEqual(['one', 'two']);
	});
	it('two docs that took the same updates in another order, and then each other: one text, one break', () => {
		const on = start('');
		const [one, two] = [page(on, 1001, 'one'), page(on, 1002, 'two')];
		const [a, b] = [into(on, one, two), into(on, two, one)];
		appliedApart(a, encodeDoc(b));
		appliedApart(b, encodeDoc(a));
		expect(docText(a)).toBe(docText(b));
		expect(docText(a).split('\n').sort()).toEqual(['one', 'two']);
	});
});

it('playSteps on a screen that was behind the doc: the line it did not show stays, and what was typed and deleted there counts', () => {
	const doc = withText(1, 'a\nb\n');
	localSave(doc, 'a\nb\n', 'a\nunseen\nb\n');
	const view = stepsOf('a\nunseen\nb\n', 'a\nb\n');
	const play = () => playSteps(doc, headOf(doc), [{ by: 1001, steps: [...stepsOf('a\nb\n', 'a\nb\nmine\n'), ...stepsOf('a\nb\nmine\n', 'b\nmine\n')] }], view) as Uint8Array;
	expect(play()).toEqual(play());
	Y.applyUpdate(doc, play());
	expect(docText(doc)).toBe('unseen\nb\nmine\n');
});

describe('two pages’ saves of one deck, neither having seen the other', () => {
	const docOf = (text: string) => {
		const d = deckDoc(7);
		localSave(d, '', text);
		return d;
	};
	/** Seeds that once left pages apart, or ran two lines together. */
	const FOUND = [334, 392, 508, 677, 1289, 1475];
	const WORDS = ['', '', '- a', '- b', '# H', 'x'];
	const lines = (r: () => number) => Array.from({ length: Math.floor(r() * 5) }, () => WORDS[Math.floor(r() * WORDS.length)]);
	const changed = (r: () => number, text: string, tag: string) => {
		const L = text.split('\n');
		for (let k = 0; k < 1 + r() * 3; k++) {
			const x = Math.floor(r() * (L.length + 1));
			const q = r();
			if (q < 0.4) L.splice(x, 0, `${tag}${k}`);
			else if (q < 0.6) L.splice(x, 1);
			else if (x < L.length) L[x] += `${tag}${k}`;
		}
		return L.join('\n');
	};

	it('any two edits, in either order: one text, with every word of both in it once', () => {
		const r = rng(SEED + 40);
		for (let round = 0; round < 4_000; round++) {
			const on = docOf(lines(r).join('\n'));
			const was = docText(on);
			const [a, b] = [clone(on, 3 * 2 ** 50 + (round % 2)), clone(on, 3 * 2 ** 50 + 1 - (round % 2))];
			const texts = [changed(r, was, 'p'), changed(r, was, 'q')];
			for (const [i, d] of [a, b].entries()) {
				localSave(d, was, texts[i]);
				expect(docText(d)).toBe(texts[i]);
			}
			const [ua, ub] = [encodeDoc(a), encodeDoc(b)];
			appliedApart(a, ub);
			appliedApart(b, ua);
			appliedApart(a, encodeDoc(b)); // the breaks each put in
			appliedApart(b, encodeDoc(a));
			const what = JSON.stringify([was, ...texts, docText(a)]);
			expect(docText(b), what).toBe(docText(a));
			for (const w of texts.flatMap((x) => x.match(/[pq]\d/g) ?? [])) expect(docText(a).split(w), what).toHaveLength(2);
		}
	});
	it('two to four pages, edits and exchanges in any order: all end on one text, with no word in it twice', () => {
		const wrong: string[] = [];
		for (const seed of [...(process.env.DECK_DOC_PAGES_FROM ? [] : FOUND), ...Array.from({ length: Number(process.env.DECK_DOC_PAGES_N ?? 2_000) }, (_, i) => Number(process.env.DECK_DOC_PAGES_FROM ?? 0) + i)]) {
			const r = rng(seed);
			const on = docOf(lines(r).join('\n'));
			const pages = Array.from({ length: 2 + (seed % 3) }, () => clone(on, 3 * 2 ** 50 + Math.floor(r() * 2 ** 50)));
			const take = (i: number, j: number) => void appliedApart(pages[i], encodeDoc(pages[j]));
			for (let k = 0; k < 14; k++) {
				const i = Math.floor(r() * pages.length);
				if (r() < 0.55) {
					const was = docText(pages[i]);
					const next = changed(r, was, `${'pqrs'[i]}${k}_`);
					localSave(pages[i], was, next);
				} else take(i, (i + 1 + Math.floor(r() * (pages.length - 1))) % pages.length);
			}
			for (let pass = 0; pass < 4; pass++) for (const i of pages.keys()) for (const j of pages.keys()) if (i !== j) take(i, j);
			const texts = [...new Set(pages.map(docText))];
			const words = texts[0].match(/[pqrs]\d+_\d/g) ?? [];
			if (texts.length > 1 || new Set(words).size < words.length) wrong.push(`${seed}: ${JSON.stringify(texts)}`);
		}
		expect(wrong).toEqual([]);
	}, 120_000);
	it('a line put above one that changes stays above it, and one put below stays below', () => {
		const was = 'one\ntwo\nthree';
		for (const [mine, theirs, both] of [
			['one\ntwo!\nthree', 'one\nnew\ntwo\nthree', 'one\nnew\ntwo!\nthree'],
			['one\ntwo!\nthree', 'one\ntwo\nnew\nthree', 'one\ntwo!\nnew\nthree'],
			['one\ntwo\nthree!', 'one\ntwo\nnew\nthree', 'one\ntwo\nnew\nthree!'],
			['one\ntwo\nthree!', 'one\ntwo\nthree\nnew', 'one\ntwo\nthree!\nnew'],
		])
			for (const ids of [[11, 12], [12, 11]].map((x) => x.map((id) => 3 * 2 ** 50 + id))) {
				const on = docOf(was);
				const [a, b] = ids.map((id) => clone(on, id));
				localSave(a, was, mine);
				localSave(b, was, theirs);
				appliedApart(a, encodeDoc(b));
				expect(docText(a)).toBe(both);
				expect(bothTyped(was, theirs, mine)).toBe(both);
			}
	});
	describe('typed on a line that the other one took out', () => {
		const START = '# A\none two\nnext\nlast\n';
		const page = (of: Y.Doc) => clone(of, newPageId());
		/** The doc once one page has gone from START to `a`, the other to `b`, and each has what the other did. */
		const both = (a: string, b: string) => {
			const on = docOf(START);
			const [x, y] = [page(on), page(on)];
			localSave(x, START, a);
			localSave(y, START, b);
			const [ux, uy] = [encodeDoc(x), encodeDoc(y)];
			appliedApart(x, uy);
			appliedApart(y, ux);
			appliedApart(x, encodeDoc(y));
			appliedApart(y, encodeDoc(x));
			expect(docText(y)).toBe(docText(x));
			return x;
		};
		it.each([
			['its start', '# A\nnext\nlast\n', '# A\nXXone two\nnext\nlast\n', '# A\nXX\nnext\nlast\n'],
			['its end', '# A\nnext\nlast\n', '# A\none twoXX\nnext\nlast\n', '# A\nXX\nnext\nlast\n'],
			['two that went', '# A\nlast\n', '# A\none twoXX\nnextYY\nlast\n', '# A\nXX\nYY\nlast\n'],
			['the line after it', '# A\nnext\nlast\n', '# A\none two\nXXnext\nlast\n', '# A\nXXnext\nlast\n'],
			['the last one', '# A\none two\nnext\n', '# A\none two\nnext\nlastXX\n', '# A\none two\nnext\nXX'],
		])('at %s: it stands where that line was', (_, a, b, text) => {
			for (let i = 0; i < 20; i++) expect(docText(both(a, b))).toBe(text); // a page's id is random, and orders what two typed at one place
		});
		it('a person joins it to the next line: it stays joined on every page', () => {
			const one = both('# A\nnext\nlast\n', '# A\nXXone two\nnext\nlast\n');
			const two = page(one);
			localSave(two, docText(two), '# A\nXXnext\nlast\n');
			appliedApart(two, encodeDoc(one));
			appliedApart(one, encodeDoc(two));
			expect([docText(one), docText(two)]).toEqual(['# A\nXXnext\nlast\n', '# A\nXXnext\nlast\n']);
		});
	});
	it('a line that ran together before stays as it is when something else comes in', () => {
		const on = docOf('a\n');
		const [one, two] = [clone(on, 11), clone(on, 12)];
		localSave(one, 'a\n', 'a\none');
		localSave(two, 'a\n', 'a\ntwo');
		Y.applyUpdate(one, encodeDoc(two)); // as an older version did
		const joined = docText(one);
		expect(['a\nonetwo', 'a\ntwoone']).toContain(joined);
		const other = clone(one, 13);
		localSave(other, joined, `new\n${joined}`);
		appliedApart(one, encodeDoc(other));
		expect(docText(one)).toBe(`new\n${joined}`);
		expect(partLines(one, loadDoc(9, encodeDoc(one), []).joined)).toEqual([]);
	});
	it('a deck’s first version keeps the bytes every version of the code has written: two devices make the same letters', async () => {
		const sum = async (text: string) => Buffer.from(await crypto.subtle.digest('SHA-256', firstVersion('deck', { text, sha: 'sha' }, { text, sha: 'sha' }).slice())).toString('hex').slice(0, 16);
		expect(await Promise.all(['# A\n\none\n', '# A\n\none', 'x'].map(sum))).toEqual(['6ccb8a9ddd40ce81', '9f8a249fb7873899', 'e04a7246b7a43398']);
	});
	it('applyEdit refuses a text that is not the doc’s', () => {
		expect(() => applyEdit(docOf('a').getText(DECK_TEXT), 'b', 'c')).toThrow('not at `from`');
	});
});

describe('the same lines typed in two pages are there once (onlyOnce)', () => {
	const TEXT = '# A\n- two\n';
	const base = withText(1, TEXT);
	/** Page `id`, which has `docs`, puts `add` in front of `before`: its doc, and its update alone. */
	const page = (id: number, docs: Y.Doc[], ...adds: [add: string, before: string][]) => {
		const d = deckDoc(id);
		for (const other of docs) Y.applyUpdate(d, encodeDoc(other));
		const had = Y.encodeStateVector(d);
		for (const [add, before] of adds) d.getText(DECK_TEXT).insert(docText(d).lastIndexOf(before), add);
		return { d, typed: Y.encodeStateAsUpdate(d, had) };
	};
	/** Two pages typed `- one`, and the one further down went. Then a page that had only page `on` typed `- new` in front of `before`, and
	 *  one that had only the other typed the same. */
	const newOn = (on: 2 | 3, before: string) => {
		const pages = [2, 3].map((id) => page(id, [base], ['- one\n', '- two']).d);
		const both = page(4, pages).d;
		both.getText(DECK_TEXT).delete(docText(both).lastIndexOf('- one'), 6);
		const first = page(5, [pages[on - 2]], ['- new\n', before]);
		const last = page(6, [pages[3 - on]], ['- new\n', before]);
		for (const u of [encodeDoc(first.d), last.typed]) Y.applyUpdate(both, u);
		expect(docText(both).split('- new')).toHaveLength(3);
		onlyOnce(both, last.typed);
		return docText(both);
	};
	it.each([2, 3] as const)('a line behind a copy that went, and the same one behind the copy that stayed, page %i first', (on) => {
		expect(newOn(on, '- two')).toBe('# A\n- one\n- new\n- two\n');
	});
	// Not when the page with the copy that stayed takes the other's in: the line is there twice then (#4693: none in 2,000 random runs).
	it('a line in front of a copy that went, and the same one in front of the copy that stayed', () => {
		expect(newOn(2, '- one')).toBe('# A\n- new\n- one\n- two\n');
	});
	it('three lines, one of them typed in another page and one in a third', () => {
		const first = page(2, [base], ['- one\n', '- two']).d;
		const third = page(4, [base], ['- one\n- next\n', '- two']);
		const both = page(9, [first, third.d]).d;
		onlyOnce(both, third.typed);
		// Its id is between theirs, so it goes between the line of one and the line of the other.
		const last = page(3, [base], ['- one\n- next\n', '- two'], ['- new\n', '- one']);
		Y.applyUpdate(both, last.typed);
		onlyOnce(both, last.typed);
		expect(docText(both)).toBe('# A\n- new\n- one\n- next\n- two\n');
	});
	it('two lines, the second in front of the first', () => {
		const add: [string, string][] = [['- one\n', '- two'], ['- new\n', '- one']];
		const { d } = page(2, [base], ...add);
		const last = page(3, [base], ...add);
		Y.applyUpdate(d, last.typed);
		onlyOnce(d, last.typed);
		expect(docText(d)).toBe('# A\n- new\n- one\n- two\n');
	});
	it('words in a line, where the other page has typed on', () => {
		const { d } = page(2, [base], ['next ', 'two']);
		const last = page(3, [base], ['next word ', 'two']);
		Y.applyUpdate(d, last.typed);
		onlyOnce(d, last.typed);
		expect(docText(d)).toBe('# A\n- next word two\n');
	});
});
