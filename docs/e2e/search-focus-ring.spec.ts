import { expect, test } from '@playwright/test';

// THE SITE SEARCH FIELD SHOWS FOCUS INSIDE ITS DIALOG, NOT A RING THE DIALOG CUTS OFF.
//
// The site-wide focus outline sits 2px outside a field, and the search dialog clips its
// overflow, so on a real iPhone the focused search box showed a gold ring cut off at the top
// (owner). `CommandInput` now opts its field out (`data-focus-ring="container"`) and its wrapper
// shows focus with an accent bottom rule. The field stays at 16px or more on touch screens, so
// iOS does not zoom on focus (engineering/gotchas/browser-engine.md, ios-zoom.spec.ts).

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the focused site search field draws no clipped outline', async ({ page }) => {
	await page.goto('/overview/', { waitUntil: 'load' });
	// The header's search button (a phone has no keyboard shortcut). The header's controls are a
	// `client:idle` island: a click before it hydrates does nothing, so wait for Astro to drop `ssr`.
	await expect(page.locator('.sh-actions astro-island').first()).not.toHaveAttribute('ssr', /.*/);
	await page.getByRole('button', { name: /search/i }).filter({ visible: true }).first().click();
	const input = page.locator('[data-slot=command-input]');
	await expect(input).toBeFocused();
	await input.fill('waterfall');
	const seen = await input.evaluate((el) => {
		const s = getComputedStyle(el);
		const wrap = getComputedStyle(el.closest('[data-slot=command-input-wrapper]') as Element);
		const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
		const probe = document.createElement('span');
		probe.style.color = accent;
		document.body.append(probe);
		const accentRgb = getComputedStyle(probe).color;
		probe.remove();
		return { outline: s.outlineStyle, font: Number.parseFloat(s.fontSize), rule: wrap.borderBottomColor, shadow: wrap.boxShadow, accentRgb };
	});
	expect(seen.outline, 'no outline outside the field for the dialog to clip').toBe('none');
	expect(seen.rule, 'the wrapper shows focus in the accent').toBe(seen.accentRgb);
	expect(seen.shadow, 'a 2px focus line, not a recolored hairline').toContain('inset');
	expect(seen.font, 'iOS zooms on a focused field under 16px').toBeGreaterThanOrEqual(16);
});
