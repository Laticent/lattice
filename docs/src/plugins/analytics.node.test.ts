// @vitest-environment node
import { runInNewContext } from 'node:vm';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { ANALYTICS_HOST, GA_MEASUREMENT_ID, minifiedAnalytics } from './analytics.mjs';

// The analytics tag exactly as the build puts it in every page's <head> (analytics.mjs), run against a fake page.
const shipped = minifiedAnalytics();

/** Run the shipped tag on a page at `href`, and report what it pushed and which script it added. */
function runAt(href: string, referrer = '', webdriver = false) {
	const url = new URL(href);
	const added: { src: string; async: boolean }[] = [];
	const window: Record<string, unknown> = {};
	const document = {
		referrer,
		createElement: () => ({ src: '', async: false }),
		head: { appendChild: (el: { src: string; async: boolean }) => added.push(el) },
	};
	runInNewContext(shipped, { window, document, navigator: { webdriver }, location: { hostname: url.hostname, href: url.href, search: url.search } });
	const layer = (window.dataLayer as IArguments[] | undefined)?.map((a) => [...a]);
	return { layer, added };
}

describe('the shipped analytics tag', () => {
	it('is ES5 after minification: old browsers parse every page', () => {
		expect(() => parse(shipped, { ecmaVersion: 5 })).not.toThrow();
	});

	it('does nothing off the production host: dev, the e2e build and PR previews load no Google code', () => {
		for (const href of ['http://localhost:4321/', 'https://pr-12.lattice-docs-5ji.pages.dev/studio/', 'https://www.lattice.style/']) {
			expect(runAt(href)).toEqual({ layer: undefined, added: [] });
		}
	});

	it('denies consent before the tag loads, so Google sets no cookie', () => {
		const { layer, added } = runAt(`https://${ANALYTICS_HOST}/`);
		expect(layer?.[0]).toEqual(['consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' }]);
		expect(added).toEqual([{ src: `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`, async: true }]);
	});

	it('loads nothing on a sign-in return: Google would record the ?code= or ?error= in the address', () => {
		for (const q of ['?code=SECRET', '?deck=a&code=SECRET', '?error=access_denied']) {
			expect(runAt(`https://${ANALYTICS_HOST}/studio/${q}`)).toEqual({ layer: undefined, added: [] });
		}
		// Nor on the page after it: Google would record the code as the referrer.
		expect(runAt(`https://${ANALYTICS_HOST}/getting-started/`, `https://${ANALYTICS_HOST}/studio/?code=SECRET`)).toEqual({ layer: undefined, added: [] });
		expect(runAt(`https://${ANALYTICS_HOST}/`, `https://${ANALYTICS_HOST}/studio/?error=access_denied`)).toEqual({ layer: undefined, added: [] });
		// Any other query or referrer (a sample name, a lesson, a hash) is counted as usual.
		expect(runAt(`https://${ANALYTICS_HOST}/`, `https://${ANALYTICS_HOST}/playground/?c=actors#code=x`).added).toHaveLength(1);
		expect(runAt(`https://${ANALYTICS_HOST}/playground/?c=actors&view=read`).added).toHaveLength(1);
		expect(runAt(`https://${ANALYTICS_HOST}/studio/?decode=1`).added).toHaveLength(1);
	});

	it('loads nothing in a browser a robot drives: CI probes of the live site are not visits', () => {
		expect(runAt(`https://${ANALYTICS_HOST}/studio/`, '', true)).toEqual({ layer: undefined, added: [] });
		expect(runAt(`https://${ANALYTICS_HOST}/studio/`).added).toHaveLength(1);
	});

	it('stays small: every page carries it', () => {
		expect(Buffer.byteLength(shipped)).toBeLessThan(700);
	});
});
