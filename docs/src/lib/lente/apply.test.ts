// `doc.apply` on a host that is not Lattice (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5, §6; the state
// machine note §8.2): the COURSE host of ./doc.test.ts, cut down, with a writer. Nothing here imports Lattice. Lattice's
// own writer is held by test/unit/core/lente-host-apply.test.js, on the spine fixtures.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type DocEdit, type DocWriter, lensRegistryUnchanged, type Op } from './apply.js';
import { type Applied, applyOps, type Doc, type DocAdapter, normalizeUnit, openDoc, pages, type UnitSpan } from './doc.js';
import { parseLensRegistry } from './registry.js';
import type { LensTagCarrier } from './tags.js';

// Lessons are separated by a line `====`; the settings sit between `+++` fences at the top. A lesson is hidden by a line
// `HIDDEN`. The writer keeps every lesson's own bytes and every separator; a new lesson is written between `\n====\n`.
const SEP = /^====[ \t]*(?:\n|$)/gm;
const FENCE = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n/;

function cut(text: string): UnitSpan[] {
	const fm = FENCE.exec(text);
	const body = fm ? fm[0].length : 0;
	const out: UnitSpan[] = [];
	let at = body;
	const push = (a: number, b: number) => {
		const s = text.slice(a, b);
		const lead = s.length - s.trimStart().length;
		if (lead === s.length && a === body && b === text.length) return;
		const parts = [lead];
		const re = /^## /gm;
		for (let m = re.exec(s); m; m = re.exec(s)) if (m.index > lead) parts.push(m.index);
		out.push({ from: a, start: a + lead, end: b, parts });
	};
	SEP.lastIndex = body;
	for (let m = SEP.exec(text); m; m = SEP.exec(text)) {
		push(at, m.index);
		at = m.index + m[0].length;
	}
	push(at, text.length);
	return out;
}

/** A lesson's own content: its text with leading and trailing blank lines dropped (the one normalization's edges). */
const content = (s: string) => s.replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '');

function courseEdit(prev: { text: string; units: readonly UnitSpan[] }): DocEdit {
	const head = prev.text.slice(0, FENCE.exec(prev.text)?.[0].length ?? 0);
	// Each slot is a lesson's raw text; a slot an op wrote is held as content and padded when written.
	const slots: { raw: string }[] = prev.units.map((u) => ({ raw: prev.text.slice(u.from, u.end) }));
	return {
		insert: (at, body) => slots.splice(at, 0, { raw: content(body) }),
		copy: (from, at) => slots.splice(at, 0, { raw: content(slots[from].raw) }),
		remove: (at) => slots.splice(at, 1),
		move: (from, to) => slots.splice(to, 0, ...slots.splice(from, 1)),
		replace: (at, body) => slots.splice(at, 1, { raw: content(body) }),
		// Every lesson but the last ends its line before the separator.
		text: () => head + slots.map((s, k) => (k < slots.length - 1 && !s.raw.endsWith('\n') ? `${s.raw}\n` : s.raw)).join('====\n'),
	};
}
const courseWriter: DocWriter<null> = {
	edit: courseEdit,
	hidden: (t) => /^HIDDEN$/m.test(t),
	setHidden: (t, h) => (h ? `HIDDEN\n${content(t)}` : content(t).replace(/^HIDDEN\n?/m, '')),
};
const lensLine: LensTagCarrier = { read: (src) => /^lens:[ \t]*(.*)$/m.exec(src)?.[1].trim() ?? null, write: (src) => src };

const course = (writer: DocWriter<null> | null = courseWriter): DocAdapter<null> => ({
	kinds: { group: 'module', unit: 'lesson', part: 'section', piece: 'exercise' },
	source: {
		open: (text) => ({ state: null, units: cut(text) }),
		update: (_prev, text) => ({ state: null, kind: 'rebuild', units: cut(text) }),
		frontMatter: (_s, text) => FENCE.exec(text)?.[1] ?? '',
		bodyStart: () => 0,
	},
	rules: { tags: lensLine },
	...(writer ? { writer } : {}),
});

