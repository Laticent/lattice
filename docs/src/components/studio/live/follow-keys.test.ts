import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanView } from '@/lib/tavola/view';
import deckSettings from '../../../../../lib/core/deck-settings.js';
import { CONTENT_SWITCHES } from '../switch-controls';
import { FOCUS_ROWS, labelRowId, rowIdOf } from './follow-bus';
import { changedWords, describeMove, placeOf, placeWords, SECTIONS, settingsMoves, VIEW_KEYS, viewOf } from './follow-keys';

describe('follow keys', () => {
	it('keep only places from the declared lists, and flags', () => {
		const { view, dropped } = cleanView({ panel: 'chat', view: 'article', presenting: 'yes', asking: true, note: 'secret' }, VIEW_KEYS);
		expect(view).toEqual({ view: 'article', asking: true });
		expect(dropped.sort()).toEqual(['panel', 'presenting']);
	});

	it('write no panel as `none`, which is not the same as saying nothing', () => {
		expect(viewOf({ panel: null, view: 'compose', presenting: false })).toEqual({ panel: 'none', view: 'compose', presenting: false });
		expect(cleanView(viewOf({ panel: null, view: 'compose', presenting: false }), VIEW_KEYS).dropped).toEqual([]);
	});

	it('read a place from the view, else from the older `doing`, else nothing', () => {
		expect(placeOf({ panel: 'coach', view: 'article' }, { panel: 'live', view: 'compose', presenting: false })).toEqual({ panel: 'coach', view: 'article' });
		expect(placeOf({ panel: 'none', view: 'compose' }, undefined)).toEqual({ panel: null, view: 'compose' });
		expect(placeOf({}, { panel: 'live', view: 'compose', presenting: false })).toEqual({ panel: 'live', view: 'compose' });
		// A view with only half the place is not a place: fall back rather than invent the other half.
		expect(placeOf({ panel: 'coach' }, { panel: 'live', view: 'compose', presenting: false })).toEqual({ panel: 'live', view: 'compose' });
		expect(placeOf({}, undefined)).toBeUndefined();
	});
});

describe('settings moves', () => {
	const here = (inspector: string | null, section: string | null) => ({ inspector, section });
	it('open the panel the leader has open, and its section, in that order', () => {
		expect(settingsMoves({ inspector: 'deck', section: 'brand' }, here('none', null))).toEqual([['inspector', 'deck'], ['section', 'brand']]);
	});
	it('move only the section when the panel already matches', () => {
		expect(settingsMoves({ inspector: 'deck', section: 'brand' }, here('deck', 'look'))).toEqual([['section', 'brand']]);
		expect(settingsMoves({ inspector: 'deck', section: 'brand' }, here('deck', 'brand'))).toEqual([]);
	});
	it('close the panel when the leader closes theirs, and send no section for a closed panel', () => {
		expect(settingsMoves({ inspector: 'none', section: 'brand' }, here('slide', 'notes'))).toEqual([['inspector', 'none']]);
	});
	it('say nothing about what the leader did not send, and nothing where no screen reports the panel', () => {
		expect(settingsMoves({}, here('deck', 'look'))).toEqual([]);
		expect(settingsMoves({ section: 'brand' }, here('deck', 'look'))).toEqual([]);
		expect(settingsMoves({ inspector: 'deck', section: 'brand' }, here(null, null))).toEqual([]);
	});
});

describe('describing a move', () => {
	const t = { panel: null, view: 'compose' } as const;
	it('names the panel and section, or the panel, or the view', () => {
		expect(describeMove(t, [['inspector', 'deck'], ['section', 'brand']])).toBe('opened Deck · Brand');
		expect(describeMove(t, [['section', 'notes']])).toBe('is in Asides');
		expect(describeMove({ panel: 'coach', view: 'compose' }, [])).toBe('opened Coach');
		expect(describeMove({ panel: null, view: 'article' }, [])).toBe('opened Read');
		expect(describeMove(t, [])).toBe('went back to the editor');
	});
});

describe('section ids', () => {
	const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
	const idsAfter = (src: string, marker: string) => {
		const start = src.indexOf(marker);
		const end = src.indexOf('\n\t];', start);
		return [...src.slice(start, end).matchAll(/^\t\t+value: '([a-z]+)',/gm)].map((m) => m[1]);
	};
	it('of the Deck and Slide panels are all on the list a view may carry', () => {
		const deck = idsAfter(read('StudioShell.tsx'), 'const deckSections:');
		const slide = idsAfter(read('SlideContext.tsx'), 'const sectionDefs:');
		expect(deck.length).toBeGreaterThanOrEqual(6);
		expect(slide.length).toBeGreaterThanOrEqual(5);
		for (const id of [...deck, ...slide]) expect(SECTIONS as readonly string[], `section "${id}" is not in SECTIONS`).toContain(id);
	});
});

