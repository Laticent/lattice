import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askToKeepStorage, STORAGE_REFUSAL_WARNED_LS, STORAGE_REFUSED_EVENT } from './storage-durability';

// The browser's answer to persist() is read, and a refusal is reported once ever (#3782 B1, #3526).
describe('askToKeepStorage', () => {
	let refusals: number;
	// The shell cancels the event when it shows the warning; `told` = false plays a shell that could not (a dialog was open).
	let told: boolean;
	const count = (e: Event) => {
		refusals++;
		if (told) e.preventDefault();
	};
	const stubPersist = (persist: unknown) => vi.stubGlobal('navigator', { ...navigator, storage: persist === undefined ? undefined : { persist } });

	beforeEach(() => {
		refusals = 0;
		told = true;
		localStorage.clear();
		window.addEventListener(STORAGE_REFUSED_EVENT, count);
	});
	afterEach(() => {
		window.removeEventListener(STORAGE_REFUSED_EVENT, count);
		vi.unstubAllGlobals();
	});

	it('reports a refusal, once ever', async () => {
		stubPersist(async () => false);
		expect(await askToKeepStorage()).toBe(false);
		expect(await askToKeepStorage()).toBe(false);
		expect(refusals).toBe(1);
		expect(localStorage.getItem(STORAGE_REFUSAL_WARNED_LS)).not.toBeNull();
	});

	it('says nothing when the browser keeps the storage', async () => {
		stubPersist(async () => true);
		expect(await askToKeepStorage()).toBe(true);
		expect(refusals).toBe(0);
		expect(localStorage.getItem(STORAGE_REFUSAL_WARNED_LS)).toBeNull();
	});

	it('says nothing where there is no API, or the ask fails', async () => {
		stubPersist(undefined);
		expect(await askToKeepStorage()).toBeNull();
		stubPersist(async () => {
			throw new Error('SecurityError');
		});
		expect(await askToKeepStorage()).toBeNull();
		expect(refusals).toBe(0);
	});

	it('leaves the report for a later ask when told not to warn', async () => {
		stubPersist(async () => false);
		expect(await askToKeepStorage({ warn: false })).toBe(false);
		expect(refusals).toBe(0);
		expect(await askToKeepStorage()).toBe(false);
		expect(refusals).toBe(1);
	});

	it('tries again when nobody could tell the person', async () => {
		stubPersist(async () => false);
		told = false;
		expect(await askToKeepStorage()).toBe(false);
		expect(localStorage.getItem(STORAGE_REFUSAL_WARNED_LS)).toBeNull();
		told = true;
		expect(await askToKeepStorage()).toBe(false);
		expect(refusals).toBe(2);
		expect(localStorage.getItem(STORAGE_REFUSAL_WARNED_LS)).not.toBeNull();
	});

	it('stays quiet on a refusal it already reported on an earlier visit', async () => {
		localStorage.setItem(STORAGE_REFUSAL_WARNED_LS, '1');
		stubPersist(async () => false);
		expect(await askToKeepStorage()).toBe(false);
		expect(refusals).toBe(0);
	});
});