const lessons = (...xs: string[]) => xs.join('\n====\n');
const texts = (d: Doc) => d.units.map((_, i) => normalizeUnit(d.unitText(i)));
const ids = (d: Doc) => d.units.map((u) => u.id);
const open = (text: string, w?: DocWriter<null>) => openDoc(course(w), text);
function applied<S>(r: Applied<S> | { ok: false; code: string; reason: string }): Applied<S> {
	if (!r.ok) throw new Error(`refused ${r.code}: ${r.reason}`);
	return r;
}

describe('apply: each op, ids carried by construction', () => {
	const d = open(lessons('A', 'B', 'C'));
	const [a, b, c] = ids(d);

	it('replace keeps the target id and changes only its text', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.replace', target: { slide: b }, body: 'B2' }]));
		expect(texts(r.doc)).toEqual(['A', 'B2', 'C']);
		expect(ids(r.doc)).toEqual([a, b, c]);
		expect(r.change.slides).toEqual({ added: [], removed: [], moved: [], edited: [b] });
		expect(r.receipts[0]).toMatchObject({ op: 0, kind: 'slide.replace', outcome: 'applied', target: { slide: b, number: 2 }, after: { slide: b, number: 2 } });
		expect(r.receipts[0].after?.fingerprint).not.toBe(r.receipts[0].target?.fingerprint);
	});
	it('insert mints a new id where it lands; `after: null` is first', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.insert', after: null, body: 'Z' }, { kind: 'slide.insert', after: { slide: b }, body: 'Y' }]));
		expect(texts(r.doc)).toEqual(['Z', 'A', 'B', 'Y', 'C']);
		const made = r.receipts.map((x) => x.made?.slide);
		expect(ids(r.doc)).toEqual([made[0], a, b, made[1], c]);
		expect(new Set([...ids(d), ...made]).size).toBe(5);
		expect(r.change.slides.added).toEqual(made);
	});
	it('delete removes the unit and its id; the change lands a reader on the unit after', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.delete', target: { slide: b } }]));
		expect(texts(r.doc)).toEqual(['A', 'C']);
		expect(ids(r.doc)).toEqual([a, c]);
		expect(r.change.slides.removed).toEqual([b]);
		expect(r.change.land).toBe(c);
	});
	it('move keeps every id and reports only the unit that moved', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.move', target: { slide: c }, after: null }]));
		expect(texts(r.doc)).toEqual(['C', 'A', 'B']);
		expect(ids(r.doc)).toEqual([c, a, b]);
		expect(r.change.slides.moved).toEqual([c]);
	});
	it('copy lands right after its source by default, with a new id', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.copy', target: { slide: a } }]));
		expect(texts(r.doc)).toEqual(['A', 'A', 'B', 'C']);
		expect(r.doc.units[0].id).toBe(a);
		expect(r.doc.units[1].id).toBe(r.receipts[0].made?.slide);
		expect(r.doc.units[1].id).not.toBe(a);
	});
	it('hide and show go through the host and keep the id', () => {
		const h = applied(applyOps(d, [{ kind: 'slide.hide', target: { slide: a } }]));
		expect(texts(h.doc)[0]).toBe('HIDDEN\nA');
		expect(h.doc.units[0].id).toBe(a);
		const s = applied(applyOps(h.doc, [{ kind: 'slide.show', target: { slide: a } }]));
		expect(texts(s.doc)).toEqual(texts(d));
	});
	it('the result is a Doc on the same line: typing continues from it with the ids it carried', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.move', target: { slide: a }, after: { slide: c } }]));
		const t = r.doc.type(r.doc.text.replace('B', 'Bee'));
		expect(ids(t.doc)).toEqual([b, c, a]);
	});
});

