// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const deleted: string[] = [];
vi.mock('./theme-library', () => ({ deleteStudioTheme: async (id: string) => void deleted.push(`theme:${id}`) }));
vi.mock('./media-store', () => ({
	deleteMedia: async (id: string) => {
		if (id === 'broken') throw new Error('refused');
		deleted.push(`media:${id}`);
	},
}));

const { clearStagedShelf, purgeStagedShelf, restoreShelfDelete, SHELF_STAGED_LS, stagedShelfIds, stageShelfDelete, takeShelfDelete } = await import('./library-staged-delete');

afterEach(() => {
	vi.useRealTimers();
	localStorage.clear();
	deleted.length = 0;
});

// design/editorial.md §Studio buttons that commit: a Library delete leaves the shelf at once and is purged only when
// its Undo window ends, or at the next boot when the tab closed inside it.
describe('Library staged delete', () => {
	it('hides a staged record by kind, and Undo brings it back once', () => {
		stageShelfDelete('theme', 't1');
		expect(stagedShelfIds('theme')).toEqual(new Set(['t1']));
		expect(stagedShelfIds('media').size).toBe(0);
		expect(restoreShelfDelete('theme', 't1')).toBe(true);
		expect(restoreShelfDelete('theme', 't1'), 'a second Undo finds nothing').toBe(false);
		expect(localStorage.getItem(SHELF_STAGED_LS)).toBeNull();
	});
	it('the purge and Undo race for one record: whichever claims it first wins', () => {
		stageShelfDelete('media', 'p1');
		expect(takeShelfDelete('media', 'p1')).toBe(true);
		expect(restoreShelfDelete('media', 'p1'), 'Undo after the purge claimed it').toBe(false);
	});
	it('a boot purges what a closed tab left staged, and keeps a failed one staged for the next boot', async () => {
		stageShelfDelete('theme', 't1');
		stageShelfDelete('media', 'p1');
		stageShelfDelete('media', 'broken');
		expect(await purgeStagedShelf()).toBe(2);
		expect(deleted).toEqual(['theme:t1', 'media:p1']);
		expect(stagedShelfIds('media')).toEqual(new Set(['broken']));
	});
	it('a boot leaves alone a record staged inside the window: another tab may still show its Undo', async () => {
		vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
		stageShelfDelete('theme', 'young');
		expect(await purgeStagedShelf(7000)).toBe(0);
		expect(stagedShelfIds('theme')).toEqual(new Set(['young']));
		vi.setSystemTime(1_000_000 + 7001);
		expect(await purgeStagedShelf(7000)).toBe(1);
		expect(deleted).toEqual(['theme:young']);
	});
	it('clearing the Library forgets every staged delete', () => {
		stageShelfDelete('media', 'p1');
		clearStagedShelf();
		expect(localStorage.getItem(SHELF_STAGED_LS)).toBeNull();
		expect(restoreShelfDelete('media', 'p1')).toBe(false);
	});
	it('reads a corrupt stored list as empty', () => {
		localStorage.setItem(SHELF_STAGED_LS, '{not json');
		expect(stagedShelfIds('theme').size).toBe(0);
		stageShelfDelete('theme', 't2');
		expect(stagedShelfIds('theme')).toEqual(new Set(['t2']));
	});
});
