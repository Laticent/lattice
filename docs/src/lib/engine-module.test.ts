// @vitest-environment-options { "url": "https://example.test/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordEngineUrl, resetEngineBase } from './engine-base';
import { allowSecondTries, engineCameFrom, engineModuleBase, resetEngineFolders, withSecondFolder } from './engine-module';
import { __setEngineImportForTests, ensureEngine } from './load-engine';

// The engine's second folder (#4786): a module that failed is asked for once more where every file it imports is new to the page.
const HASH = 'https://example.test/playground/v/abc123/';
const ENGINE = `${HASH}esm/engine.js`;
const r = (n: number) => ENGINE.replace('/v/', `/r${n}/v/`);

const worker = (controller: object | null) => Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller } });
/** Load what `answers` says is there, and list every address asked for. */
const loader = (answers: (href: string) => boolean) => {
	const asked: string[] = [];
	const load = (href: string) => {
		asked.push(href);
		return answers(href) ? Promise.resolve(href) : Promise.reject(new TypeError('Importing a module script failed.'));
	};
	return { asked, load };
};

beforeEach(() => {
	resetEngineFolders();
	resetEngineBase();
	worker({});
});
afterEach(() => {
	__setEngineImportForTests(null);
	delete (window as unknown as { FeybonPlayground?: object }).FeybonPlayground;
	Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('withSecondFolder', () => {
	it('asks the plain address alone when that works', async () => {
		const { asked, load } = loader(() => true);
		await expect(withSecondFolder(ENGINE, load)).resolves.toBe(ENGINE);
		expect(asked).toEqual([ENGINE]);
	});

	it('asks once more, and after that only when the person asks, in a folder never used before', async () => {
		const { asked, load } = loader((href) => href === r(2));
		await expect(withSecondFolder(ENGINE, load)).rejects.toThrow();
		await expect(withSecondFolder(ENGINE, load)).rejects.toThrow();
		expect(asked).toEqual([ENGINE, r(1), ENGINE]);
		allowSecondTries();
		await expect(withSecondFolder(ENGINE, load)).resolves.toBe(r(2));
	});

	it('asks in other folders after a reload, because Safari still remembers what failed before it', async () => {
		vi.useFakeTimers();
		const page = async () => {
			vi.advanceTimersByTime(500);
			vi.resetModules();
			const { asked, load } = loader(() => false);
			await expect((await import('./engine-module')).withSecondFolder(ENGINE, load)).rejects.toThrow();
			return asked[1];
		};
		const before = await page();
		const after = await page();
		vi.useRealTimers();
		expect(before).toMatch(/\/playground\/r\d+\/v\//);
		expect(after).toMatch(/\/playground\/r\d+\/v\//);
		expect(after).not.toBe(before);
	});

	it('has no second folder without a service worker in charge, or for another address', async () => {
		const { asked, load } = loader(() => false);
		await expect(withSecondFolder('https://example.test/_astro/x.js', load)).rejects.toThrow();
		worker(null);
		await expect(withSecondFolder(ENGINE, load)).rejects.toThrow();
		Reflect.deleteProperty(navigator, 'serviceWorker');
		await expect(withSecondFolder(ENGINE, load)).rejects.toThrow();
		expect(asked).toEqual(['https://example.test/_astro/x.js', ENGINE, ENGINE]);
	});

	it('names the folder of the running engine once there is one, so what loads later joins that engine', async () => {
		const { asked, load } = loader(() => false);
		const lint = ENGINE.replace('engine.js', 'lint.js');
		await expect(withSecondFolder(lint, load)).rejects.toThrow();
		engineCameFrom(ENGINE);
		allowSecondTries();
		await expect(withSecondFolder(lint, load)).rejects.toThrow();
		engineCameFrom(r(1));
		allowSecondTries();
		await expect(withSecondFolder(lint.replace('/v/', '/r1/v/'), load)).rejects.toThrow();
		expect(asked.filter((_, i) => i % 2).map((href) => /playground\/(.*)\/v\//.exec(href)?.[1])).toEqual(['r1', 'r2e0', 'r3e1']);
	});
});

describe('the engine', () => {
	const install = (answers: (href: string) => boolean) => {
		const { asked, load } = loader(answers);
		__setEngineImportForTests((href) => load(href).then(() => Object.assign(window, { FeybonPlayground: {} })));
		return asked;
	};

	it('comes from the second folder in the same call, and its charts from there too', async () => {
		const asked = install((href) => href === r(1));
		await ensureEngine(ENGINE);
		expect(asked).toEqual([ENGINE, r(1)]);
		expect(engineModuleBase()).toBe('https://example.test/playground/r1/v/abc123/');
		// Every surface that draws calls it again, with the plain address.
		await ensureEngine(ENGINE);
		expect(asked).toHaveLength(2);
		expect(engineModuleBase()).toBe('https://example.test/playground/r1/v/abc123/');
	});

	it('falls back to a new address for the entry alone, for a worker that does not know the folder', async () => {
		const asked = install((href) => href === `${ENGINE}?retry=1`);
		await expect(ensureEngine(ENGINE)).rejects.toThrow();
		await ensureEngine(ENGINE);
		expect(asked).toEqual([ENGINE, r(1), `${ENGINE}?retry=1`]);
		expect(engineModuleBase()).toBe(HASH);
	});

	it('names no folder before it is loaded', () => {
		expect(engineModuleBase()).toBeNull();
		recordEngineUrl(ENGINE);
		expect(engineModuleBase()).toBe(HASH);
	});
});