describe('apply: resolution once, against the base (spine §3, fork 4)', () => {
	const d = open(lessons('A', 'B', 'C', 'D'));
	it('[insert first, replace number 3] replaces the slide the caller read as 3', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.insert', after: null, body: 'Z' }, { kind: 'slide.replace', target: { number: 3 }, body: 'C2' }], { base: d.revision }));
		expect(texts(r.doc)).toEqual(['Z', 'A', 'B', 'C2', 'D']);
	});
	it('[delete slide 2, edit slide 3] edits the old slide 3', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.delete', target: { number: 2 } }, { kind: 'slide.replace', target: { number: 3 }, body: 'C2' }], { base: d.revision }));
		expect(texts(r.doc)).toEqual(['A', 'C2', 'D']);
	});
	it('a number or a fingerprint needs the base; an id does not', () => {
		const r = applyOps(d, [{ kind: 'slide.delete', target: { number: 2 } }]);
		expect(r).toMatchObject({ ok: false, code: 'INVALID' });
		expect(applied(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[1].id } }])).doc.units).toHaveLength(3);
	});
	it('a base that is not the deck is STALE, even with ids', () => {
		const r = applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[1].id } }], { base: '0'.repeat(32) });
		expect(r).toMatchObject({ ok: false, code: 'STALE', revision: d.revision });
	});
	it('NOT_FOUND: a number past the end, an id from another session, an id an earlier op deleted', () => {
		expect(applyOps(d, [{ kind: 'slide.delete', target: { number: 5 } }], { base: d.revision })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
		expect(applyOps(d, [{ kind: 'slide.delete', target: { number: 0 } }], { base: d.revision })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
		expect(applyOps(d, [{ kind: 'slide.delete', target: { slide: 's1~zzzzzzz' } }])).toMatchObject({ ok: false, code: 'NOT_FOUND' });
		const b = d.units[1].id;
		const r = applyOps(d, [{ kind: 'slide.delete', target: { slide: b } }, { kind: 'slide.replace', target: { slide: b }, body: 'X' }]);
		expect(r).toMatchObject({ ok: false, code: 'NOT_FOUND' });
		if (!r.ok) expect(r.receipts.map((x) => [x.outcome, x.code, x.blocked_by])).toEqual([['refused', undefined, 1], ['refused', 'NOT_FOUND', undefined]]);
	});
});

describe('apply: F6, two byte-identical units', () => {
	const d = open(lessons('Intro', 'Same', 'Same', 'End'));
	const fp = d.fingerprint(1);
	it('a fingerprint with no ordinal is AMBIGUOUS, naming both places', () => {
		const r = applyOps(d, [{ kind: 'slide.delete', target: { fingerprint: fp } }], { base: d.revision });
		expect(r).toMatchObject({ ok: false, code: 'AMBIGUOUS' });
		if (!r.ok) expect(r.reason).toContain('2, 3');
	});
	it('the ordinal picks one; an ordinal past the copies is NOT_FOUND', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.replace', target: { fingerprint: fp, ordinal: 1 }, body: 'Other' }], { base: d.revision }));
		expect(texts(r.doc)).toEqual(['Intro', 'Same', 'Other', 'End']);
		expect(r.doc.units[2].id).toBe(d.units[2].id);
		expect(applyOps(d, [{ kind: 'slide.delete', target: { fingerprint: fp, ordinal: 2 } }], { base: d.revision })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
	});
	it('a copy placed before its source gets a new id; the source keeps its own', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.copy', target: { slide: d.units[1].id }, after: null }]));
		expect(r.doc.units[0].id).not.toBe(d.units[1].id);
		expect(r.doc.units[2].id).toBe(d.units[1].id);
		expect(r.doc.units[3].id).toBe(d.units[2].id);
	});
	it('moving one of two identical units keeps each id', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.move', target: { slide: d.units[2].id }, after: null }]));
		expect(ids(r.doc)).toEqual([d.units[2].id, d.units[0].id, d.units[1].id, d.units[3].id]);
	});
});

