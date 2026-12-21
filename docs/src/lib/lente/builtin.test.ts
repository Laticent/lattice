// @vitest-environment node
// The built-in lenses `author` and `chat` (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.5; the owner's
// answer 6, 2026-12-11: "A, built in: full, author, chat"), on a host that is not Lattice: a course, as in
// ./materialize.test.ts. Both hold every unit, hidden ones included; neither is ever a reader's; a deck cannot define either.

import { describe, expect, it } from 'vitest';
import { approvalHashV2, docLensEligibility, lensMembers } from './approve.js';
import { cut, FENCE } from './course-cut.fixture.js';
import { type DocAdapter, openDoc, pages } from './doc.js';
import { lensKeep, materialize } from './materialize.js';
import { parseLensRegistry, upsertLensRegistry } from './registry.js';
import type { LensTagCarrier } from './tags.js';
import { AUTHOR_LENS_ID, BUILT_IN_LENS_IDS, CHAT_LENS_ID, FULL_LENS_ID, isAuthorSideLens, isBuiltInLens } from './types.js';
import { unknownLensTokens } from './validate.js';

const lensLine: LensTagCarrier = { read: (src) => /^lens:[ \t]*(.*)$/m.exec(src)?.[1].trim() ?? null, write: (src) => src };
const course: DocAdapter<null> = {
	kinds: { group: 'module', unit: 'lesson', part: 'section', piece: 'exercise' },
	source: {
		open: (text) => ({ state: null, units: cut(text) }),
		update: (_p, text) => ({ state: null, kind: 'rebuild', units: cut(text) }),
		frontMatter: (_s, text) => FENCE.exec(text)?.[1] ?? '',
	},
	rules: { tags: lensLine, hidden: (t) => /^hidden$/m.test(t) },
	cut: { cut: (doc, keep) => keep.map((i) => doc.unitText(i).trim()).join('\n====\n') },
};
const LESSONS = ['# Intro\nlens: brief', '# Setup', '# Deep\nhidden', '# Wrap\nlens: brief'].join('\n====\n');
const deck = (lenses = '  brief: { label: Brief, base: none }\n') => openDoc(course, `+++\nlenses:\n${lenses}+++\n${LESSONS}`);

