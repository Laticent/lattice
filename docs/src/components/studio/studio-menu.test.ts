import { describe, expect, it } from 'vitest';
import { STUDIO_MENU_LABEL, type StudioMenuRowId, studioMenu } from './studio-menu';

const rows = (g: ReturnType<typeof studioMenu>) => g.flatMap((x) => x.rows);
const ids = (g: ReturnType<typeof studioMenu>) => g.map((x) => x.id);

describe('studioMenu — one ☰ list at every width', () => {
	it('keeps the same Deck, Help and footer groups, most-used rows first, at every width', () => {
		for (const width of ['mobile', 'tablet', 'desktop'] as const) {
			const g = studioMenu({ width, tours: true });
			const tail = g.filter((x) => x.id !== 'here' && x.id !== 'tools');
			expect(tail.map((x) => x.id)).toEqual(['deck', 'help', 'footer']);
			expect(tail.find((x) => x.id === 'deck')?.rows).toEqual(['library', 'history', 'lenses', 'live']);
			// The footer is Settings with the light / dark toggle at its end; the theme lives in Settings only.
			expect(tail.find((x) => x.id === 'footer')?.rows).toEqual(['settings', 'mode']);
			expect(rows(g)).not.toContain('theme' as never);
		}
		expect(studioMenu({ width: 'tablet', tours: true }).find((x) => x.id === 'tools')?.rows).toEqual(['inspector', 'chat', 'coach']);
	});

	it('shows Tools only on the tablet, where neither the Craft rail nor the phone bar carries them', () => {
		expect(ids(studioMenu({ width: 'tablet', tours: true }))).toContain('tools');
		expect(ids(studioMenu({ width: 'desktop', tours: true }))).not.toContain('tools');
		expect(ids(studioMenu({ width: 'mobile', tours: true }))).not.toContain('tools');
	});

	it('hides a row while its control is inline: search on wide screens, Present and Share on the phone', () => {
		const phone = rows(studioMenu({ width: 'mobile', tours: true }));
		expect(phone).toContain('search');
		expect(phone).not.toContain('present');
		const wide = rows(studioMenu({ width: 'desktop', tours: true }));
		expect(wide).not.toContain('search');
		expect(wide.slice(0, 2)).toEqual(['present', 'share']);
	});

	it('offers the editor tools only on the phone, and only in the edit pane', () => {
		expect(rows(studioMenu({ width: 'mobile', tours: true, editPane: true, find: true }))).toEqual(expect.arrayContaining(['fix-all', 'find']));
		expect(rows(studioMenu({ width: 'mobile', tours: true, editPane: false, find: true }))).not.toContain('fix-all');
		expect(rows(studioMenu({ width: 'desktop', tours: true, editPane: true, find: true }))).not.toContain('fix-all');
	});

	it('drops Show me while no tour is on offer, and the shortcut list on the phone', () => {
		expect(rows(studioMenu({ width: 'desktop', tours: false }))).not.toContain('show-me');
		expect(rows(studioMenu({ width: 'mobile', tours: true }))).not.toContain('shortcuts');
		expect(rows(studioMenu({ width: 'desktop', tours: true }))).toContain('shortcuts');
	});

	it('names every row once, and calls the panels by their own titles', () => {
		const all = new Set<StudioMenuRowId>();
		for (const width of ['mobile', 'tablet', 'desktop'] as const) for (const r of rows(studioMenu({ width, tours: true, editPane: true, find: true }))) all.add(r);
		for (const r of all) expect(STUDIO_MENU_LABEL[r]).toBeTruthy();
		expect(STUDIO_MENU_LABEL.settings).toBe('Settings');
		expect(STUDIO_MENU_LABEL.inspector).toBe('Slide & deck');
		expect(new Set(Object.values(STUDIO_MENU_LABEL)).size).toBe(Object.keys(STUDIO_MENU_LABEL).length);
	});
});
