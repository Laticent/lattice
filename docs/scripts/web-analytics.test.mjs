// Unit tests for scripts/web-analytics.mjs: the loader run against each hostname it can meet, the injector, and one run
// of the step on a tiny fixture site.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BEACON_SRC, BEACON_SRI, LOADER_TAG, loaderSource, loaderState, SITE_TOKENS, withLoader } from './web-analytics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Run the loader as a page on `hostname` would. Returns the scripts it appended to <head> and the `window.__cfBeacon`
 *  it left, which every copy of the beacon merges over its own config. */
function run(hostname, { webdriver = false } = {}) {
	const appended = [];
	const window = {};
	const document = {
		createElement: (tag) => {
			const attrs = {};
			return { tag, attrs, setAttribute: (k, v) => (attrs[k] = v) };
		},
		head: { appendChild: (el) => appended.push(el) },
	};
	vm.runInNewContext(loaderSource(), { location: { hostname }, navigator: { webdriver }, document, window, JSON });
	return { appended, preset: window.__cfBeacon };
}
const runLoader = (hostname, opts) => run(hostname, opts).appended;

const page = (head = '', body = '') => `<!doctype html><html><head><meta charset="utf-8"><title>t</title>${head}</head><body>${body}</body></html>`;

describe('the loader', () => {
	it('starts one beacon on each production hostname, with that site’s token and one count per load', () => {
		for (const [host, token] of Object.entries(SITE_TOKENS)) {
			const [s, ...more] = runLoader(host);
			expect(more).toEqual([]);
			expect(s.tag).toBe('script');
			expect(s.src).toBe(BEACON_SRC);
			expect(s.integrity).toBe(BEACON_SRI);
			expect(s.crossOrigin).toBe('anonymous');
			expect(JSON.parse(s.attrs['data-cf-beacon'])).toEqual({ token, spa: false });
		}
		expect(Object.keys(SITE_TOKENS)).toEqual(['feybon.com', 'feybon.studio']);
		expect(new Set(Object.values(SITE_TOKENS)).size).toBe(2);
		for (const token of Object.values(SITE_TOKENS)) expect(token).toMatch(/^[0-9a-f]{32}$/);
	});

	it('sends each site to the Web Analytics site the account can read, never the token Pages injected', () => {
		// The account's sites (rum/site_info/list, read 2026-12-26): feybon.com site_tag 6a38c960…, feybon.studio
		// site_tag 9b612f79…. Pages' token 897da367… reports to a site that list does not hold, so its counts are unreadable.
		expect(SITE_TOKENS).toEqual({ 'feybon.com': '232a3717464f4bb7882b7041dd26bba3', 'feybon.studio': '06e6f4cca8654b07ad0bc4c2d3791137' });
		expect(Object.values(SITE_TOKENS)).not.toContain('897da3677cfa478daa6291554e2e9e4b');
	});

	it('does nothing anywhere else: the desktop app, a preview, a local build, a lookalike host', () => {
		for (const host of [
			'tauri.localhost',
			'localhost',
			'127.0.0.1',
			'',
			'pr-12.feybon-docs.pages.dev',
			'feybon-studio.pages.dev',
			'www.feybon.com',
			'feybon.com.evil.example',
			'evilfeybon.com',
			'feybon.org',
			'constructor',
			'__proto__',
		])
			expect(runLoader(host), host).toEqual([]);
	});

	it('does nothing in an automated browser, so our own live checks against production are not counted', () => {
		for (const host of Object.keys(SITE_TOKENS)) expect(runLoader(host, { webdriver: true }), host).toEqual([]);
	});

	it('makes any other copy of the beacon (the one Pages injects) count once, with our token and spa:false', () => {
		for (const [host, token] of Object.entries(SITE_TOKENS)) expect(run(host).preset).toEqual({ token, spa: false });
	});

	it('stops every copy of the beacon off the counted hosts and in an automated browser', () => {
		for (const host of ['www.feybon.studio', 'localhost', 'pr-12.feybon-docs.pages.dev', '']) expect(run(host).preset, host).toEqual({ load: 'single' });
		for (const host of Object.keys(SITE_TOKENS)) expect(run(host, { webdriver: true }).preset, host).toEqual({ load: 'single' });
	});

	it('pins the beacon by its versioned URL and a SHA-512', () => {
		expect(BEACON_SRC).toMatch(/^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/v[0-9a-f]{40,}$/);
		expect(BEACON_SRI).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
	});

	it('is plain ES5 that names the beacon by its exact URL, which csp.mjs keys its allowance on', () => {
		const src = loaderSource();
		expect(src).not.toMatch(/=>|\bconst\b|\blet\b|`/);
		expect(src).toContain(JSON.stringify(BEACON_SRC));
		expect(LOADER_TAG).toBe(`<script data-feybon-analytics>${src}</script>`);
		expect(src).not.toMatch(/</);
	});
});

describe('withLoader', () => {
	it('puts one loader at the end of <head>, and a re-run changes nothing', () => {
		const once = withLoader(page('<link rel="x">'));
		expect(once).toBe(page(`<link rel="x">${LOADER_TAG}`));
		expect(withLoader(once)).toBe(once);
		expect(loaderState(once)).toEqual({ count: 1, current: true, wanted: true });
	});

	it('replaces a stale loader rather than adding a second', () => {
		const stale = page('<script data-feybon-analytics>old()</script>');
		const next = withLoader(stale);
		expect(next).toBe(page(LOADER_TAG));
		expect(loaderState(stale)).toEqual({ count: 1, current: false, wanted: true });
	});

	it('leaves a redirect stub alone: its target counts the visit', () => {
		const stub = page('<meta http-equiv="refresh" content="0;url=/x/">');
		expect(withLoader(stub)).toBe(stub);
		expect(loaderState(stub).wanted).toBe(false);
	});

	it('leaves a document without a <head> alone', () => {
		expect(withLoader('<p>fragment</p>')).toBe('<p>fragment</p>');
	});
});

describe('the step on a fixture site', () => {
	it('writes every page, skips stubs and the engine tree, and a re-run changes nothing', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-wa-'));
		try {
			const write = (rel, html) => {
				fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true });
				fs.writeFileSync(path.join(dist, rel), html);
			};
			write('index.html', page());
			write('docs/a/index.html', page());
			write('old/index.html', page('<meta http-equiv="refresh" content="0;url=/docs/a/">'));
			write('playground/v/abc123/feybon-sandbox.html', page());
			write('_astro/x.html', page());
			const run = () => spawnSync(process.execPath, [path.join(HERE, 'web-analytics.mjs'), `--dist=${dist}`], { encoding: 'utf8' });
			const first = run();
			expect(first.status, first.stderr).toBe(0);
			expect(first.stdout).toMatch(/wrote the beacon loader on 2 page\(s\); 1 left without it/);
			const read = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8');
			expect(read('index.html')).toContain(LOADER_TAG);
			expect(read('docs/a/index.html')).toContain(LOADER_TAG);
			expect(read('old/index.html')).not.toContain('data-feybon-analytics');
			expect(read('playground/v/abc123/feybon-sandbox.html')).not.toContain('data-feybon-analytics');
			expect(read('_astro/x.html')).not.toContain('data-feybon-analytics');
			const before = read('index.html');
			expect(run().status).toBe(0);
			expect(read('index.html')).toBe(before);
			const check = () => spawnSync(process.execPath, [path.join(HERE, 'web-analytics.mjs'), '--check', `--dist=${dist}`], { encoding: 'utf8' });
			expect(check().stdout).toMatch(/verified the beacon loader on 2 page/);
			// A page a later step added, and a stub that gained a loader, fail the check, which writes nothing.
			write('late/index.html', page());
			write('old/index.html', page(`<meta http-equiv="refresh" content="0;url=/docs/a/">${LOADER_TAG}`));
			const bad = check();
			expect(bad.status).toBe(1);
			expect(bad.stderr).toMatch(/late\/index\.html: 0 loader/);
			expect(bad.stderr).toMatch(/old\/index\.html: a redirect stub carries a loader/);
			expect(read('late/index.html')).not.toContain('data-feybon-analytics');
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});
});
