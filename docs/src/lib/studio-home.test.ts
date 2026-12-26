// studio-home.mjs: on the production site, the Studio page forwards to its own origin, path and query kept (#4223).
import { describe, expect, it } from 'vitest';
import { SITE_HOSTS, STUDIO_FORWARD_SCRIPT, STUDIO_ORIGIN, studioForward } from './studio-home.mjs';

const at = (href: string) => {
	const u = new URL(href);
	return { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash };
};

describe('studio-home', () => {
	it('feybon.com/studio/ forwards to the root of feybon.studio, with the query and hash', () => {
		expect(studioForward(at('https://feybon.com/studio/'))).toBe('https://feybon.studio/');
		expect(studioForward(at('https://feybon.com/studio/?deck=abc&lesson=x#import=zz'))).toBe('https://feybon.studio/?deck=abc&lesson=x#import=zz');
		expect(studioForward(at('https://www.feybon.com/studio'))).toBe('https://feybon.studio/');
	});

	it('feybon.com/gift/ forwards to feybon.studio/gift/ with the token in the hash, so the key lands in the Studio', () => {
		expect(studioForward(at('https://feybon.com/gift/#g1.abc'))).toBe('https://feybon.studio/gift/#g1.abc');
	});

	it("the Studio's own origin, previews, dev and e2e builds stay where they are (no loop, no lost local Studio)", () => {
		for (const href of [
			'https://feybon.studio/',
			'https://feybon.studio/?deck=abc',
			'https://fix-x.feybon-docs.pages.dev/studio/',
			'http://localhost:4321/studio/',
			'http://127.0.0.1:8788/',
			'https://feybon.com.evil.example/studio/',
		]) {
			expect(studioForward(at(href)), href).toBeNull();
		}
	});

	it('the inline script carries the same rule and runs alone', () => {
		expect(STUDIO_ORIGIN).toBe('https://feybon.studio');
		expect([...SITE_HOSTS]).toEqual(['feybon.com', 'www.feybon.com']);
		const replaced: string[] = [];
		const run = (href: string) => new Function('location', STUDIO_FORWARD_SCRIPT)({ ...at(href), replace: (t: string) => replaced.push(t) });
		run('https://feybon.com/studio/?new=1');
		run('https://feybon.studio/?new=1');
		expect(replaced).toEqual(['https://feybon.studio/?new=1']);
	});
});
