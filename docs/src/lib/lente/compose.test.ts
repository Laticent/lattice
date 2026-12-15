// @vitest-environment node
// Compose's pure half (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4), on a host that is not Lattice.
// The resolver, the cut and the approval over a Lattice deck are held by test/unit/core/lente-compose.test.js.

import { describe, expect, it } from 'vitest';
import { addressParts, composePlan, emitCompose, parseCompose } from './compose.js';
import { cut, FENCE } from './course-cut.fixture.js';
import { type DocAdapter, openDoc } from './doc.js';
import type { LensTagCarrier } from './tags.js';

const lensLine: LensTagCarrier = { read: (src) => /^lens:[ \t]*(.*)$/m.exec(src)?.[1].trim() ?? null, write: (src) => src };
const course = (piece?: (t: string, k: number) => string | null): DocAdapter<null> => ({
	kinds: { group: 'module', unit: 'lesson', part: 'section', piece: 'exercise' },
	source: {
		open: (text) => ({ state: null, units: cut(text) }),
		update: (_p, text) => ({ state: null, kind: 'rebuild', units: cut(text) }),
		frontMatter: (_s, text) => FENCE.exec(text)?.[1] ?? '',
	},
	rules: {
		tags: lensLine,
		outline: (t) => ({ title: /^# (.+)$/m.exec(t)?.[1] ?? null, hidden: false, pieces: [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]) }),
		...(piece ? { piece } : {}),
	},
});
const COURSE = `+++\nlenses:\n  recap: { label: Recap, base: none, compose: [{ title: "Both drills", panes: ["Intro › Drill", "Wrap › Drill"] }] }\n+++\n# Intro\n## Drill\nOne.\n====\n# Wrap\n## Drill\nTwo.`;

describe('parseCompose and emitCompose', () => {
	it('round-trips, and `at` defaults to end', () => {
		const r = parseCompose('[{ title: "A", panes: ["X › Y", "Z › W"] }]');
		expect(r).toEqual({ ok: true, slides: [{ title: 'A', panes: ['X › Y', 'Z › W'], at: 'end' }] });
		if (r.ok) expect(parseCompose(emitCompose(r.slides))).toEqual(r);
	});

	it('an address splits on › alone, spaces around it optional, inner spaces collapsed', () => {
		expect(addressParts('Results›Q3   revenue ›  Revenue by line')).toEqual(['Results', 'Q3 revenue', 'Revenue by line']);
	});
});

describe('composePlan on a course, with no Lattice code', () => {
	it('resolves each address to a lesson and an exercise through the host outline', () => {
		const doc = openDoc(course((t, k) => [...t.matchAll(/^## .+\n[^#]*/gm)][k]?.[0] ?? null), COURSE);
		const plan = composePlan(doc, doc.registry.lenses.find((l) => l.id === 'recap')!);
		expect(plan).toEqual({ ok: true, slides: [{ title: 'Both drills', pieces: [{ unit: 0, piece: 0 }, { unit: 1, piece: 0 }], after: null }] });
	});

	it('a host with no piece reader cannot compose, and says so (failing arm)', () => {
		const doc = openDoc(course(), COURSE);
		expect(composePlan(doc, doc.registry.lenses.find((l) => l.id === 'recap')!)).toEqual({ ok: false, detail: 'this host cannot compose a slide' });
	});
});
