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
	// THE PREVIEW'S OWN REVEAL IS NOT THE SWITCH. When the slide first paints, single-slide-render fades the frame's
	// slot in with a 180 ms script animation (`fadeInSlot`), and again on `lattice:fonts-late` if the faces land after
	// the gate's backstop. A script animation keeps running under a `display: none` ancestor, so a click inside that
	// ease counted it as the switch's (gecko under load, twice, switching to source; reproduced on gecko and WebKit by
	// clicking during the fade). The face shows from the server's HTML, so `toBeVisible` above says nothing about it.
	// Wait for the signal instead: the frame revealed, its fonts loaded, and nothing running on the stage.
	//
	// "Fonts loaded" alone does not mean no re-fade is pending. The gate (lib/core/preview-font-gate.mjs) fires
	// `lattice:fonts-late` from `fonts.ready.then` OR from a 50 ms `fonts.status` poll, both AFTER the status reads
	// "loaded": on gecko the state read settled for ~12 ms before the re-fade began (checker probe, #3996). So each read
	// first awaits the frame's `fonts.ready`, whose `.then` here runs after the gate's, and the state must read settled
	// twice, at least 100 ms apart: longer than the gate's status poll, shorter than the 180 ms fade, so a re-fade still
	// due shows as running on the second read. One that has already run cannot come again: `late()` fires once.
	let settledAt = 0;
	await expect
		.poll(
			async () => {
				const state = await page.evaluate(async () => {
					const card = document.querySelector('.specimen');
					const frame = card?.querySelector<HTMLIFrameElement>('.specimen-preview-host iframe.live');
					if (!card || !frame || frame.style.opacity !== '1') return 'the preview has not revealed its slide';
					try {
						const fonts = frame.contentDocument?.fonts;
						if (fonts?.status !== 'loaded') return "the slide's fonts are still loading";
						await fonts.ready;
					} catch {
						/* a cross-realm frame: nothing to wait on */
					}
					const stage = card.querySelector('.specimen-stage') ?? card;
					const running = stage.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length;
					return running ? `${running} animation(s) still running on the stage` : 'settled';
				});
				if (state !== 'settled') {
					settledAt = 0;
					return state;
				}
				if (!settledAt) settledAt = Date.now();
				return Date.now() - settledAt >= 100 ? 'settled' : 'settled once; reading again past the gate\'s status poll';
			},
			{ message: 'the preview reveals its slide and its fade finishes before the switch', intervals: [120] },
		)
		.toBe('settled');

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
			// Name each one, so a red run says WHAT ran, not only how many.
			const named = animations.map((a) => {
				const effect = a.effect as (KeyframeEffect & { pseudoElement?: string | null }) | null;
				const el = effect?.target as Element | null | undefined;
				const kind = a.constructor.name;
				const name = (a as CSSAnimation).animationName || (a as CSSTransition).transitionProperty || a.id || '(script)';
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
