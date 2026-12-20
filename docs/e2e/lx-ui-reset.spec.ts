import { expect, gotoStudio, test } from './studio-fixture';

// The `.lx-ui` reset stands in for Tailwind's Preflight, which this site does not load. It zeroes
// the browser's margin and padding on block text, so a kit layout spaced by gap and padding looks
// the same with or without Preflight: a fresh agent's fieldsets came out 16px indented when only
// lists, controls and tables were reset (styles/tailwind.css, ui-kit S3).
//
// What these pin, on the real built stylesheet: every element below has no margin and no padding
// inside `.lx-ui`; a utility on one still wins (the reset sits in `@layer base`); and outside
// `.lx-ui` the browser's defaults stand, because the rest of the site styles itself.

const TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'figure', 'blockquote', 'dl', 'dd', 'hr', 'fieldset', 'legend'] as const;
const BOX = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;

/** Mount one of each tag inside `host`, and return each one's margin and padding. */
function boxes({ where, tags, box }: { where: 'inside' | 'outside'; tags: string[]; box: string[] }) {
	const host = document.createElement('div');
	host.setAttribute('data-reset-probe', where);
	(where === 'inside' ? document.querySelector('.lx-ui') : document.body)?.appendChild(host);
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

test.describe('the .lx-ui reset', () => {
	test.beforeEach(async ({ page }) => {
		await gotoStudio(page);
		await expect(page.locator('.lx-ui').first()).toBeAttached();
	});

	test('zeroes margin and padding on block text inside .lx-ui', async ({ page }) => {
		const got = await page.evaluate(boxes, { where: 'inside' as const, tags: [...TAGS], box: [...BOX] });
		for (const tag of TAGS) for (const k of BOX) expect.soft(got[tag][k], `${tag} ${k}`).toBe('0px');
	});

	test('lets a utility on one of them win', async ({ page }) => {
		const pad = await page.evaluate(() => {
			const p = document.createElement('p');
			p.className = 'p-4';
			document.querySelector('.lx-ui')?.appendChild(p);
			const v = getComputedStyle(p).paddingTop;
			p.remove();
			return v;
		});
		expect(pad).toBe('16px');
	});

	test('leaves the browser defaults outside .lx-ui', async ({ page }) => {
		const got = await page.evaluate(boxes, { where: 'outside' as const, tags: ['p', 'fieldset', 'legend'], box: [...BOX] });
		expect(got.p.marginTop).not.toBe('0px');
		expect(got.fieldset.paddingLeft).not.toBe('0px');
		expect(got.legend.paddingLeft).not.toBe('0px');
	});
});
