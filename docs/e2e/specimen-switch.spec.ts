import { expect, test } from '@playwright/test';

// The Specimen's Preview / Edit switch is INSTANT: the other face shows in the same task as the
// click, and nothing on the card animates. It used to be a 350 ms 3D turn ("ll-flip") that hid
// the swap at its edge-on midpoint, on 91 pages; the docs reader audit found it failed six of the
// seven motion standards it was held to and deleted it
// (engineering/decisions/2026-12-04-docs-reader-audit.md §6.6, issue #3785 slice 0d).
//
// The click and the read happen in ONE page.evaluate, so the assertion sees the DOM the click
// left behind before any timer or frame runs. A face that is swapped later (by a timeout or an
// animation) is still hidden at that moment, and this fails.

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the Specimen switches between slide and source instantly, with nothing on the stage animating', async ({ page }) => {
	await page.goto('/components/statement/big-number/', { waitUntil: 'load' });
	const root = page.locator('.specimen').first();
	await expect(root.locator('.specimen-face.preview')).toBeVisible();

	for (const face of ['source', 'preview'] as const) {
		const seen = await page.evaluate((target) => {
			const card = document.querySelector('.specimen');
			const btn = card?.querySelector<HTMLButtonElement>(`.specimen-face-btn[data-face="${target}"]`);
			if (!card || !btn) throw new Error('no Specimen, or no face button, on the page');
			btn.click();
			const shown = card.querySelector<HTMLElement>(`.specimen-face.${target}`);
			// The stage holds both faces. The buttons' own color transition is feedback and is allowed.
			const stage = card.querySelector('.specimen-stage') ?? card;
			const animations = stage.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
			const what = animations.map((a) => { const e = a.effect as KeyframeEffect | null; const t = e?.target as Element | null; return `${a.constructor.name}:${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty} on ${t ? t.tagName.toLowerCase() + '.' + [...t.classList].join('.') : '?'}${(e as KeyframeEffect & { pseudoElement?: string })?.pseudoElement ?? ''} t=${Math.round(Number(a.currentTime ?? -1))} nav=${Math.round(performance.now())}`; });
			if (what.length) console.log('PROBE-ANIM', target, JSON.stringify(what));
			return { hidden: shown?.hidden ?? true, animations: animations.length, selected: btn.getAttribute('aria-selected'), what };
		}, face);
		expect(seen.hidden, `the ${face} face should show in the same task as the click`).toBe(false);
		expect(seen.selected, `the ${face} button should be selected at once`).toBe('true');
		if (seen.what.length) console.log('ANIM-SEEN', face, JSON.stringify(seen.what));
		expect(seen.animations, `nothing on the stage should animate when switching to ${face}`).toBe(0);
	}
});
