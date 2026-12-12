// The Doc on a host that is not Lattice (engineering/decisions/2026-12-11-lente-deck-state-machine.md §8.2): a COURSE.
// A module is a group, a lesson a unit, a lesson's `##` sections its parts, an exercise a piece. Nothing here imports
// Lattice: the adapter below is the whole host, which is the proof that the core is general. Lattice's own adapter is
// held by docs/src/lib/deck-outline/deck-outline.test.ts and test/unit/lente-host.test.js.

import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { type Doc, type DocAdapter, type DocUnit, type EditSpan, openDoc, type UnitSpan } from './doc.js';
import { type LensTagCarrier, setLensTagCarrier } from './tags.js';

// ── The course host ─────────────────────────────────────────────────────────────
// Lessons are separated by a line `====`. A lesson whose first line is `MODULE: …` opens a module. A line starting `## `
// after the lesson's first content line starts a new section (a part). A lesson's lens tag is a `lens: …` line. The
// course's settings sit between `+++` fences at the top, where the `lenses:` block lives.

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
		const parts = [lead];
		const re = /^## /gm;
		for (let m = re.exec(s); m; m = re.exec(s)) if (m.index > lead) parts.push(m.index);
		out.push({ from: a, start: a + lead, end: b, parts, opens: /^\s*MODULE:/.test(s) });
	};
	SEP.lastIndex = body;
	for (let m = SEP.exec(text); m; m = SEP.exec(text)) {
		push(at, m.index);
		at = m.index + m[0].length;
	}
	push(at, text.length);
	return out;
}

/** A splice from a whole re-cut: the units the two cuts share at each end stand; the rest is the region. */
function splice(prev: { text: string; units: readonly UnitSpan[] }, text: string, span: EditSpan) {
	const units = cut(text);
	const delta = span.toB - span.toA;
	let lo = 0;
	while (lo < units.length && lo < prev.units.length && prev.units[lo].end < span.from && units[lo].from === prev.units[lo].from && units[lo].end === prev.units[lo].end) lo++;
	let k = 0;
	while (
		k < units.length - lo &&
		k < prev.units.length - lo &&
		prev.units[prev.units.length - 1 - k].from > span.toA &&
		units[units.length - 1 - k].from === prev.units[prev.units.length - 1 - k].from + delta &&
		units[units.length - 1 - k].end === prev.units[prev.units.length - 1 - k].end + delta
	)
		k++;
	return { lo, hi: prev.units.length - k, fresh: units.slice(lo, units.length - k), delta };
}

const lensLine: LensTagCarrier = {
	read: (src) => /^lens:[ \t]*(.*)$/m.exec(src)?.[1].trim() ?? null,
	write: (src, tokens) => (/^lens:.*$/m.test(src) ? src.replace(/^lens:.*$/m, tokens ? `lens: ${tokens}` : '') : tokens ? `lens: ${tokens}\n${src}` : src),
};

const course = (mode: 'splice' | 'rebuild' = 'splice'): DocAdapter<null> => ({
	kinds: { group: 'module', unit: 'lesson', part: 'section', piece: 'exercise' },
	source: {
		open: (text) => ({ state: null, units: cut(text) }),
		update: (prev, text, span) => (mode === 'rebuild' ? { state: null, kind: 'rebuild', units: cut(text) } : { state: null, kind: 'splice', ...splice(prev, text, span) }),
		frontMatter: (_s, text) => FENCE.exec(text)?.[1] ?? '',
	},
	rules: { tags: lensLine },
});

const lessons = (...xs: string[]) => xs.join('\n====\n');
const ids = (d: Doc) => d.units.map((u) => u.id);
const texts = (d: Doc) => d.units.map((_, i) => d.unitText(i).trim());
const at = (d: Doc, needle: string) => d.text.indexOf(needle);

afterEach(() => setLensTagCarrier(null));

