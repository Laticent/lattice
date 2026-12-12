// The font-subset pool: one face that will not subset fails that face alone. Before this held, the worker reported a
// face's failure as an `error`, the pool (lib/worker-pool.js) broke on it, and every later face in the export lost its
// subset: a PDF drew the rest of its words as pictures (found by the checker on the Studio CSP slice).
import { afterEach, describe, expect, it, vi } from 'vitest';

class FakeWorker {
	onmessage: ((e: { data: unknown }) => void) | null = null;
	postMessage({ id, job, text }: { id: number; job: string; text: string }) {
		const reply = job === 'face' && text === 'bad' ? { id, failed: 'harfbuzz: subset failed' } : { id, bytes: new Uint8Array([1, 2, 3]) };
		queueMicrotask(() => this.onmessage?.({ data: reply }));
	}
	terminate() {}
}

describe('font-subset pool', () => {
	afterEach(() => vi.unstubAllGlobals());
	it('fails a face that will not subset, and still subsets the next one', async () => {
		vi.stubGlobal('Worker', FakeWorker);
		vi.resetModules();
		const { subsetFace } = await import('./font-subset-pool.js');
		await expect(subsetFace(new Uint8Array([0]), 'bad')).rejects.toThrow(/subset failed/);
		await expect(subsetFace(new Uint8Array([0]), 'good')).resolves.toEqual(new Uint8Array([1, 2, 3]));
	});
});
