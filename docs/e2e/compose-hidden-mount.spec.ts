import type { Page } from '@playwright/test';
import { expect, test, waitForStudioPaint } from './studio-fixture';

// A PHONE BUILDS COMPOSE BEHIND THE PREVIEW, AND THAT BUILD FORCES NO LAYOUT AND READS NO SHEET.
//
// Just after the first slide the phone mounts its hidden Compose, so a later tap opens it at once. That mount was one
// task of 0.6-1.1 s on the throttled phone profile, and a tap in it waited: about 0.4 s was a walk over every CSS rule of
// the preview frame, and most of the rest a layout of every slide, forced by whichever reader asked for a box first
// (engineering/decisions/2026-12-27-studio-phone-ready-freeze.md). Each fix moved the layout to the next reader, so the
// guard counts EVERY reader, not one.
//
// THE ORACLE IS WORK, NOT TIME (HARD RULE #32). A MutationObserver's callback is a microtask: the one for the editor's
// insertion runs when the task that built it ends. Everything read before it was read inside that task.

declare global {
	interface Window {
		__mount: { started: boolean; ended: boolean; layout: string[]; rules: number; errors: string[] };
	}
}

const DECK = Array.from({ length: 12 }, (_, i) => `## Slide ${i + 1} has a claim\n\n- One reason \`{NOW, c2}\`\n- Another reason`).join('\n\n---\n\n');

/** Seed a saved deck on slide 6, and count what the page reads while the editor is being built. */
async function openSaved(page: Page): Promise<void> {
	await page.addInitScript((md) => {
		if (window.top !== window) {
			// The preview frame: count the rules someone reads while the top page builds its editor.
			const d = Object.getOwnPropertyDescriptor(CSSStyleRule.prototype, 'selectorText') as PropertyDescriptor;
			Object.defineProperty(CSSStyleRule.prototype, 'selectorText', {
				...d,
				get() {
					const m = (window.top as Window).__mount;
					if (m?.started && !m.ended) m.rules++;
					return d.get?.call(this);
				},
			});
			return;
		}
		if (!localStorage.getItem('seeded')) {
			localStorage.setItem('seeded', '1');
			localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'd12', title: 'Twelve', builtin: false }]));
			localStorage.setItem('feybon-studio-welcome-migrated', '1');
			localStorage.setItem('feybon-studio-src-d12', JSON.stringify(md));
			localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd12', slideIndex: 5 }));
		}
		const m: Window['__mount'] = { started: false, ended: false, layout: [], rules: 0, errors: [] };
		window.__mount = m;
		// A ResizeObserver loop reaches only the window's `error` event, not Playwright's `pageerror`.
		window.addEventListener('error', (e) => m.errors.push(e.message));
		const note = (what: string) => {
			if (m.started && !m.ended) m.layout.push(`${what} ${(new Error().stack ?? '').split('\n').slice(3, 6).join(' < ')}`);
		};
		// The editor's first node is what starts the count: ProseMirror appends its element to `.cs-host`.
		const append = Node.prototype.appendChild;
		Node.prototype.appendChild = function <T extends Node>(this: Node, n: T): T {
			if (!m.started && this instanceof Element && this.classList.contains('cs-host')) {
				m.started = true;
				new MutationObserver((_, o) => {
					m.ended = true;
					o.disconnect();
				}).observe(this, { childList: true });
			}
			return append.call(this, n) as T;
		};
		const wrapGet = (proto: object, key: string) => {
			const d = Object.getOwnPropertyDescriptor(proto, key);
			if (!d?.get) return;
			Object.defineProperty(proto, key, {
				...d,
				get() {
					note(key);
					return d.get?.call(this);
				},
			});
		};
		for (const k of ['scrollTop', 'scrollHeight', 'clientHeight', 'clientWidth']) wrapGet(Element.prototype, k);
		for (const k of ['offsetTop', 'offsetHeight', 'offsetWidth']) wrapGet(HTMLElement.prototype, k);
		for (const proto of [Element.prototype, Range.prototype]) {
			const f = proto.getBoundingClientRect;
			proto.getBoundingClientRect = function (this: Element & Range) {
				note('getBoundingClientRect');
				return f.call(this);
			};
		}
		const gcs = window.getComputedStyle;
		window.getComputedStyle = (...a) => {
			note('getComputedStyle');
			return gcs(...a);
		};
	}, DECK);
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await expect(page.locator('.cs-host > .ProseMirror > .cs-slide')).toHaveCount(12);
}

test('@mobile the hidden Compose is built without forcing a layout or reading the preview\'s sheet', async ({ page }) => {
	await openSaved(page);
	const m = await page.evaluate(() => window.__mount);
	expect(m.started, 'the count never started: ProseMirror no longer appends to .cs-host').toBe(true);
	expect(m.ended).toBe(true);
	expect.soft(m.layout, 'read inside the task that builds the hidden editor').toEqual([]);
	expect(m.rules, 'CSS rules of the preview read inside the task that builds the hidden editor').toBe(0);
});

test('@mobile @webkit-phone what waits for the hidden pane\'s layout raises no window error', async ({ page }) => {
	await openSaved(page);
	// Two frames: the waiting work runs in the first one's ResizeObserver step, and an undelivered loop is reported by its end.
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
	expect(await page.evaluate(() => window.__mount.errors)).toEqual([]);
});

test('@mobile @webkit-phone the first tap on Compose shows the slide the Studio is on, also after a pick while it was hidden', async ({ page }) => {
	await openSaved(page);
	const top = () =>
		page.evaluate(() => {
			const host = document.querySelector('.cs-host') as HTMLElement;
			const tops = [...host.querySelectorAll<HTMLElement>(':scope > .ProseMirror > .cs-slide')].map((s) => Math.round(s.getBoundingClientRect().top - host.getBoundingClientRect().top));
			return tops.findIndex((t) => t >= 0 && t < 60);
		});
	await page.getByRole('button', { name: 'Next slide' }).first().click();
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await expect(page.locator('.cs-host')).toBeVisible();
	await expect.poll(top).toBe(6);
	// The pills are drawn as the slide draws them, not as their grammar.
	await expect(page.locator('.cs-slide').nth(6).locator('.fey-pill')).toBeVisible();
});