describe('openDoc on a course', () => {
	const text = lessons('MODULE: Basics\n# Intro\n## Why\n## How', '# Setup\nlens: brief', 'MODULE: Advanced\n# Deep');
	const doc = openDoc(course(), text);

	it('cuts lessons, sections and modules with no Lattice code', () => {
		expect(doc.units).toHaveLength(3);
		expect(doc.units[0].parts).toHaveLength(3);
		expect(doc.groups.map((g) => [g.opener, g.first, g.last])).toEqual([
			[doc.units[0].id, 0, 1],
			[doc.units[2].id, 2, 2],
		]);
		expect(doc.adapter.kinds.unit).toBe('lesson');
	});

	it('mints ids as s<n>~<session>, unique, one nonce per process', () => {
		for (const u of doc.units) expect(u.id).toMatch(/^s\d+~[0-9a-z]{7}$/);
		expect(new Set(doc.units.map((u) => u.id.split('~')[1])).size).toBe(1);
		expect(openDoc(course(), text).units[0].id.split('~')[1]).toBe(doc.units[0].id.split('~')[1]);
		expect(new Set(ids(doc)).size).toBe(3);
		expect(doc.indexOf(doc.units[1].id)).toBe(1);
		expect(doc.indexOf('s1~another')).toBe(-1);
	});

	it('opens a lead group before the first opener', () => {
		const d = openDoc(course(), lessons('# Preface', 'MODULE: One\n# A'));
		expect(d.groups.map((g) => [g.opener, g.first, g.last])).toEqual([
			[null, 0, 0],
			[d.units[1].id, 1, 1],
		]);
	});

	it('outlines modules, lessons, sections and exercises through the adapter, with no Lattice code', () => {
		const withOutline: DocAdapter<null> = {
			...course(),
			rules: {
				tags: lensLine,
				outline: (src) => ({
					title: /^# (.*)$/m.exec(src)?.[1] ?? null,
					hidden: /^HIDE$/m.test(src),
					pieces: [...src.matchAll(/^EXERCISE: (.*)$/gm)].map((m) => m[1] || null),
				}),
			},
		};
		const d = openDoc(withOutline, lessons('# Preface', 'MODULE: One\nHIDE\n# Backstage', '# A\nEXERCISE: Try it\nEXERCISE: ', 'MODULE: Two\n# Deep', 'HIDE\n# Gone'));
		const author = d.outline();
		expect(author.groups.map((g) => [g.opener, g.title, g.units.map((u) => [u.title, u.hidden, u.parts])])).toEqual([
			[null, null, [['Preface', false, 1]]],
			[d.units[1].id, 'Backstage', [['Backstage', true, 1], ['A', false, 1]]],
			[d.units[3].id, 'Deep', [['Deep', false, 1], ['Gone', true, 1]]],
		]);
		expect(author.groups[1].units[1].pieces).toEqual(['Try it', null]);
		// A reader sees no hidden lesson, and a module whose opener is hidden stays, untitled.
		const reader = d.outline({ reader: true });
		expect(reader.groups.map((g) => [g.opener, g.title, g.units.map((u) => u.title)])).toEqual([
			[null, null, ['Preface']],
			[d.units[1].id, null, ['A']],
			[d.units[3].id, 'Deep', ['Deep']],
		]);
		// Memoized per revision; an edit re-reads only the lesson it touched.
		expect(d.outline()).toBe(author);
		let reads = 0;
		const readOutline = withOutline.rules.outline;
		const counted: DocAdapter<null> = {
			...withOutline,
			rules: {
				...withOutline.rules,
				outline: (src) => {
					reads++;
					return readOutline ? readOutline(src) : { title: null, hidden: false, pieces: [] };
				},
			},
		};
		const c = openDoc(counted, d.text);
		c.outline();
		expect(reads).toBe(5);
		const i = c.text.indexOf('# Deep') + 2;
		const { doc: e } = c.type(`${c.text.slice(0, i)}Deeper${c.text.slice(i + 4)}`);
		expect(e.outline().groups[2].title).toBe('Deeper');
		expect(reads).toBe(6);
	});

	it('outlines one lead group of untitled, shown units when the adapter reads no outline', () => {
		const o = doc.outline();
		expect(o.groups.map((g) => g.units.map((u) => [u.title, u.hidden, u.pieces]))).toEqual([
			[[null, false, []], [null, false, []]],
			[[null, false, []]],
		]);
	});

	it('reads tags through the adapter carrier, never the module-level one', () => {
		setLensTagCarrier({ read: () => 'hijacked', write: (s) => s });
		expect([...doc.tags(1).include]).toEqual(['brief']);
		expect([...doc.tags(0).include]).toEqual([]);
	});

	it('hashes a revision once, the same for the same text on any host, line ends folded', () => {
		expect(doc.revision).toMatch(/^[0-9a-f]{32}$/);
		expect(openDoc(course('rebuild'), text).revision).toBe(doc.revision);
		expect(openDoc(course(), `﻿${text.replace(/\n/g, '\r\n')}`).revision).toBe(doc.revision);
		expect(openDoc(course(), `${text}x`).revision).not.toBe(doc.revision);
	});

	it('fingerprints a unit by its normalized text: identical units agree, blank edges ignored', () => {
		const d = openDoc(course(), lessons('# Same', '\n\n# Same\n\n', '# Other'));
		expect(d.fingerprint(0)).toMatch(/^sha256:[0-9a-f]{64}$/);
		expect(d.fingerprint(1)).toBe(d.fingerprint(0));
		expect(d.fingerprint(2)).not.toBe(d.fingerprint(0));
	});
});

