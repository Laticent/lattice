import { afterEach, describe, expect, it } from 'vitest';
import { STUDIO_ASSETS } from '../../../../lib/plugins/assets.generated.mjs';
import { drawTyped, resetTypedDrawForTests, typedReady, typedRule } from './typed-draw';

// The library of the plugin that owns the atomic inline rule, read from the tables (this file names none either).
const RULE = typedRule('inline');
const LIBS = STUDIO_ASSETS.filter((a) => a.plugin === RULE?.plugin && a.library).map((a) => a.library as string);
const ready = () => {
	window.__latticeLibraryReady = Object.fromEntries(LIBS.map((l) => [l, true]));
};

afterEach(() => {
	window.LatticePlayground = undefined;
	window.__latticeLibraryReady = undefined;
	resetTypedDrawForTests();
});

const engineWith = (renderTyped: (token: string, content: string) => string | null) => {
	window.LatticePlayground = { render: () => ({ html: '', css: '' }), addThemes: () => {}, hasTheme: () => true, renderTyped } as unknown as typeof window.LatticePlayground;
};

describe('drawing a typed span', () => {
	it('finds an atomic rule of each kind in the plugin table', () => {
		expect(RULE).toBeTruthy();
		expect(typedRule('block')).toBeTruthy();
		expect(typedRule('inline', 'no-such-plugin')).toBeNull();
	});
	it('returns null until the engine and the plugin library are both here, so the caller draws the source', () => {
		expect(typedReady('inline')).toBe(false);
		expect(drawTyped('inline', 'x')).toBeNull();
		engineWith(() => '<math></math>');
		if (LIBS.length) expect(drawTyped('inline', 'x')).toBeNull();
		ready();
		expect(typedReady('inline')).toBe(true);
	});
	it('asks the host for the rule\'s own token and body, and strips anything that runs', () => {
		const seen: string[] = [];
		engineWith((token, content) => {
			seen.push(token, content);
			return `<span data-lattice-inline="p"><math xmlns="http://www.w3.org/1998/Math/MathML"><mi>${content}</mi></math><script>alert(1)</script><img src=x onerror="alert(2)"></span>`;
		});
		ready();
		const frag = drawTyped('inline', 'x');
		expect(seen).toEqual([RULE?.token, 'x']);
		const host = document.createElement('div');
		host.append(frag as DocumentFragment);
		expect(host.querySelector('math')).toBeTruthy();
		expect(host.querySelector('script')).toBeNull();
		expect(host.querySelector('img')).toBeNull();
		expect(host.innerHTML).not.toMatch(/onerror|alert/);
	});
	it('a host that throws, or owns no such rule, draws nothing rather than an error', () => {
		engineWith(() => {
			throw new Error('boom');
		});
		ready();
		expect(drawTyped('inline', 'x')).toBeNull();
		engineWith(() => null);
		expect(drawTyped('block', 'x')).toBeNull();
	});
});