describe('apply: exact or refused, atomic', () => {
	const d = open(lessons('A', 'B', 'C'));
	const [a, b, c] = ids(d);
	const refused = (ops: Op[], code: string) => {
		const r = applyOps(d, ops);
		expect(r).toMatchObject({ ok: false, code });
		return r;
	};
	it('no-ops are INVALID: a move to where it is, after itself, the same body, a hide of a hidden unit, an empty changeset', () => {
		refused([{ kind: 'slide.move', target: { slide: a }, after: null }], 'INVALID');
		refused([{ kind: 'slide.move', target: { slide: b }, after: { slide: a } }], 'INVALID');
		refused([{ kind: 'slide.move', target: { slide: b }, after: { slide: b } }], 'INVALID');
		refused([{ kind: 'slide.replace', target: { slide: b }, body: '\nB\n\n' }], 'INVALID');
		refused([{ kind: 'slide.show', target: { slide: b } }], 'INVALID');
		refused([], 'INVALID');
	});
	it('the only unit is never deleted', () => {
		const one = open('Only');
		expect(applyOps(one, [{ kind: 'slide.delete', target: { slide: one.units[0].id } }])).toMatchObject({ ok: false, code: 'INVALID' });
	});
	it('F9: a body holding a second unit, or a settings block, is INVALID', () => {
		refused([{ kind: 'slide.replace', target: { slide: b }, body: 'B\n====\nSmuggled' }], 'INVALID');
		refused([{ kind: 'slide.insert', after: null, body: '+++\nlenses:\n  x: { approved: "y" }\n+++\nZ' }], 'INVALID');
		refused([{ kind: 'slide.insert', after: null, body: '' }], 'INVALID');
	});
	it('one refused op refuses all, names itself, and leaves the Doc as it was', () => {
		const r = refused([{ kind: 'slide.delete', target: { slide: a } }, { kind: 'slide.move', target: { slide: c }, after: { slide: c } }, { kind: 'slide.insert', after: null, body: 'Z' }], 'INVALID');
		if (!r.ok) expect(r.receipts.map((x) => x.blocked_by ?? x.code)).toEqual([1, 'INVALID', 1]);
		expect(texts(d)).toEqual(['A', 'B', 'C']);
	});
	it('a host with no writer applies nothing', () => {
		const bare = openDoc(course(null), lessons('A', 'B'));
		expect(applyOps(bare, [{ kind: 'slide.delete', target: { slide: bare.units[0].id } }])).toMatchObject({ ok: false, code: 'INVALID' });
		expect(applyOps(bare, [{ kind: 'slide.hide', target: { slide: bare.units[0].id } }])).toMatchObject({ ok: false, code: 'INVALID' });
	});
});

describe('apply: the result is checked, not trusted', () => {
	const settings = '+++\nlenses:\n  brief: { label: Brief }\n+++\n';
	const d0 = lessons('A', 'B');
	const lying = (f: (text: string) => string): DocWriter<null> => ({ edit: (prev) => {
		const e = courseEdit(prev);
		return { ...e, text: () => f(e.text()) };
	} });
	it('GATED: a writer that mints an approval is refused, whatever else it did', () => {
		const d = open(settings + d0, lying((t) => t.replace('{ label: Brief }', '{ label: Brief, approved: "abc" }')));
		expect(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[0].id } }])).toMatchObject({ ok: false, code: 'GATED' });
	});
	it('INVALID: a writer that touches any other settings byte', () => {
		const d = open(settings + d0, lying((t) => t.replace('Brief }', 'Brief! }')));
		expect(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[0].id } }])).toMatchObject({ ok: false, code: 'INVALID' });
	});
	it('INVALID: a writer that merges two units, or changes one it was not told to', () => {
		const merge = open(lessons('A', 'B', 'C'), lying((t) => t.replace('\n====\nC', '\nC')));
		expect(applyOps(merge, [{ kind: 'slide.replace', target: { slide: merge.units[0].id }, body: 'A2' }])).toMatchObject({ ok: false, code: 'INVALID' });
		const edit = open(lessons('A', 'B', 'C'), lying((t) => t.replace('C', 'C!')));
		expect(applyOps(edit, [{ kind: 'slide.replace', target: { slide: edit.units[0].id }, body: 'A2' }])).toMatchObject({ ok: false, code: 'INVALID' });
	});
	it('the failing arm: the same changesets land through the honest writer', () => {
		const d = open(settings + lessons('A', 'B', 'C'));
		expect(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[0].id } }]).ok).toBe(true);
		expect(applyOps(d, [{ kind: 'slide.replace', target: { slide: d.units[0].id }, body: 'A2' }]).ok).toBe(true);
	});
});