describe('doc.type on a course', () => {
	for (const mode of ['splice', 'rebuild'] as const) {
		describe(mode, () => {
			const base = lessons('# A\nalpha', '# B\nbravo', '# C\ncharlie', '# D\ndelta');

			it('returns this Doc and an empty change for the same text', () => {
				const d = openDoc(course(mode), base);
				const { doc, change } = d.type(base);
				expect(doc).toBe(d);
				expect(change.slides).toEqual({ added: [], removed: [], moved: [], edited: [] });
				expect(change.revision).toBe(change.base);
			});

			it('keeps every id through a keystroke, and names the one unit it edited', () => {
				const d = openDoc(course(mode), base);
				const p = at(d, 'bravo') + 5;
				const { doc, change } = d.type(`${base.slice(0, p)}!${base.slice(p)}`, { from: p, toA: p, toB: p + 1 });
				expect(ids(doc)).toEqual(ids(d));
				expect(change.slides).toEqual({ added: [], removed: [], moved: [], edited: [d.units[1].id] });
				expect(change.base).toBe(d.revision);
				expect(change.revision).toBe(doc.revision);
				expect(change.land).toBeUndefined();
			});

			it('keeps the id of a lesson retyped in place, even all of it', () => {
				const d = openDoc(course(mode), base);
				const u = d.units[1];
				const next = `${base.slice(0, u.from)}\n# Brand new\ntext\n${base.slice(u.end)}`;
				const { doc, change } = d.type(next);
				expect(ids(doc)).toEqual(ids(d));
				expect(change.slides.edited).toEqual([u.id]);
			});

			it('F8: deleting B and editing C in one change retires B; C keeps its own id', () => {
				const d = openDoc(course(mode), base);
				const [, B, C] = d.units;
				// One selection from B's start into C's text, replaced by a typed word.
				const from = B.from;
				const toA = at(d, 'charlie');
				const next = `${base.slice(0, from)}\n# C edited\n${base.slice(toA)}`;
				const { doc, change } = d.type(next, { from, toA, toB: from + '\n# C edited\n'.length });
				expect(doc.units).toHaveLength(3);
				expect(doc.indexOf(B.id)).toBe(-1);
				expect(doc.units[1].id).toBe(C.id);
				expect(change.slides.removed).toEqual([B.id]);
				expect(change.slides.added).toEqual([]);
				expect(change.slides.edited).toEqual([C.id]);
				expect(change.land).toBe(C.id);
			});

			it('F8 failing arm: without retirement, B would hand its id to C (the outliner before this did)', () => {
				// The same edit, but C's tail no longer ends where C ended (C's end is deleted too), so nothing ties the
				// survivor to C: it is a new lesson, and B's id still goes to no one.
				const d = openDoc(course(mode), base);
				const [, B, C, D] = d.units;
				const next = `${base.slice(0, B.from)}\n# New\n${base.slice(D.from - '\n===='.length)}`;
				const { doc } = d.type(next, { from: B.from, toA: D.from - '\n===='.length, toB: B.from + '\n# New\n'.length });
				expect(doc.indexOf(B.id)).toBe(-1);
				expect(doc.indexOf(C.id)).toBe(-1);
				expect(doc.units[2].id).toBe(D.id);
			});

			it('splitting a lesson keeps the first half its id; the second is added', () => {
				const d = openDoc(course(mode), base);
				const p = at(d, 'bravo') + 5;
				const next = `${base.slice(0, p)}\n====\n# B2${base.slice(p)}`;
				const { doc, change } = d.type(next, { from: p, toA: p, toB: p + '\n====\n# B2'.length });
				expect(doc.units).toHaveLength(5);
				expect(doc.units[1].id).toBe(d.units[1].id);
				expect(change.slides.added).toEqual([doc.units[2].id]);
				expect(change.slides.removed).toEqual([]);
			});

			it('a swap of two lessons in one edit keeps both ids and reports one moved', () => {
				const d = openDoc(course(mode), base);
				const swapped = lessons('# A\nalpha', '# C\ncharlie', '# B\nbravo', '# D\ndelta');
				const { doc, change } = d.type(swapped);
				expect(ids(doc)).toEqual([d.units[0].id, d.units[2].id, d.units[1].id, d.units[3].id]);
				expect(change.slides.moved).toHaveLength(1);
				expect(change.slides.added).toEqual([]);
				expect(change.slides.edited).toEqual([]);
			});

			it('lands a reader on a deleted last lesson on the one before it', () => {
				const d = openDoc(course(mode), base);
				const D = d.units[3];
				const next = base.slice(0, D.from - '\n====\n'.length);
				const { change } = d.type(next);
				expect(change.slides.removed).toEqual([D.id]);
				expect(change.land).toBe(d.units[2].id);
			});

			it('reports sections changed when a module opener is typed, and not for a plain keystroke', () => {
				const d = openDoc(course(mode), base);
				const p = d.units[2].start;
				const typed = d.type(`${base.slice(0, p)}MODULE: Two\n${base.slice(p)}`);
				expect(typed.change.sections.changed).toBe(true);
				expect(typed.doc.groups).toHaveLength(2);
				const q = at(d, 'alpha');
				expect(d.type(`${base.slice(0, q)}x${base.slice(q)}`).change.sections.changed).toBe(false);
			});
		});
	}
});

