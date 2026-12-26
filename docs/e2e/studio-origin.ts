import type { Page } from '@playwright/test';
import { STUDIO_URL } from '../src/lib/studio-home.mjs';

/**
 * The site links the Studio on its own origin, https://feybon.studio/ (src/lib/studio-home.mjs), never a local
 * `/studio/`. A spec that follows such a link must not load the production Studio, so this answers every request to
 * that origin with a stub page and lets the spec read where the link went. Then it opens the local `/studio/` with the
 * same query, which is the page feybon.studio serves at its root (docs/scripts/stage-studio-origin.mjs).
 */
export async function stubStudioOrigin(page: Page): Promise<void> {
	await page.route(`${STUDIO_URL}**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>feybon.studio stub</title>' }));
}

/** The local Studio path for a feybon.studio URL: `https://feybon.studio/?x` → `/studio/?x`. */
export function localStudioPath(url: string): string {
	const u = new URL(url);
	if (`${u.origin}/` !== STUDIO_URL) throw new Error(`${url} is not on the Studio's origin`);
	return `/studio${u.pathname}${u.search}${u.hash}`;
}