describe('apply: F10, anchors follow their unit', () => {
	const d = open(lessons('A', 'B', 'C', 'D'));
	it('a mark on unit 3, then a move of unit 3 to the front: the mark keeps its unit, and the receipt says it moved', () => {
		const third = d.units[2].id;
		const r = applied(applyOps(d, [{ kind: 'slide.move', target: { slide: third }, after: null }], { anchors: [third, d.units[3].id] }));
		expect(r.anchors).toEqual([third, d.units[3].id]);
		expect(r.doc.indexOf(third)).toBe(0);
		expect(r.receipts[0].comments).toEqual({ moved: 1, orphaned: 0 });
	});
	it('a delete orphans the marks on its unit, and moves the ones after it', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[1].id } }], { anchors: [d.units[0].id, d.units[1].id, d.units[1].id, d.units[3].id] }));
		expect(r.anchors).toEqual([d.units[0].id, null, null, d.units[3].id]);
		expect(r.receipts[0].comments).toEqual({ moved: 1, orphaned: 2 });
	});
	it('no anchors, no comment counts', () => {
		const r = applied(applyOps(d, [{ kind: 'slide.delete', target: { slide: d.units[1].id } }]));
		expect(r.anchors).toBeUndefined();
		expect(r.receipts[0].comments).toBeUndefined();
	});
});

describe('apply: properties', () => {
	const unit = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,8}$/);
	const deck = fc.array(unit, { minLength: 2, maxLength: 8 });
	it('an op then its inverse gives the deck back: every unit text, and every id an op did not mint', () => {
		fc.assert(
			fc.property(deck, fc.nat(), fc.nat(), fc.constantFrom('move', 'replace', 'hide', 'insert', 'delete'), unit, (xs, i0, j0, kind, body) => {
				const d = open(lessons(...xs));
				const i = i0 % xs.length;
				const j = j0 % xs.length;
				const id = d.units[i].id;
				let fwd: Op;
				if (kind === 'move') fwd = { kind: 'slide.move', target: { slide: id }, after: j === i ? null : { slide: d.units[j].id } };
				else if (kind === 'replace') fwd = { kind: 'slide.replace', target: { slide: id }, body: `${body}!` };
				else if (kind === 'hide') fwd = { kind: 'slide.hide', target: { slide: id } };
				else if (kind === 'insert') fwd = { kind: 'slide.insert', after: { slide: id }, body };
				else fwd = { kind: 'slide.delete', target: { slide: id } };
				const r = applyOps(d, [fwd]);
				if (!r.ok) return r.code === 'INVALID'; // a no-op move: refused, never clamped
				let back: Op;
				if (kind === 'move') back = { kind: 'slide.move', target: { slide: id }, after: i === 0 ? null : { slide: d.units[i - 1].id } };
				else if (kind === 'replace') back = { kind: 'slide.replace', target: { slide: id }, body: d.unitText(i) };
				else if (kind === 'hide') back = { kind: 'slide.show', target: { slide: id } };
				else if (kind === 'insert') back = { kind: 'slide.delete', target: { slide: r.receipts[0].made?.slide as string } };
				else back = { kind: 'slide.insert', after: i === 0 ? null : { slide: d.units[i - 1].id }, body: d.unitText(i) };
				const z = applied(applyOps(r.doc, [back]));
				expect(texts(z.doc)).toEqual(texts(d));
				const keep = kind === 'delete' ? ids(d).filter((x) => x !== id) : ids(d);
				expect(ids(z.doc).filter((x) => keep.includes(x))).toEqual(keep);
				if (kind !== 'delete') expect(ids(z.doc)).toEqual(ids(d));
				return true;
			}),
			{ numRuns: 300 },
		);
	});
	it('a refused changeset leaves the Doc unchanged and lands nothing', () => {
		fc.assert(
			fc.property(deck, fc.nat(), unit, (xs, i0, body) => {
				const d = open(lessons(...xs));
				const text = d.text;
				const i = i0 % xs.length;
				// `!` is in no unit's text, so the replace is never a no-op and op 1 is the one that fails.
				const r = applyOps(d, [{ kind: 'slide.replace', target: { slide: d.units[i].id }, body: `${body}!` }, { kind: 'slide.insert', after: null, body: `${body}\n====\nX` }]);
				return !r.ok && r.code === 'INVALID' && d.text === text && r.receipts[0].blocked_by === 1;
			}),
		);
	});
});

