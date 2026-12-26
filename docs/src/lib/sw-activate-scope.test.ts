// @vitest-environment node
// Gate for the service worker's ACTIVATE cleanup (docs/public/sw.js). It deletes this worker's stale caches and
// nothing else: the origin's Cache Storage also holds the on-device models (`transformers-cache`, about 80 MB for
// the voice; `webllm/model-cache`), and the old "delete everything not current" rule wiped them on every worker
// update. engineering/decisions/2026-10-29-studio-activity-audit.md §5.
//
// Loads the REAL sw.js into a sandbox with mocked caches and self, like sw-version-evict.test.ts.

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';


class MockCache {
	async add() {}
	async delete() {
		return true;
	}
}

async function activateWith(names: string[]): Promise<string[]> {
	const store = new Map(names.map((n) => [n, new MockCache()]));
	const caches = {
		keys: async () => [...store.keys()],
		open: async (n: string) => {
			if (!store.has(n)) store.set(n, new MockCache());
			return store.get(n);
		},
		delete: async (n: string) => store.delete(n),
	};
	const handlers = runSw(caches, () => Promise.reject(new Error('offline')));
	let done: unknown;
	handlers.activate({ waitUntil: (p: unknown) => (done = p) });
	await done;
	return [...store.keys()].sort();
}

describe('sw.js — activate deletes only its own stale caches', () => {
	it('keeps the on-device model caches', async () => {
		const left = await activateWith(['feybon-v1-pages', 'feybon-v1-assets', 'transformers-cache', 'webllm/model-cache']);
		expect(left).toContain('transformers-cache');
		expect(left).toContain('webllm/model-cache');
	});

	it('still deletes a stale cache of its own', async () => {
		const left = await activateWith(['feybon-v0-pages', 'feybon-v0-assets', 'feybon-v1-pages']);
		expect(left).not.toContain('feybon-v0-pages');
		expect(left).not.toContain('feybon-v0-assets');
		expect(left).toContain('feybon-v1-pages');
	});
});

describe('sw.js — activate retires the pages the site no longer serves', () => {
	it('drops the cached copy of every retired route, /studio/ among them, from the pages cache', async () => {
		const { RETIRED_ROUTES } = await import('./discovery.mjs');
		const deleted: string[] = [];
		const pages = { add: async () => {}, delete: async (u: string) => {
			deleted.push(u);
			return true;
		} };
		const caches = { keys: async () => ['feybon-v1-pages'], open: async () => pages, delete: async () => true };
		const handlers = runSw(caches, () => Promise.reject(new Error('offline')));
		let done: unknown;
		handlers.activate({ waitUntil: (p: unknown) => (done = p) });
		await done;
		expect(deleted.sort()).toEqual([...RETIRED_ROUTES].sort());
	});
});
