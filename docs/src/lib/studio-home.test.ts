// studio-home.mjs: the Studio's one home is feybon.studio; only the gift page forwards there (#4223).
import { describe, expect, it } from 'vitest';
import { SITE_HOSTS, STUDIO_FORWARD_SCRIPT, STUDIO_ORIGIN, STUDIO_URL, studioForward } from './studio-home.mjs';

const at = (href: string) => {
	const u = new URL(href);
	return { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash };
};

describe('studio-home', () => {
	it('names the Studio at the root of its own origin', () => {
		expect(STUDIO_ORIGIN).toBe('https://feybon.studio');
		expect(STUDIO_URL).toBe('https://feybon.studio/');
	});

	it('feybon.com/gift/ forwards to feybon.studio/gift/ with the token in the hash, so the key lands in the Studio', () => {
		expect(studioForward(at('https://feybon.com/gift/#g1.abc'))).toBe('https://feybon.studio/gift/#g1.abc');
		expect(studioForward(at('https://www.feybon.com/gift/?x=1#g1.abc'))).toBe('https://feybon.studio/gift/?x=1#g1.abc');
	});

	it("the Studio's own origin, previews, dev and e2e builds stay where they are (no loop, no lost local key)", () => {
		for (const href of [
			'https://feybon.studio/gift/#g1.abc',
			'https://fix-x.feybon-docs.pages.dev/gift/#g1.abc',
			'http://localhost:4321/gift/#g1.abc',
			'http://127.0.0.1:8788/gift/',
			'https://feybon.com.evil.example/gift/',
		]) {
			expect(studioForward(at(href)), href).toBeNull();
		}
	});

	it('the inline script carries the same rule and runs alone', () => {
		expect([...SITE_HOSTS]).toEqual(['feybon.com', 'www.feybon.com']);
		const replaced: string[] = [];
		const run = (href: string) => new Function('location', STUDIO_FORWARD_SCRIPT)({ ...at(href), replace: (t: string) => replaced.push(t) });
		run('https://feybon.com/gift/#g1.abc');
		run('https://feybon.studio/gift/#g1.abc');
		expect(replaced).toEqual(['https://feybon.studio/gift/#g1.abc']);
	});
});
