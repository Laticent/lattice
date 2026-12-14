// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// The chart narrators + slideToSpeech now live once in lib/core (HARD RULE #1) and
// reach the browser via the read-along-core bundle — the SAME module Present and the
// export import. The exhaustive behavior ORACLE is test/unit/core/chart-narration.test.js
// (node:test, run against the CJS source). This suite is the BROWSER-WIRING smoke test:
// it drives the generated bundle Present actually loads, so a stale/broken bundle (the
// narrators missing, or the freshness gate skipped) fails here rather than silently
// shipping thin captions. Keep it small — new narrator behavior is pinned in the oracle.
import {
	narrateChart,
	narrateDiagram,
	narrateFunnel,
	narrateJourneyWeighted,
	narrateQuadrant,
	narrateRadar,
	narrateStateChart,
	slideToSpeech,
} from '@/playground/read-along-core.generated.js';

describe('read-along-core bundle exposes the shared narration kernel', () => {
	it('slideToSpeech flattens a slide to readable prose', () => {
		expect(slideToSpeech('## Revenue is up\n\nWe grew 40% this quarter.')).toBe('Revenue is up. We grew 40% this quarter.');
	});

	it('narrateFunnel speaks the computed conversion %', () => {
		const out = narrateFunnel('<!-- @meta{layout=funnel} -->\n\n## Stages.\n\n- A `100`\n- B `50`');
		expect(out).toContain('fifty percent');
	});

	it('narrateJourneyWeighted speaks each task volume share', () => {
		const md = ['<!-- @meta{layout=journey, class=weighted} -->', '', '## X.', '', '- Stage', '  - A `{who=me, mood=3, volume=9}`', '  - B `{who=me, mood=3, volume=1}`'].join('\n');
		expect(narrateJourneyWeighted(md)).toContain('ninety percent');
	});

	it('narrateRadar speaks the auto-fit scale', () => {
		const md = ['<!-- @meta{layout=radar} -->', '', '## X.', '', '- Lattice', '  - Performance `9`'].join('\n');
		expect(narrateRadar(md)).toContain('scale of zero to ten');
	});

	it('narrateQuadrant speaks the auto-fit axis ranges', () => {
		const md = ['<!-- @meta{layout=quadrant} -->', '', '## X.', '', '- Group', '  - Item `{3, 70}`'].join('\n');
		expect(narrateQuadrant(md)).toContain('The vertical axis runs zero to one hundred');
	});

	it('narrateStateChart opens with the machine SHAPE, which names both endpoints', () => {
		// The shape sentence replaced "This flow starts at Draft. It ends at Done." and
		// carries strictly more: the same endpoints PLUS the size and the topology. It
		// also runs on EVERY machine, where the inference sentence spoke only when the
		// author had left the roles untagged — the rarer case, and not one any shipped
		// sample hits.
		const md = ['<!-- @meta{layout=state-chart} -->', '', '## Flow.', '', '- Draft', '  - -submit-> Done', '- Done'].join('\n');
		const out = narrateStateChart(md);
		expect(out).toContain('A two-state machine from Draft to Done');
		expect(out).not.toContain('This flow starts at');
	});

	it('narrateDiagram speaks a flowchart, sequence, class, and pie diagram, bails on not-yet-supported types', () => {
		const flow = ['<!-- @meta{layout=diagram} -->', '', '## Flow.', '', '```mermaid', 'flowchart LR', '  A[Start] --> B[End]', '```'].join('\n');
		expect(narrateDiagram(flow)).toContain('Start leads to End.');
		const seq = ['<!-- @meta{layout=diagram} -->', '', '## Seq.', '', '```mermaid', 'sequenceDiagram', '  A->>B: score', '```'].join('\n');
		expect(narrateDiagram(seq)).toContain('A sends to B: score.');
		// slice #2: the typed-relationship diagrams speak the Mermaid-defined verb (the §2 asymmetry)
		const cls = ['<!-- @meta{layout=diagram} -->', '', '## Class.', '', '```mermaid', 'classDiagram', '  Animal <|-- Dog', '```'].join('\n');
		expect(narrateDiagram(cls)).toContain('Dog inherits from Animal.');
		const pie = ['<!-- @meta{layout=diagram} -->', '', '## Pie.', '', '```mermaid', 'pie', '  "A" : 40', '  "B" : 60', '```'].join('\n');
		expect(narrateDiagram(pie)).toContain('B, sixty percent.');
		// §17 hardening reaches the shipped bundle: a zero-value slice renders (not the old `<= 0` bail),
		// and an accTitle statement is skipped instead of dropping the whole diagram to heading-only.
		const zeroPie = ['<!-- @meta{layout=diagram} -->', '', '## Pie.', '', '```mermaid', 'pie', '  accTitle: Shares', '  "A" : 0', '  "B" : 50', '```'].join('\n');
		expect(narrateDiagram(zeroPie)).toContain('A, zero percent.');
		const radar = ['<!-- @meta{layout=diagram} -->', '', '## Radar.', '', '```mermaid', 'radar-beta', '  axis a["Speed"], b["Power"]', '  curve c["Car"]{3, 7}', '```'].join('\n');
		expect(narrateDiagram(radar)).toContain('Car: Speed, three; Power, seven.');
		const xy = ['<!-- @meta{layout=diagram} -->', '', '## XY.', '', '```mermaid', 'xychart-beta', '  x-axis [jan, feb]', '  bar [5, 6]', '```'].join('\n');
		expect(narrateDiagram(xy)).toContain('The bar series: jan, five; feb, six.');
		const mind = ['<!-- @meta{layout=diagram} -->', '', '## Mind.', '', '```mermaid', 'mindmap', '  root', '```'].join('\n');
		expect(narrateDiagram(mind)).toBeNull();
	});

	it('narrateChart dispatches to the first matching narrator', () => {
		expect(narrateChart('<!-- @meta{layout=funnel} -->\n\n## Stages.\n\n- A `100`\n- B `50`')).toContain('fifty percent');
		expect(narrateChart('<!-- @meta{layout=kpi} -->\n\n## Revenue\n\nWe grew.')).toBeNull();
	});

	it("shares the page's boundary parser, so the deck's plugin admission reaches the narrators", () => {
		// plugin-admission.ts switches ONE parser, lib/core/boundary-parser.mjs. A bundle that inlined its own copy
		// would never see that switch (followups.d/2690 round 21 (a)). The bundle must import the page's module and
		// carry no copy of it. This pins the wiring only; what the narrators then say under math off is not pinned here.
		const bundle = readFileSync(fileURLToPath(new URL('../../playground/read-along-core.generated.js', import.meta.url)), 'utf8');
		expect(bundle).toMatch(/from "\.\.\/\.\.\/\.\.\/lib\/core\/boundary-parser\.mjs"/);
		expect(bundle).not.toMatch(/^\/\/ lib\/core\/boundary-parser\.mjs$/m);
	});
});