describe('the change record and lenses', () => {
	const fm = (approved = '') => `+++\nlenses:\n  brief: { label: Brief, base: none${approved ? `, approved: "${approved}"` : ''} }\n  rest: { label: Rest, base: all }\n+++\n`;
	const body = lessons('# A\nalpha', '# B\nlens: brief\nbravo', '# C\ncharlie');

	it('invalidates the lenses an edited unit is in, and only those', () => {
		const d = openDoc(course(), fm() + body);
		const t = d.text;
		const p = t.indexOf('bravo');
		const { change } = d.type(`${t.slice(0, p)}x${t.slice(p)}`);
		expect(change.lenses.invalidated.sort()).toEqual(['brief', 'rest']);
		expect(change.lenses.deapproved).toEqual([]);
		const q = t.indexOf('alpha');
		expect(d.type(`${t.slice(0, q)}x${t.slice(q)}`).change.lenses.invalidated).toEqual(['rest']);
	});

	it('de-approves an approved lens whose member changed, or whose member an insert shifted', () => {
		const d = openDoc(course(), fm('sha256:abc') + body);
		const t = d.text;
		const p = t.indexOf('bravo');
		expect(d.type(`${t.slice(0, p)}x${t.slice(p)}`).change.lenses.deapproved).toEqual(['brief']);
		// An untagged lesson inserted ahead of brief's member moves its author index: today's hash moves with it.
		const a = t.indexOf('alpha') + 5;
		const ins = d.type(`${t.slice(0, a)}\n====\n# New${t.slice(a)}`).change;
		expect(ins.lenses.invalidated.sort()).toEqual(['brief', 'rest']);
		expect(ins.lenses.deapproved).toEqual(['brief']);
		// Inserted after it: brief's member keeps its index.
		const e = t.length;
		expect(d.type(`${t.slice(0, e)}\n====\n# Tail`).change.lenses.deapproved).toEqual([]);
	});

	it('invalidates a lens whose own record changed in the front matter', () => {
		const d = openDoc(course(), fm() + body);
		const t = d.text;
		const { change } = d.type(t.replace('label: Brief', 'label: Briefing'));
		expect(change.lenses.invalidated).toEqual(['brief']);
		expect(d.registry.lenses.map((l) => l.id)).toEqual(['full', 'brief', 'rest']);
	});
});

