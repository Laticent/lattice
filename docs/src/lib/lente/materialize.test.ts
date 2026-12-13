// @vitest-environment node
// `materialize` on a host that is not Lattice (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2): a
// course, as in ./doc.test.ts. The core picks the units, refuses with one named reason, and re-parses what the host's cut
// writes. Lattice's cut is held by test/unit/core/lente-cut.test.js.

import { describe, expect, it } from 'vitest';
import { type DocAdapter, openDoc, type UnitSpan } from './doc.js';
import { handOver, lensKeep, materialize } from './materialize.js';
import { approvalHash } from './project.js';
import type { LensTagCarrier } from './tags.js';

const FENCE = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n/;
const SEP = /^====[ \t]*(?:\n|$)/gm;

function cut(text: string): UnitSpan[] {
	const fm = FENCE.exec(text);
	let at = fm ? fm[0].length : 0;
	const out: UnitSpan[] = [];
	const push = (a: number, b: number) => {
		const lead = text.slice(a, b).length - text.slice(a, b).trimStart().length;
		out.push({ from: a, start: a + lead, end: b, parts: [lead] });
	};
	SEP.lastIndex = at;
	for (let m = SEP.exec(text); m; m = SEP.exec(text)) {
		push(at, m.index);
		at = m.index + m[0].length;
	}
	push(at, text.length);
	return out;
}

const lensLine: LensTagCarrier = {
	read: (src) => /^lens:[ \t]*(.*)$/m.exec(src)?.[1].trim() ?? null,
	write: (src) => src,
};

/** A course whose cut keeps the settings and the kept lessons, with their `lens:` lines removed. */
const course = (cutter?: (text: string, keep: readonly number[]) => string): DocAdapter<null> => ({
	kinds: { group: 'module', unit: 'lesson', part: 'section', piece: 'exercise' },
	source: {
		open: (text) => ({ state: null, units: cut(text) }),
		update: (_p, text) => ({ state: null, kind: 'rebuild', units: cut(text) }),
		frontMatter: (_s, text) => FENCE.exec(text)?.[1] ?? '',
	},
	rules: { tags: lensLine, hidden: (t) => /^hidden$/m.test(t) },
	cut: {
		cut: (doc, keep) => cutter?.(doc.text, keep) ?? keep.map((i) => doc.unitText(i).replace(/^lens:.*\n?/m, '').trim()).join('\n====\n'),
	},
});

const LESSONS = ['# Intro\nlens: brief', '# Setup', '# Deep\nlens: brief\nhidden', '# Wrap\nlens: brief'].join('\n====\n');
function course_(approved?: string) {
	return `+++\nlenses:\n  brief: { label: Brief, base: none${approved ? `, approved: "${approved}"` : ''} }\n+++\n${LESSONS}`;
}
function approvedCourse() {
	const draft = openDoc(course(), course_());
	return course_(approvalHash(draft.units.map((_, i) => draft.unitText(i).trim()), draft.registry, 'brief', lensLine));
}

describe('materialize on a course, with no Lattice code', () => {
	it('keeps the lens\'s shown lessons, in order, and nothing else', () => {
		const r = materialize(openDoc(course(), approvedCourse()), 'brief');
		expect(r).toMatchObject({ ok: true, text: '# Intro\n====\n# Wrap' });
	});

	it('names each refusal: unknown, unapproved, drifted', () => {
		expect(materialize(openDoc(course(), approvedCourse()), 'other')).toEqual({ ok: false, reason: 'unknown' });
		expect(materialize(openDoc(course(), course_()), 'brief')).toEqual({ ok: false, reason: 'unapproved' });
		expect(materialize(openDoc(course(), approvedCourse().replace('# Wrap', '# Wrap up')), 'brief')).toEqual({ ok: false, reason: 'drifted' });
	});

	it('refuses with broken when the cut does not re-parse into the lens', () => {
		const merged = course((text) => text.replace(/\n====\n/g, '\n'));
		expect(materialize(openDoc(merged, approvedCourse()), 'brief')).toMatchObject({ ok: false, reason: 'broken' });
		const hiding = course(() => '# Intro\n====\n# Wrap\nhidden');
		expect(materialize(openDoc(hiding, approvedCourse()), 'brief')).toMatchObject({ ok: false, reason: 'broken' });
		const { cut: _none, ...noCut } = course();
		expect(materialize(openDoc(noCut, approvedCourse()), 'brief')).toMatchObject({ ok: false, reason: 'broken' });
	});

	it('`full` keeps every shown lesson, no approval needed', () => {
		expect(lensKeep(openDoc(course(), course_()), 'full')).toEqual({ ok: true, keep: [0, 1, 3] });
	});
});

describe('handOver on a course (note §5.1)', () => {
	it('hands over every eligible lens materialized, full first, and names the rest with their reasons', () => {
		const text = approvedCourse().replace('+++\nlenses:\n', '+++\nlenses:\n  draft: { label: Draft, base: none }\n');
		const h = handOver(openDoc(course(), text));
		expect(h.lenses.map((l) => [l.id, l.label, l.text])).toEqual([
			['full', 'Full deck', '# Intro\n====\n# Setup\n====\n# Wrap'],
			['brief', 'Brief', '# Intro\n====\n# Wrap'],
		]);
		expect(h.left).toEqual([{ id: 'draft', reason: 'unapproved' }]);
	});

	it('takes only the ids named, once each, and an unknown id is left out as unknown', () => {
		const h = handOver(openDoc(course(), approvedCourse()), ['brief', 'brief', 'nope']);
		expect(h.lenses.map((l) => l.id)).toEqual(['brief']);
		expect(h.left).toEqual([{ id: 'nope', reason: 'unknown' }]);
	});

	it('an empty list hands over nothing, never the whole registry (the checker on #4137)', () => {
		expect(handOver(openDoc(course(), approvedCourse()), [])).toEqual({ lenses: [], left: [] });
	});
});