describe('built-in lenses: author and chat (§3.5)', () => {
	it('three built-ins, and nothing else is one', () => {
		expect(BUILT_IN_LENS_IDS).toEqual([FULL_LENS_ID, AUTHOR_LENS_ID, CHAT_LENS_ID]);
		expect(['full', 'author', 'chat'].map(isBuiltInLens)).toEqual([true, true, true]);
		expect(['brief', 'Author', ''].map(isBuiltInLens)).toEqual([false, false, false]);
		expect([AUTHOR_LENS_ID, CHAT_LENS_ID, FULL_LENS_ID, 'brief', undefined].map(isAuthorSideLens)).toEqual([true, true, false, false, false]);
	});

	it('both hold every unit in author order, the hidden one included; `full` leaves the hidden one at read', () => {
		const d = deck();
		for (const id of [AUTHOR_LENS_ID, CHAT_LENS_ID]) {
			expect(lensMembers(d, id)).toEqual([0, 1, 2, 3]);
			expect(pages(d, { lens: id }).map((p) => d.indexOf(p.slide))).toEqual([0, 1, 2, 3]);
		}
		expect(pages(d, { lens: FULL_LENS_ID }).map((p) => d.indexOf(p.slide))).toEqual([0, 1, 3]);
		expect(pages(d).map((p) => d.indexOf(p.slide))).toEqual([0, 1, 3]);
	});

	it('neither is ever a reader\'s: eligibility fails closed, and neither leaves as its own deck', () => {
		const d = deck();
		for (const id of [AUTHOR_LENS_ID, CHAT_LENS_ID]) {
			expect(docLensEligibility(d, id)).toEqual({ status: 'unavailable', reason: 'hidden' });
			expect(lensKeep(d, id)).toEqual({ ok: false, reason: 'hidden' });
			expect(materialize(d, id)).toMatchObject({ ok: false, reason: 'hidden' });
		}
		// The failing arm: `full` is a reader's, and does leave.
		expect(docLensEligibility(d, FULL_LENS_ID).status).toBe('ok');
		expect(materialize(d, FULL_LENS_ID).ok).toBe(true);
	});

	it('a deck cannot define either, approved or not: the entry is dropped, as one named `full` is', () => {
		const approved = `  author: { label: Mine, base: all, approved: "${'a'.repeat(8)}" }\n  chat: { label: Bot, base: none }\n  brief: { label: Brief, base: none }\n`;
		const d = deck(approved);
		expect(d.registry.lenses.map((l) => l.id)).toEqual([FULL_LENS_ID, 'brief']);
		expect(parseLensRegistry('lens-default: author\nlenses:\n  author: { label: X }\n').default).toBe(FULL_LENS_ID);
		expect(docLensEligibility(d, AUTHOR_LENS_ID).status).toBe('unavailable');
	});

	it('a registry write keeps an entry a deck wrote under a built-in id, rather than delete it (the checker on PR 7)', () => {
		const front = 'title: T\nlenses:\n  author: { label: "Mine", base: all, approved: "abc" }\n  brief: { label: "Brief", base: none }\n';
		const reg = parseLensRegistry(front);
		const relabeled = { ...reg, lenses: reg.lenses.map((l) => (l.id === 'brief' ? { ...l, label: 'Short' } : l)) };
		const out = upsertLensRegistry(front, relabeled);
		expect(out).toContain('author: { label: "Mine", base: all, approved: "abc" }');
		expect(out).toContain('brief: { label: "Short"');
		expect(parseLensRegistry(out).lenses.map((l) => l.id)).toEqual([FULL_LENS_ID, 'brief']);
	});

	it('the write copies such an entry and a `lens-default:` naming one as written, and a second write changes nothing', () => {
		const front = 'title: T\nlens-default: author\nlenses:\n  author: { label: Mine }\n  brief: { label: "Brief", base: none }\n';
		const reg = parseLensRegistry(front);
		const relabel = (f: string) => {
			const r = parseLensRegistry(f);
			return upsertLensRegistry(f, { ...r, lenses: r.lenses.map((l) => (l.id === 'brief' ? { ...l, label: 'Short' } : l)) });
		};
		const out = relabel(front);
		expect(out.split('\n')).toContain('  author: { label: Mine }');
		expect(out.split('\n')).toContain('lens-default: author');
		expect(relabel(out)).toBe(out);
		// The failing arm: a default the author changed is written, and the reserved one is not kept beside it.
		const moved = upsertLensRegistry(front, { ...reg, default: 'brief' });
		expect(moved).toContain('lens-default: brief');
		expect(moved).not.toContain('lens-default: author');
	});

	it('a workspace cannot define either', () => {
		const reg = parseLensRegistry('', { lenses: [{ id: 'chat', label: 'Bot', base: 'all' }, { id: 'brief', label: 'Brief', base: 'none' }] });
		expect(reg.lenses.map((l) => l.id)).toEqual([FULL_LENS_ID, 'brief']);
	});

	it('a slide tag naming one is an unknown token, never a membership', () => {
		const d = deck();
		expect(unknownLensTokens('<!-- _lens: author chat brief -->\n# A', d.registry)).toEqual(['author', 'chat']);
		// A tag cannot narrow either: both still hold every unit.
		const tagged = openDoc(course, `+++\nlenses:\n  brief: { label: Brief, base: none }\n+++\n# A\nlens: author\n====\n# B`);
		expect(lensMembers(tagged, AUTHOR_LENS_ID)).toEqual([0, 1]);
		expect(approvalHashV2(tagged, 'brief')).toMatch(/^sha256v2:/);
	});
});
