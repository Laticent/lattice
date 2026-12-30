// @vitest-environment node
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { subresourceCspMeta } from '../../../../lib/core/subresource-csp.mjs';
import { DEFS_MARK, hoistDefs, nameOrigin, restoreDefs } from './bake-defs.mjs';

const require = createRequire(import.meta.url);
const { texturePatternDefs } = require('../../../../lib/core/accessibility-textures.js');

const DEFS = '<svg width="0" height="0" aria-hidden="true" style="position:absolute" class="fey-a11y-defs" data-fey-tex-sets="a b"><defs><pattern id="a-1"><path d="M0 0h4"/></pattern></defs></svg>';
const doc = (body: string, defs = DEFS) => `<html><head><meta charset="utf-8"></head><body>${defs}<section data-feybon-slide>${body}</section></body></html>`;

describe('the home bake keeps one copy of the texture definitions', () => {
	it('takes the block out of every slide and puts it back byte for byte', () => {
		const slides = { one: doc('<h2>One</h2>'), two: doc('<svg class="chart"><rect/></svg>'), three: doc('<p>Three</p>') };
		const out = hoistDefs(slides);
		expect(out.defs).toBe(DEFS);
		for (const [id, hoisted] of Object.entries(out.slides)) {
			expect(hoisted).not.toContain('fey-a11y-defs');
			expect(hoisted.split(DEFS_MARK)).toHaveLength(2);
			expect(restoreDefs(hoisted, out.defs)).toBe(slides[id as keyof typeof slides]);
		}
		// The slide's own drawings stay: only the definitions block goes.
		expect(out.slides.two).toContain('<svg class="chart"><rect/></svg>');
		expect(JSON.stringify(out).length).toBeLessThan(JSON.stringify(slides).length - DEFS.length);
	});

	it('puts back a block that holds replacement patterns, as written', () => {
		// In a replacement STRING, `String.replace` reads these five patterns as "the match", "group 1" and so on.
		// restoreDefs passes a function, so the block lands as the engine wrote it.
		const PATTERNS = "$& $1 $$ $` $'";
		const tricky = DEFS.split('<path d="M0 0h4"/>').join(`<title>${PATTERNS}</title>`);
		expect(tricky).toContain(PATTERNS);
		const slides = { one: doc('a', tricky), two: doc('b', tricky) };
		const out = hoistDefs(slides);
		expect(out.defs).toBe(tricky);
		expect(restoreDefs(out.slides.one, out.defs)).toBe(slides.one);
		expect(restoreDefs(out.slides.two, out.defs)).toBe(slides.two);
	});

	it('leaves a bake it cannot share whole', () => {
		const same = { one: doc('a'), two: doc('b') };
		// Failing arm of the test above: with the blocks the same, the bake IS shared.
		expect(hoistDefs(same).defs).toBe(DEFS);
		const cases: Record<string, Record<string, string>> = {
			'one slide': { one: doc('a') },
			'no block': { one: doc('a', ''), two: doc('b', '') },
			'two different blocks': { one: doc('a'), two: doc('b', DEFS.replace('a b', 'a c')) },
			'a document that already holds the marker': { one: doc('a'), two: doc(`b${DEFS_MARK}`) },
		};
		for (const [name, slides] of Object.entries(cases)) {
			const out = hoistDefs(slides);
			expect(out.defs, name).toBe('');
			expect(out.slides, name).toBe(slides);
			for (const [id, d] of Object.entries(out.slides)) expect(restoreDefs(d, out.defs), `${name}: ${id}`).toBe(slides[id]);
		}
	});

	it('a slide with no block of its own keeps its document when the others share', () => {
		const slides = { one: doc('a'), two: doc('b'), bare: doc('c', '') };
		const out = hoistDefs(slides);
		expect(out.defs).toBe(DEFS);
		expect(out.slides.bare).toBe(slides.bare);
		expect(restoreDefs(out.slides.bare, out.defs)).toBe(slides.bare);
	});

	it('finds the block the engine writes today', () => {
		// The engine names the block; a rename there would leave every slide whole and the bake three times the size.
		// Every set, as a document with the whole engine sheet gets (lib/runtime `refreshA11yTextureDefs`).
		const block: string = texturePatternDefs();
		expect(block.length).toBeGreaterThan(20_000);
		const out = hoistDefs({ one: doc('a', block), two: doc('b', block) });
		expect(out.defs).toBe(block);
		expect(out.slides.one).toBe(doc('a', DEFS_MARK));
	});
});

describe('a baked slide names the site it is shown on', () => {
	const SITE = 'https://feybon.com';
	const policies = { scriptNonce: 'abcdefghijklmnopqrstuvwx' };
	const page = (meta: string) => `<html><head>${meta}</head><body><p>font-src 'self' is a rule</p></body></html>`;
	const rules = (html: string) =>
		Object.fromEntries(
			(/content="([^"]*)"/.exec(html)?.[1] ?? '').split(';').map((rule) => {
				const [name, ...sources] = rule.trim().split(/\s+/);
				return [name, sources.sort()];
			}),
		);

	it('allows fonts from this site, as the live preview\'s own policy does, and changes no other rule', () => {
		// The engine writes both policies, so a change to its wording that nameOrigin misses fails here.
		const baked = page(subresourceCspMeta(policies));
		const live = page(subresourceCspMeta({ ...policies, fontOrigins: [SITE] }));
		expect(rules(live)['font-src']).toContain(SITE);
		expect(rules(baked)['font-src']).not.toContain(SITE);
		expect(rules(nameOrigin(baked, SITE))).toEqual({ ...rules(baked), 'font-src': rules(live)['font-src'] });
	});

	it('changes the policy only, never the slide\'s own words', () => {
		expect(nameOrigin(page(subresourceCspMeta(policies)), SITE)).toContain("<p>font-src 'self' is a rule</p>");
		expect(nameOrigin(page(''), SITE)).toBe(page(''));
	});

	it('adds nothing that is not a web origin', () => {
		const baked = page(subresourceCspMeta(policies));
		for (const bad of ['null', '', 'file://', "https://a.com; script-src *", 'https://a.com"><script>']) expect(nameOrigin(baked, bad), bad).toBe(baked);
	});
});