describe('settings rows that can be marked', () => {
	const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
	const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	it('are exactly the rows the Studio writes by name, so a new row joins the list or is left out on purpose', () => {
		const rows = new Set<string>();
		for (const f of ['StudioShell.tsx', 'SlideContext.tsx']) for (const m of read(f).matchAll(/<(?:Field|TextRow|Row) label="([^"]+)"/g)) rows.add(labelRowId(m[1]));
		// A row that names its key follows by the key and its axis, not by its (translatable) label.
		for (const m of read('StudioShell.tsx').matchAll(/<(?:Field|TextRow)(?: key=\{[^}]+\})? setting="([^"]+)"(?: axis="([^"]+)"| (axis)=\{)?/g)) {
			if (m[3]) for (const axis of Object.keys(deckSettings.DECK_SETTINGS.find((r: { key: string }) => r.key === m[1])?.axisLabels ?? {})) rows.add(slug(`${m[1]} ${axis}`));
			else rows.add(slug(m[2] ? `${m[1]} ${m[2]}` : m[1]));
		}
		// Every literal a write label can start with, ternary arms included (`on ? 'Glossary off' :
		// 'Glossary on'`): a row named only inside a ternary used to escape this list and stop
		// broadcasting "changed". A trailing on/off is the toggle's state, not the row (see rowIdOf).
		for (const m of read('StudioShell.tsx').matchAll(/settingsWrite\(([^\n]*?),\s*(?:\(s\)|\(\)|s\s*=>|\{)/g)) {
			// A value inside `${…}` ('Theme default') is not a row name.
			for (const lit of m[1].replace(/\$\{[^}]*\}/g, '').matchAll(/[`'"]([^`'"$→]+?)\s*(?:→|[`'"]|\$)/g)) {
				const words = lit[1].trim().replace(/\s+(on|off)$/i, '');
				if (/^[A-Z]/.test(words)) rows.add(labelRowId(words));
			}
		}
		// The Content tab draws its rows from the switch table, so their labels are data, not literals.
		for (const sw of CONTENT_SWITCHES) rows.add(slug(sw.label));
		// Every Slide-panel edit goes through one generic label, "This slide": it names no row, so it is not one.
		rows.delete('this-slide');
		// The Deck pane's reset undoes the whole visit (2026-11-15-one-side-pane.md §3d): it names no row either.
		rows.delete('reset-deck-settings');
		expect([...FOCUS_ROWS].sort()).toEqual([...rows].sort());
	});

	it('reject a row that is not on the list, however it is spelled', () => {
		expect(rowIdOf('Card spectrum edge')).toBe('card-spectrum-edge');
		expect(rowIdOf('Header')).toBe('header');
		expect(rowIdOf('Progress Track off')).toBe('progress-track');
		expect(rowIdOf('Progress Track on')).toBe('progress-track');
		expect(rowIdOf('Amina’s secret plan')).toBeNull();
		expect(cleanView({ focus: 'amina-s-secret-plan' }, VIEW_KEYS).view).toEqual({});
		expect(cleanView({ focus: 'header', changed: { what: 'palette', n: 3 } }, VIEW_KEYS).view).toEqual({ focus: 'header', changed: { what: 'palette', n: 3 } });
	});

	it('keep the widest view Live sends within the limit, so no key is dropped for size', () => {
		const widest = {
			panel: 'library',
			view: 'foundry',
			presenting: false,
			asking: true,
			inspector: 'slide',
			section: 'comments',
			focus: 'hide-the-deck-s-tints',
			shown: 'setup',
			setupTab: 'models',
			changed: { what: 'card-spectrum-weight', n: 1_000_000 },
			present: { idx: 10_000, page: 10_000, lens: 'a'.repeat(128), hash: 'abcdef12' },
		};
		const { view, dropped } = cleanView(widest, VIEW_KEYS);
		expect(dropped).toEqual([]);
		expect(Object.keys(view)).toHaveLength(Object.keys(widest).length);
		// About 430 bytes at the time of writing, against a limit of 512.
		expect(new TextEncoder().encode(JSON.stringify(view)).length).toBeLessThan(470);
	});
});

describe('words for where someone is', () => {
	it('name the settings panel and section, or Setup and its tab, or nothing', () => {
		expect(placeWords({ inspector: 'deck', section: 'brand' })).toBe('in Deck · Brand');
		expect(placeWords({ inspector: 'slide' })).toBe('in Slide');
		expect(placeWords({ shown: 'setup', setupTab: 'models' })).toBe('in Settings · Models');
		expect(placeWords({ inspector: 'none' })).toBeNull();
	});
	it('name the row someone changed, never its value', () => {
		expect(changedWords({ changed: { what: 'color-mode', n: 2 } })).toBe('changed Color Mode');
		expect(changedWords({})).toBeNull();
	});
});
