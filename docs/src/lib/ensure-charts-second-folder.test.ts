// @vitest-environment-options { "url": "https://example.test/" }
// The charts' second folder (#4786), with the build's modules stood in for: which addresses are asked for, and what stays loaded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordEngineUrl, resetEngineBase } from './engine-base';
import { allowSecondTries, engineCameFrom, resetEngineFolders } from './engine-module';
import { __setChartImportForTests, ensureCalloutLayer, ensureCharts, resetChartLoads } from './ensure-charts';

const ENGINE = 'https://example.test/playground/v/abc123/esm/engine.js';
let asked: string[] = [];
let lost: (path: string) => boolean = () => false;

beforeEach(() => {
	resetEngineFolders();
	resetEngineBase();
	resetChartLoads();
	recordEngineUrl(ENGINE);
	engineCameFrom(ENGINE);
	asked = [];
	lost = () => false;
	vi.stubGlobal('fetch', async () => new Response('{"entries":{}}'));
	Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: {} } });
	__setChartImportForTests(async (href) => {
		const path = href.replace(/^.*\/playground\//, '').replace('/abc123/esm', '');
		asked.push(path);
		if (lost(path)) throw new TypeError('Importing a module script failed.');
	});
});
afterEach(() => {
	__setChartImportForTests(null);
	vi.unstubAllGlobals();
	Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('a lost chart', () => {
	it('comes from a second folder, and the charts that work stay', async () => {
		await ensureCharts(['pie']);
		lost = (path) => path === 'v/chart-funnel.js';
		await ensureCharts(['pie', 'funnel']);
		expect(asked).toEqual(['v/chart-pie.js', 'v/chart-funnel.js', 'r1e0/v/chart-funnel.js']);
	});

	it('that is gone for good breaks no other chart', async () => {
		await ensureCharts(['pie']);
		lost = () => true;
		await expect(ensureCharts(['funnel'])).rejects.toMatchObject({ name: 'ChunkLoadError' });
		await ensureCharts(['pie']);
	});

	it('gets one second try, however many previews and edits want it, and one more after Retry', async () => {
		lost = () => true;
		await Promise.allSettled(Array.from({ length: 8 }, () => ensureCharts(['bar', 'pie'])));
		for (let i = 0; i < 20; i++) await ensureCharts(['bar']).catch(() => {});
		expect(new Set(asked.filter((path) => path.startsWith('r')).map((path) => path.split('/')[0]))).toHaveLength(1);
		allowSecondTries();
		lost = (path) => path.startsWith('v/');
		await ensureCharts(['bar']);
		expect(asked.at(-1)).toMatch(/^r\d+e0\/v\/chart-bar\.js$/);
	});
});

describe('the callout layer', () => {
	it('is loaded beside the charts of each folder', async () => {
		await ensureCharts(['pie']);
		lost = (path) => path === 'v/chart-bar.js';
		await ensureCharts(['bar']);
		asked = [];
		await ensureCalloutLayer(true);
		expect(asked).toEqual(['v/callout-place.js', 'r1e0/v/callout-place.js']);
	});

	it('takes its charts along when it is lost itself', async () => {
		await ensureCharts(['pie']);
		asked = [];
		lost = (path) => path === 'v/callout-place.js';
		await ensureCalloutLayer(true);
		expect(asked).toEqual(['v/callout-place.js', 'r1e0/v/callout-place.js', 'r1e0/v/chart-pie.js']);
		asked = [];
		await ensureCalloutLayer(true);
		await ensureCharts(['bar']);
		expect(asked).toEqual(['r1e0/v/chart-bar.js']);
	});

	it('that is gone for good leaves the charts without a callout as they were', async () => {
		await ensureCharts(['pie']);
		lost = (path) => path.endsWith('callout-place.js');
		await expect(ensureCalloutLayer(true)).rejects.toMatchObject({ name: 'ChunkLoadError' });
		asked = [];
		await ensureCharts(['pie']);
		expect(asked).toEqual([]);
	});
});
