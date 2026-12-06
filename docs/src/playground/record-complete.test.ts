// @vitest-environment node
// Completion inside a slide record (`<!-- @meta{layout=cards-grid, footer=Q3} -->`, record note step 3): the record-side twin of
// the `_class:` completer, so a record slide completes as a directive slide does.
import { describe, expect, it } from 'vitest';
import { recordOptions } from './complete.js';
import { RECORD_FIELDS, RECORD_VALUES } from './grammar-vocab.js';
import { recordCompletion } from './slide-context.js';

const CATALOG = [
	{ name: 'cards-grid', bucket: 'inventory', variants: ['compact', 'wide'] },
	{ name: 'kpi', bucket: 'evidence', variants: [] },
	// A saved local component: the door does not read it bare (it is not a catalog layout), so it applies as `layout=`.
	{ name: 'my-band', bucket: 'local', variants: [] },
];
const labels = (o: Array<{ label: string }>) => o.map((x) => x.label);

describe('recordCompletion: where the cursor sits in a record', () => {
	it('a field name after `{` or a comma', () => {
		expect(recordCompletion('<!-- @meta{')).toEqual({ kind: 'field', from: 11, typed: '', fields: [] });
		expect(recordCompletion('<!-- @meta{layout=cards-grid, fo')).toEqual({ kind: 'field', from: 30, typed: 'fo', fields: ['layout'] });
	});
	it('a value after `name=`, with the record so far', () => {
		expect(recordCompletion('<!-- @meta{layout=cards-grid, variant=co')).toMatchObject({ kind: 'value', name: 'variant', typed: 'co', record: { layout: 'cards-grid' } });
		expect(recordCompletion('<!-- @meta{class="cards-grid dar')).toMatchObject({ kind: 'value', name: 'class', typed: 'dar', prior: ['cards-grid'] });
	});
	it('a comma or brace inside quotes is the value’s; a closed record or a non-record is nothing', () => {
		expect(recordCompletion('<!-- @meta{footer="Q3, review", hea')).toMatchObject({ kind: 'field', typed: 'hea', fields: ['footer'] });
		expect(recordCompletion('<!-- @meta{layout=cards-grid} ')).toBeNull();
		expect(recordCompletion('<!-- _class: ca')).toBeNull();
		// The bare spelling is retired (owner, 2026-11-22): the editor does not complete inside it, so it does not teach it.
		expect(recordCompletion('<!-- {')).toBeNull();
		expect(recordCompletion('<!-- {layout=ca')).toBeNull();
		expect(recordCompletion('# Heading {')).toBeNull();
	});
});

describe('recordOptions: what it offers', () => {
	it('fields: the typed class fields, the registers, the directive keys and the pane fields, minus those set', () => {
		const all = labels(recordOptions(recordCompletion('<!-- @meta{'), CATALOG, []));
		for (const f of ['variant', 'finish', 'headline-align', 'icon', 'footer', 'focus-style', 'pane', 'carry']) expect(all).toContain(f);
		// A record holds settings only; the notes are their own comments (engineering/decisions/2026-11-20-four-notes.md).
		for (const f of ['note', 'say', 'describe', 'reader', 'alt', 'handout']) expect(all).not.toContain(f);
		expect(labels(recordOptions(recordCompletion('<!-- @meta{layout=cards-grid, '), CATALOG, []))).not.toContain('layout');
		// The layout is offered as its bare word (LFM §2.3), never as `layout=`, and the components come first.
		const fields = new Set(RECORD_FIELDS.map((f) => f.name));
		fields.delete('layout');
		expect(all).toEqual([...CATALOG.map((c) => c.name), ...fields]);
		expect(recordOptions(recordCompletion('<!-- @meta{'), CATALOG, [])[0]).toMatchObject({ label: 'cards-grid', apply: 'cards-grid' });
		expect(recordOptions(recordCompletion('<!-- @meta{'), CATALOG, []).find((o: { label: string }) => o.label === 'my-band')).toMatchObject({ apply: 'layout=my-band' });
		// Without a catalog there are no bare words to offer, so `layout=` stays.
		expect(labels(recordOptions(recordCompletion('<!-- @meta{'), [], []))).toContain('layout');
	});
	it('fields: a bare layout word is the layout, so no component and no `layout=` is offered after it', () => {
		const after = labels(recordOptions(recordCompletion('<!-- @meta{cards-grid, '), CATALOG, []));
		expect(after).not.toContain('layout');
		for (const c of CATALOG) expect(after).not.toContain(c.name);
		expect(after).toContain('variant');
	});
	it('values: components for layout, that layout’s variants, a register’s own words', () => {
		expect(labels(recordOptions(recordCompletion('<!-- @meta{layout='), CATALOG, []))).toEqual(expect.arrayContaining(['cards-grid', 'kpi']));
		expect(labels(recordOptions(recordCompletion('<!-- @meta{layout=cards-grid, variant='), CATALOG, []))).toEqual(['compact', 'wide']);
		expect(labels(recordOptions(recordCompletion('<!-- @meta{cards-grid, variant='), CATALOG, []))).toEqual(['compact', 'wide']);
		expect(labels(recordOptions(recordCompletion('<!-- @meta{headline-align='), CATALOG, []))).toEqual((RECORD_VALUES as Record<string, string[]>)['headline-align']);
		expect(labels(recordOptions(recordCompletion('<!-- @meta{focus-style=ri'), CATALOG, []))).toContain('ring');
		expect(recordOptions(recordCompletion('<!-- @meta{footer=Q'), CATALOG, [])).toEqual([]);
	});
});