describe('retirement holds whatever shape the edit arrives in (red team, inversion)', () => {
	const base = lessons('# A\nalpha', '# B\nbravo', '# C\ncharlie', '# D\ndelta');
	for (const mode of ['splice', 'rebuild'] as const) {
		it(`${mode}: F8 with no span, as a shell, compose or history write sends it`, () => {
			const d = openDoc(course(mode), base);
			const [, B, C] = d.units;
			const { doc, change } = d.type(lessons('# A\nalpha', '# C\ncharlie!', '# D\ndelta'));
			expect(doc.indexOf(B.id)).toBe(-1);
			expect(doc.units[1].id).toBe(C.id);
			expect(change.slides.removed).toEqual([B.id]);
		});

		it(`${mode}: a selection with or without a lesson's trailing blank lines retires it the same way`, () => {
			const deck = lessons('# A\nalpha', '# B\nbravo\n\n', '# C\ncharlie');
			for (const tail of ['', '\n\n']) {
				const d = openDoc(course(mode), deck);
				const from = deck.indexOf('# B');
				const toA = deck.indexOf('bravo') + 5 + tail.length;
				const ins = '# X\n====\n# Y';
				const { doc } = d.type(deck.slice(0, from) + ins + deck.slice(toA), { from, toA, toB: from + ins.length });
				expect(doc.indexOf(d.units[1].id)).toBe(-1);
				expect(doc.units[3].id).toBe(d.units[2].id);
			}
		});

		it(`${mode}: deleting a lesson key by key retires it; its neighbor keeps its own id`, () => {
			let d = openDoc(course(mode), base);
			const [, B, C] = d.units;
			// Backspace from the end of B's text, one character at a time, until B and its separator are gone.
			for (let at = d.text.indexOf('bravo') + 5; d.units.length === 4; at--) d = d.type(d.text.slice(0, at - 1) + d.text.slice(at), { from: at - 1, toA: at, toB: at - 1 }).doc;
			expect(d.units).toHaveLength(3);
			expect(d.indexOf(B.id)).toBe(-1);
			expect(d.units[1].id).toBe(C.id);
		});
	}

	it('lands a reader on the lesson that took the removed one\'s place', () => {
		const d = openDoc(course(), base);
		const B = d.units[1];
		const { doc, change } = d.type(lessons('# A\nalpha', '# X\nnew', '# Y\nnew', '# C\ncharlie', '# D\ndelta'));
		expect(change.slides.removed).toEqual([B.id]);
		expect(change.land).toBe(doc.units[1].id);
	});

	it('a blank line or a CRLF line end does not count as an edit', () => {
		const d = openDoc(course(), base);
		const t = d.text;
		const p = t.indexOf('# B');
		expect(d.type(`${t.slice(0, p)}\n${t.slice(p)}`).change.slides.edited).toEqual([]);
		const q = t.indexOf('\nbravo');
		expect(d.type(`${t.slice(0, q)}\r${t.slice(q)}`).change.slides.edited).toEqual([]);
	});

	it('a reorder that keeps the count still de-approves a lens whose member moved', () => {
		const fm = '+++\nlenses:\n  brief: { label: Brief, base: none, approved: "sha256:abc" }\n+++\n';
		const d = openDoc(course(), fm + lessons('# A', '# M\nlens: brief', '# B'));
		const { change } = d.type(fm + lessons('# B', '# A', '# M\nlens: brief'));
		expect(change.slides.moved.length).toBeGreaterThan(0);
		expect(change.lenses.invalidated).toEqual(['brief']);
		expect(change.lenses.deapproved).toEqual(['brief']);
	});
});

