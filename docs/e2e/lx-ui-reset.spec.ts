import { readFileSync } from 'node:fs';
import { expect, gotoStudio, test } from './studio-fixture';

// The kit's reset stands in for Tailwind's Preflight. Inside `.lx-ui` it zeroes the browser's margin and
// padding on block text (components/ui/block-text.css, which the kit's built tokens.css carries), so a kit layout spaced by gap and padding looks the same
// with or without Preflight: a fresh agent's fieldsets came out 16px indented without it (ui-kit S3).
//
// The site does NOT load that rule yet: about 300 Studio paragraphs lean on the browser's spacing. The owner
// chose the kit only, for now (2026-12-20, event 4320319b); the sweep is
// followups.d/4402-p1-studio-full-reset-sweep.md. So two halves:
//   1. the kit's block-text.css, in a bare page with Tailwind's layer order: zeroes inside, a utility still wins,
//      the browser's defaults outside;
//   2. the site: block text inside `.lx-ui` keeps the browser's spacing, except in Settings. When the sweep
//      lands, the site loads the kit's rule and half 2 flips, on purpose.

const TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'figure', 'blockquote', 'dl', 'dd', 'hr', 'fieldset', 'legend'] as const;
const BOX = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
const KIT_CSS = readFileSync(new URL('../src/components/ui/block-text.css', import.meta.url), 'utf8');

/** Mount one of each tag inside `host`, and return each one's margin and padding. */
function boxes({ host: sel, tags, box }: { host: string; tags: string[]; box: string[] }) {
	const host = document.createElement('div');
	document.querySelector(sel)?.appendChild(host);
	const out: Record<string, Record<string, string>> = {};
	for (const tag of tags) {
		// A legend only gets its own box inside a fieldset; a dd inside a dl.
		const parent = tag === 'legend' ? host.appendChild(document.createElement('fieldset')) : tag === 'dd' ? host.appendChild(document.createElement('dl')) : host;
		const el = parent.appendChild(document.createElement(tag));
		el.textContent = tag === 'hr' ? '' : 'x';
		const cs = getComputedStyle(el);
		out[tag] = Object.fromEntries(box.map((k) => [k, cs[k as keyof CSSStyleDeclaration] as string]));
	}
	host.remove();
	return out;
}

test.describe("the kit's block-text reset (ui/block-text.css)", () => {
	test.beforeEach(async ({ page }) => {
		// Tailwind's layer order, the kit's file, and one utility, as an app that imports both gets them.
		await page.setContent(`<!doctype html><style>@layer theme, base, components, utilities;\n${KIT_CSS}\n@layer utilities { .pb-2 { padding-bottom: 8px; } }</style><div class="lx-ui" id="kit"></div><div id="page"></div>`);
	});

	test('zeroes margin and padding on block text inside .lx-ui', async ({ page }) => {
		const got = await page.evaluate(boxes, { host: '#kit', tags: [...TAGS], box: [...BOX] });
		for (const tag of TAGS) for (const k of BOX) expect.soft(got[tag][k], `${tag} ${k}`).toBe('0px');
	});

	test('lets a utility on one of them win', async ({ page }) => {
		const pad = await page.evaluate(() => {
			const legend = document.createElement('legend');
			legend.className = 'pb-2';
			document.getElementById('kit')?.appendChild(document.createElement('fieldset')).appendChild(legend);
			return getComputedStyle(legend).paddingBottom;
		});
		expect(pad).toBe('8px');
	});

	test('leaves the browser defaults outside .lx-ui', async ({ page }) => {
		const got = await page.evaluate(boxes, { host: '#page', tags: ['p', 'fieldset', 'legend'], box: [...BOX] });
		expect(got.p.marginTop).not.toBe('0px');
		expect(got.fieldset.paddingLeft).not.toBe('0px');
		expect(got.legend.paddingLeft).not.toBe('0px');
	});
});

test.describe('the site keeps its narrow reset until the Studio sweep (owner, 2026-12-20, event 4320319b)', () => {
	test.beforeEach(async ({ page }) => {
		await gotoStudio(page);
		await expect(page.locator('.lx-ui').first()).toBeAttached();
	});

	test("block text inside .lx-ui keeps the browser's spacing", async ({ page }) => {
		const got = await page.evaluate(boxes, { host: '.lx-ui', tags: ['p', 'fieldset', 'legend'], box: [...BOX] });
		expect(got.p.marginBottom).not.toBe('0px');
		expect(got.fieldset.paddingLeft).not.toBe('0px');
		expect(got.legend.paddingLeft).not.toBe('0px');
	});

	test('Settings still zeroes its paragraphs and fieldsets', async ({ page }) => {
		const got = await page.evaluate(() => {
			const body = document.createElement('div');
			body.setAttribute('data-settings-body', '');
			document.querySelector('.lx-ui')?.appendChild(body);
			const p = body.appendChild(document.createElement('p'));
			const f = body.appendChild(document.createElement('fieldset'));
			const out = { p: getComputedStyle(p).marginBottom, fieldset: getComputedStyle(f).marginLeft };
			body.remove();
			return out;
		});
		expect(got).toEqual({ p: '0px', fieldset: '0px' });
	});
});
