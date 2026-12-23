// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { catalogFromLayouts, type SlideClassReader, suggestMembership } from './suggest';
import { findDirectiveComment } from './tags';

// The fixtures name each slide's class in a `_class` comment; the reader is the test's own (a host passes its engine's).
const commentClassReader: SlideClassReader = (src) => findDirectiveComment(src, 'class')?.body.trim() ?? '';

import type { LensRegistry } from './types';

// A small slice of the real dist/docs/layouts.json classifications.
const CATALOG = catalogFromLayouts([
	{ name: 'title', bucket: 'anchor', purpose: 'anchor', frame: 'bookend' },
	{ name: 'closing', bucket: 'anchor', purpose: 'anchor', frame: 'bookend' },
	{ name: 'divider', bucket: 'anchor', purpose: 'anchor', frame: 'divider' },
	{ name: 'kpi', bucket: 'evidence', purpose: 'evidence', frame: 'ledger' },
	{ name: 'stats', bucket: 'evidence', purpose: 'evidence', frame: 'stack' },
	{ name: 'big-number', bucket: 'statement', purpose: 'statement', frame: 'canvas' },
	{ name: 'content', bucket: 'statement', purpose: 'statement', frame: 'canvas' },
	{ name: 'wifi', bucket: 'connect', purpose: 'statement', frame: 'panel' },
	{ name: 'list-steps', bucket: 'progression', purpose: 'progression', frame: 'timeline' },
	{ name: 'decision', bucket: 'comparison', purpose: 'comparison', frame: 'canvas' },
	{ name: 'chart', bucket: 'chart', purpose: 'evidence', frame: 'canvas' },
]);

const REG: LensRegistry = {
	default: 'full',
	lenses: [
		{ id: 'full', label: 'Full deck', base: 'all' },
		{ id: 'brief', label: 'Bottom line', base: 'none' },
		{ id: 'ask', label: 'The ask', base: 'none', single: true },
		{ id: 'story', label: 'The story', base: 'none' },
		{ id: 'evidence', label: 'Show the work', base: 'all' },
	],
};

const cls = (name: string) => `<!-- _class: ${name} -->\n# ${name}`;
const members = (s: ReturnType<typeof suggestMembership>, lens: string) => s.filter((x) => x.lensId === lens).map((x) => x.index);

describe('suggestMembership — the deterministic, no-AI heuristics', () => {
	const deck = ['title', 'content', 'kpi', 'wifi', 'list-steps', 'chart', 'divider', 'closing'].map(cls);
	const s = suggestMembership(deck, REG, CATALOG, commentClassReader);

	it('brief = bookend frame + statements + headline metrics, minus connect logistics', () => {
		// title(0) closing(7) frame; content(1) statement; kpi(2) metric. wifi(3) is statement BUT connect → excluded.
		expect(members(s, 'brief').sort((a, b) => a - b)).toEqual([0, 1, 2, 7]);
	});
	it('reads each slide through the host\'s class reader when one is passed', () => {
		const rec = (name: string) => `<!-- @meta{layout=${name}} -->\n# ${name}`;
		const recDeck = ['title', 'content', 'kpi', 'wifi', 'list-steps', 'chart', 'divider', 'closing'].map(rec);
		// The default reads only `_class`, so a record deck is bare markdown to it.
		expect(suggestMembership(recDeck, REG, CATALOG, commentClassReader)).toEqual([]);
		const fromRecord = (src: string) => /layout=([a-z-]+)/.exec(src)?.[1] ?? '';
		expect(suggestMembership(recDeck, REG, CATALOG, fromRecord)).toEqual(s);
		expect(suggestMembership(deck, REG, CATALOG, commentClassReader)).toEqual(s);
	});
	it('ask picks exactly one slide — the last closing', () => {
		expect(members(s, 'ask')).toEqual([7]);
	});
	it('ask emits nothing when no candidate exists (never a low-confidence guess)', () => {
		const bland = suggestMembership([cls('content'), cls('chart')], REG, CATALOG, commentClassReader);
		expect(members(bland, 'ask')).toEqual([]);
	});
	it('story = anchors (incl. divider) + progression + the first non-anchor', () => {
		// title(0) closing(7) divider(6) anchors; list-steps(4) progression; content(1) is first non-anchor.
		expect(members(s, 'story').sort((a, b) => a - b)).toEqual([0, 1, 4, 6, 7]);
	});
	it('evidence proposes EXCLUSIONS: decoration, connect logistics, dividers', () => {
		const ev = s.filter((x) => x.lensId === 'evidence');
		expect(ev.every((x) => x.member === false)).toBe(true);
		expect(ev.map((x) => x.index).sort((a, b) => a - b)).toEqual([3, 6]); // wifi(3) connect, divider(6)
	});
	it('is deterministic — same catalog in, same proposals out', () => {
		expect(suggestMembership(deck, REG, CATALOG, commentClassReader)).toEqual(s);
	});
	it('a custom lens with no built-in rule gets no suggestions', () => {
		const withCustom: LensRegistry = { ...REG, lenses: [...REG.lenses, { id: 'legal', label: 'Legal', base: 'none' }] };
		expect(suggestMembership(deck, withCustom, CATALOG, commentClassReader).some((x) => x.lensId === 'legal')).toBe(false);
	});
});