describe('checker findings', () => {
	it('an empty lesson beside a count-changing edit keeps its id, span or no span (F3)', () => {
		const deck = lessons('# One', '', '# Three');
		for (const span of [true, false]) {
			const d = openDoc(course(), deck);
			const empty = d.units[1].id;
			const at = deck.lastIndexOf('====');
			const ins = '====\n# New\n';
			const next = deck.slice(0, at) + ins + deck.slice(at);
			const { doc } = d.type(next, span ? { from: at, toA: at, toB: at + ins.length } : undefined);
			expect(doc.indexOf(empty)).toBe(1);
		}
	});

	it('approving a lens is not reported as de-approving it', () => {
		const fm = (a: string) => `+++\nlenses:\n  brief: { label: Brief, base: none${a} }\n+++\n`;
		const body = lessons('# A', '# M\nlens: brief');
		const d = openDoc(course(), fm('') + body);
		const { change } = d.type(fm(', approved: "sha256:abc"') + body);
		expect(change.lenses.deapproved).toEqual([]);
		expect(change.lenses.invalidated).toEqual([]);
		// Re-basing an approved lens moves today's hash: that one is reported.
		const e = openDoc(course(), fm(', approved: "sha256:abc"') + body);
		expect(e.type(fm(', approved: "sha256:abc"').replace('base: none', 'base: all') + body).change.lenses.deapproved).toEqual(['brief']);
	});
});

describe('the facts hook (owner, 2026-12-12: an empty, generic hook only)', () => {
	const counted = () => {
		const calls: string[] = [];
		const base = course();
		const adapter: DocAdapter<null> = { ...base, rules: { ...base.rules, facts: (t) => {
					calls.push(t);
					return { chars: t.trim().length };
				},
			},
		};
		return { adapter, calls };
	};

	it('is never called until asked, then once per unit, and an edit recomputes only the edited unit', () => {
		const { adapter, calls } = counted();
		let d = openDoc(adapter, lessons('# A\nalpha', '# B\nbravo', '# C\ncharlie'));
		const p = d.text.indexOf('bravo');
		d = d.type(`${d.text.slice(0, p)}x${d.text.slice(p)}`).doc;
		expect(calls).toHaveLength(0);
		expect(d.facts().units.map((f) => f.facts.chars)).toEqual([9, 10, 11]);
		expect(calls).toHaveLength(3);
		const q = d.text.indexOf('charlie');
		d = d.type(`${d.text.slice(0, q)}y${d.text.slice(q)}`).doc;
		d.facts();
		expect(calls).toHaveLength(4);
		expect(calls[3]).toContain('ycharlie');
	});

	it('reads one lens\'s members, and gives {} when the adapter has no facts', () => {
		const { adapter } = counted();
		const fm = '+++\nlenses:\n  brief: { label: Brief, base: none }\n+++\n';
		const d = openDoc(adapter, fm + lessons('# A', '# M\nlens: brief', '# B'));
		expect(d.facts('brief').units.map((f) => f.id)).toEqual([d.units[1].id]);
		expect(openDoc(course(), lessons('# A')).facts()).toEqual({ deck: {}, units: [{ id: expect.any(String), facts: {} }] });
	});
});

