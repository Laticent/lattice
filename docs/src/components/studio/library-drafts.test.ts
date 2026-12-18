import { beforeEach, describe, expect, it } from 'vitest';
import { clearDrafts, draftTime, dropDraft, keepDraft, LIBRARY_DRAFTS_LS, readDraft } from './library-drafts';

const base = { name: 'harbor', caption: 'A harbor at dawn', credit: '', taken: '' };

describe('library drafts', () => {
	beforeEach(() => localStorage.clear());

	it('keeps only the changed fields, and lays them over the record', () => {
		keepDraft('a1', base, { ...base, caption: 'The harbor at first light', credit: 'Ada' }, 1000);
		expect(readDraft('a1', base)).toEqual({ t: 1000, fields: { caption: 'The harbor at first light', credit: 'Ada' } });
	});

	it('leaves a field the record changed since to the record', () => {
		keepDraft('a1', base, { ...base, caption: 'Mine', credit: 'Ada' }, 1000);
		const changed = { ...base, caption: 'The chat wrote this' };
		expect(readDraft('a1', changed)).toEqual({ t: 1000, fields: { credit: 'Ada' } });
	});

	it('a form with no change keeps no draft and clears an old one', () => {
		keepDraft('a1', base, { ...base, credit: 'Ada' });
		keepDraft('a1', base, base);
		expect(readDraft('a1', base)).toBeNull();
		expect(localStorage.getItem(LIBRARY_DRAFTS_LS)).toBeNull();
	});

	it('drop and clear remove drafts', () => {
		keepDraft('a1', base, { ...base, credit: 'Ada' });
		keepDraft('a2', base, { ...base, credit: 'Bo' });
		dropDraft('a1');
		expect(readDraft('a1', base)).toBeNull();
		expect(readDraft('a2', base)).not.toBeNull();
		clearDrafts();
		expect(readDraft('a2', base)).toBeNull();
	});

	it('a damaged store reads as no draft', () => {
		localStorage.setItem(LIBRARY_DRAFTS_LS, '{not json');
		expect(readDraft('a1', base)).toBeNull();
		localStorage.setItem(LIBRARY_DRAFTS_LS, JSON.stringify({ a1: { t: 'x' } }));
		expect(readDraft('a1', base)).toBeNull();
	});

	it('shows the time as hours and minutes', () => {
		expect(draftTime(new Date(2026, 11, 15, 15, 42).getTime(), 'en-US')).toBe('3:42 PM');
	});
	it('keeps the time it was first kept', () => {
		keepDraft('a1', base, { ...base, credit: 'Ada' }, 1000);
		keepDraft('a1', base, { ...base, credit: 'Ada King' }, 5000);
		expect(readDraft('a1', base)).toEqual({ t: 1000, fields: { credit: 'Ada King' } });
	});
});
