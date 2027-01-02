// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYGROUND_LINES } from '../studio/tours/lines';
import { beats, STEPS } from './playground-tour.js';

// The Playground tour speaks from clips recorded ahead of time, found by exact text, and it flips
// Explore/Edit itself. Two promises: every spoken line has a recording, and a mode switch happens
// exactly where the mode changes.

describe('playground tour', () => {
	it('says only lines that have a recording', () => {
		for (const s of STEPS) expect(Object.values(PLAYGROUND_LINES), `"${s.say}" has no clip`).toContain(s.say);
	});

	it('every line in the table is used, so no clip is recorded for nothing', () => {
		const used = new Set(STEPS.map((s) => s.say));
		for (const text of Object.values(PLAYGROUND_LINES)) expect(used.has(text), `"${text}" is never said`).toBe(true);
	});

	it('inserts a silent switch beat only where the mode changes', () => {
		const switches = (start: 'read' | 'edit') => beats(start).filter((b) => (b as { instant?: boolean }).instant).length;
		// From Explore: read…read, edit (one switch), read again (a second). The unmoded steps stay put.
		expect(switches('read')).toBe(2);
		// From Edit: the first Explore step needs a switch too, so one more.
		expect(switches('edit')).toBe(3);
	});

	describe('names only what the screen shows', () => {
		const L = PLAYGROUND_LINES;
		const said = () => beats('read').flatMap((b) => (b as { say?: string }).say ?? []);
		/** A page with the given controls on screen; the rest are there, folded away. */
		const page = (on: { touch: boolean; palette: boolean; label: boolean }) => {
			vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && on.touch }));
			document.body.innerHTML = '<button aria-label="Palette"></button><button aria-label="Menu"></button><button class="tour-btn"><span class="tour-btn-label"></span></button>';
			const width = (sel: string, w: number) => {
				const el = document.querySelector(sel) as HTMLElement;
				el.getBoundingClientRect = () => ({ width: w }) as DOMRect;
			};
			width('[aria-label="Palette"]', on.palette ? 140 : 0);
			width('.tour-btn', 34);
			width('.tour-btn-label', on.label ? 28 : 0);
		};
		afterEach(() => {
			vi.unstubAllGlobals();
			document.body.innerHTML = '';
		});

		it('a desktop: arrow keys, the palette in the bar, the Tour button', () => {
			page({ touch: false, palette: true, label: true });
			expect(said()).toEqual([L.hello, L.mode, L.pick, L.walk, L.step, L.edit, L.galleries, L.setup, L.palette, L.close]);
		});

		it('a tablet: a swipe, the palette in the menu, the Tour button', () => {
			page({ touch: true, palette: false, label: true });
			expect(said()).toEqual([L.hello, L.mode, L.pick, L.walkTouch, L.step, L.edit, L.galleries, L.setup, L.paletteMenu, L.close]);
		});

		it('a phone: the Tour button is only its question mark', () => {
			page({ touch: true, palette: false, label: false });
			expect(said().slice(-2)).toEqual([L.paletteMenu, L.closeGlyph]);
		});
	});
});