describe('the facts hook keys on context and inputs (the desk\'s trio findings)', () => {
	// A course's `carry: X` line passes X to every later lesson, as a carried class does in a deck.
	const carrying = () => {
		const calls: string[] = [];
		const base = course();
		const adapter: DocAdapter<null> = {
			...base,
			rules: {
				...base.rules,
				inputs: (i, text) => {
					let carried = '';
					for (let j = 0; j < i; j++) carried = /^carry: (.*)$/m.exec(text(j))?.[1] ?? carried;
					return carried;
				},
				facts: (t, from) => {
					calls.push(t);
					return { look: /^carry: (.*)$/m.exec(t)?.[1] ?? from.inputs, deck: /theme: (\w+)/.exec(from.context)?.[1] ?? '' };
				},
				deckFacts: (context) => ({ theme: /theme: (\w+)/.exec(context)?.[1] ?? '' }),
			},
		};
		return { adapter, calls };
	};
	const fm = (theme: string) => `+++\ntheme: ${theme}\n+++\n`;

	it('FAILING ARM: an edited carry recomputes every later unit, though their text is unchanged', () => {
		const { adapter } = carrying();
		let d = openDoc(adapter, fm('dark') + lessons('# A', '# B\ncarry: cards', '# C', '# D'));
		expect(d.facts().units.map((u) => u.facts.look)).toEqual(['', 'cards', 'cards', 'cards']);
		const t = d.text;
		d = d.type(t.replace('carry: cards', 'carry: kpi')).doc;
		expect(d.facts().units.map((u) => u.facts.look)).toEqual(['', 'kpi', 'kpi', 'kpi']);
	});

	it('the change record says when the context changed, and only then', () => {
		const { adapter } = carrying();
		const d = openDoc(adapter, fm('dark') + lessons('# A', '# B'));
		const set = d.type(d.text.replace('theme: dark', 'theme: light')).change;
		expect(set.context.changed).toBe(true);
		expect(set.slides).toEqual({ added: [], removed: [], moved: [], edited: [] });
		expect(d.type(d.text.replace('# B', '# Bx')).change.context.changed).toBe(false);
	});

	it('a context edit recomputes every unit and the deck facts', () => {
		const { adapter, calls } = carrying();
		let d = openDoc(adapter, fm('dark') + lessons('# A', '# B'));
		expect(d.facts().deck).toEqual({ theme: 'dark' });
		const before = calls.length;
		d = d.type(d.text.replace('theme: dark', 'theme: light')).doc;
		const after = d.facts();
		expect(after.deck).toEqual({ theme: 'light' });
		expect(after.units.map((u) => u.facts.deck)).toEqual(['light', 'light']);
		expect(calls.length - before).toBe(2);
	});

	it('stays bounded for a caller that only asks per lens', () => {
		const { adapter, calls } = carrying();
		const lensFm = '+++\nlenses:\n  brief: { label: Brief, base: all }\n+++\n';
		let d = openDoc(adapter, lensFm + lessons('# A', '# B', '# C'));
		d.facts('brief');
		for (let k = 0; k < 200; k++) {
			const p = d.text.indexOf('# B') + 3;
			d = d.type(`${d.text.slice(0, p)}x${d.text.slice(p)}`).doc;
			d.facts('brief');
		}
		// Unbounded, 200 keystrokes cost exactly 3 + 200 calls (one per edit) and keep every old key. The bound clears the
		// memo when it passes twice the units plus 64, and each clear costs a recompute of the two untouched units.
		expect(calls.length).toBeGreaterThan(203);
		expect(d.facts('brief').units).toHaveLength(3);
	});
});

describe('properties', () => {
	// Any sequence of edits: the splice path and a rebuild of the same text cut the same units, and every id the splice
	// path kept belongs to a unit with the same text or the same place (no id jumps to an unrelated unit).
	const piece = fc.constantFrom('# T\n', 'x', '\n====\n', 'lens: brief\n', 'MODULE: M\n', '## S\n', '\n');
	const edit = fc.record({ at: fc.nat(), del: fc.nat({ max: 12 }), ins: fc.array(piece, { maxLength: 3 }).map((a) => a.join('')) });

	it('splice equals rebuild on shape, and ids stay unique', () => {
		fc.assert(
			fc.property(fc.array(edit, { minLength: 1, maxLength: 12 }), (edits) => {
				let d = openDoc(course('splice'), lessons('# A\nalpha', 'MODULE: M\n# B', '# C\n## c2'));
				for (const e of edits) {
					const t = d.text;
					const from = e.at % (t.length + 1);
					const toA = Math.min(t.length, from + e.del);
					const next = t.slice(0, from) + e.ins + t.slice(toA);
					d = d.type(next, { from, toA, toB: from + e.ins.length }).doc;
					const full = openDoc(course('rebuild'), next);
					const shape = (x: Doc) => x.units.map((u: DocUnit) => [u.from, u.start, u.end, [...u.parts], u.opens]);
					expect(shape(d)).toEqual(shape(full));
					expect(new Set(ids(d)).size).toBe(d.units.length);
					expect(texts(d)).toEqual(texts(full));
				}
			}),
			{ numRuns: 200 },
		);
	});
});