describe('lensRegistryUnchanged: the gate reads the registry as the reader does', () => {
	const fm = (entry: string) => `title: T\nlenses:\n  brief: ${entry}\n`;
	const reg = (entry: string) => parseLensRegistry(fm(entry));
	const base = reg('{ label: Brief }');
	it('refuses every spelling the reader takes as an approval', () => {
		for (const e of ['{ label: Brief, approved: abc }', '{ label: Brief, approved: "abc" }', "{ label: Brief, approved: 'abc' }", '{ label: Brief,approved:abc }', '{ approved :  abc , label: Brief }']) {
			expect(reg(e).lenses[1].approved, e).toBe('abc');
			expect(lensRegistryUnchanged(base, reg(e)), e).toBe(false);
		}
	});
	it('refuses a changed approval, allows a dropped one and an unchanged one', () => {
		const ok = reg('{ label: Brief, approved: abc }');
		expect(lensRegistryUnchanged(ok, reg('{ label: Brief, approved: abd }'))).toBe(false);
		expect(lensRegistryUnchanged(ok, base)).toBe(true);
		expect(lensRegistryUnchanged(ok, reg('{ label: Other, approved: abc }'))).toBe(true);
	});
	it('a spelling the reader does not take as an approval approves nothing, so it passes', () => {
		for (const e of ['{ label: Brief, "approved": abc }', '{ label: Brief }\n    approved: abc']) {
			expect(reg(e).lenses[1].approved, e).toBeUndefined();
			expect(lensRegistryUnchanged(base, reg(e)), e).toBe(true);
		}
	});
});

describe('pages: the source-side view (spine §7)', () => {
	const paged = (text: string, rules: Partial<{ hidden: (t: string) => boolean }> = {}, renders?: (i: number) => boolean) =>
		openDoc({ ...course(), rules: { tags: lensLine, ...rules }, source: { ...course().source, ...(renders ? { renders: (_s: null, i: number) => renders(i) } : {}) } }, text);
	it('one page per unit with no rules: the written view and the pages view agree', () => {
		const d = paged(lessons('A', 'B', 'C'));
		expect(pages(d).map((p) => [p.number, p.slide])).toEqual(d.units.map((u, i) => [i + 1, u.id]));
	});
	it('a hidden unit takes no page and keeps its place in the written view; numbers run on with no gap', () => {
		const d = paged(lessons('A', 'HIDDEN\nB', 'C'), { hidden: (t) => /^HIDDEN$/m.test(t) });
		expect(d.units).toHaveLength(3);
		expect(pages(d).map((p) => [p.slide, p.number])).toEqual([[d.units[0].id, 1], [d.units[2].id, 2]]);
		expect(d.hidden(1)).toBe(true);
	});
	it('a unit the source says renders nothing takes no page', () => {
		const d = paged(lessons('defs only', 'A', 'B'), {}, (i) => i !== 0);
		expect(pages(d).map((p) => p.slide)).toEqual([d.units[1].id, d.units[2].id]);
	});
	it('pieces split a unit at the size the caller renders; parts each take a page', () => {
		const text = lessons('A', 'Two\n## second part', 'PANES');
		const d = paged(text);
		expect(d.units[1].parts).toHaveLength(2);
		const ps = pages(d, { pieces: (t) => (t.includes('PANES') ? 2 : 1) });
		expect(ps.map((p) => [p.part, p.piece])).toEqual([[0, 0], [0, 0], [1, 0], [0, 0], [0, 1]]);
		expect(ps.at(-1)?.number).toBe(5);
	});
	it('a lens takes its members only; an unknown lens has no pages', () => {
		const d = paged(`+++\nlenses:\n  brief: { label: Brief, base: none }\n+++\n${lessons('lens: brief\nA', 'B', 'lens: brief\nC')}`);
		expect(pages(d, { lens: 'brief' }).map((p) => p.slide)).toEqual([d.units[0].id, d.units[2].id]);
		expect(pages(d, { lens: 'nope' })).toEqual([]);
	});
});
