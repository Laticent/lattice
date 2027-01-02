// @vitest-environment node
// The service worker saves the offline page with its two fonts (docs/public/sw.js, `saveOffline`). One font that fails
// must cost neither the page nor the other font.

import { expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

it('installs with the offline page and the other font when one font fails', async () => {
	const html = '<link rel="preload" href="/_astro/outfit.a1.woff2"><link rel="preload" href="/_astro/playfair.b2.woff2">';
	const saved: string[] = [];
	const cache = {
		add: async (u: string) => {
			if (u.includes('outfit')) throw new Error('offline');
			saved.push(u);
		},
		match: async (u: string) => (u === '/offline/' ? new Response(html) : undefined),
	};
	const handlers = runSw({ open: async () => cache, keys: async () => [] }, () => Promise.reject(new Error('offline')));
	let done: unknown;
	handlers.install({ waitUntil: (p: unknown) => (done = p) });
	await done;
	expect(saved).toEqual(['/offline/', '/_astro/playfair.b2.woff2']);
});
