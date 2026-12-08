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
			// Name each one, so a red run says WHAT ran: once on gecko under load (a 442-test @smoke run at 3
			// workers) this counted 1 when switching to source, and 545 runs here never did. By reading, nothing in
			// the source face animates: the editor installs no drawSelection (so no cm-blink cursor layer), and the
			// Specimen's CSS gives the stage no transition. The test stays open under HARD RULE #33 until a report
			// names it.
			const named = animations.map((a) => {
				const effect = a.effect as (KeyframeEffect & { pseudoElement?: string | null }) | null;
				const el = effect?.target as Element | null | undefined;
				const kind = a.constructor.name;
				const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id ?? '';
				const where = el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}${effect?.pseudoElement ?? ''}` : '(no target)';
				return `${kind} ${name} on ${where} at ${Math.round(Number(a.currentTime ?? -1))} ms`;
			});
			return { hidden: shown?.hidden ?? true, animations: animations.length, selected: btn.getAttribute('aria-selected'), named };
		}, face);
		expect(seen.hidden, `the ${face} face should show in the same task as the click`).toBe(false);
		expect(seen.selected, `the ${face} button should be selected at once`).toBe('true');
		expect(seen.animations, `nothing on the stage should animate when switching to ${face}; running: ${seen.named.join('; ') || 'none'}`).toBe(0);
	}
});
