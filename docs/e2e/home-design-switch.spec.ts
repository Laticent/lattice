import fs from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { routeHolds } from './route-hold';
import { watchStillness } from './stillness';

// ONE SLIDE, THREE LAYOUTS (#4224): the home page's Thursday scene.
//
// The scene shows the memo's slide as the engine drew it, and three labeled radios that switch its
// layout. The radios are native inputs in the page's own HTML; the slides come with an island.
// What a browser has to prove, and jsdom cannot:
//   1. The keyboard works the switch: one tab stop, arrows move the choice, the state is announced
//      (a checked radio) and the focus ring shows, for the keyboard and not for a pointer.
//   2. Nothing moves. The page renders the whole frame, so the slides arriving, and a change of
//      layout, shift no pixel of the scene. The switch shows when its slides do: until then the
//      frame offers nothing to press. The slide on show is drawn first, and the other two follow
//      with nothing pressed.
//   3. Expanding opens the layout on show, from the frame's button and from the slide itself.
//   4. The slide follows the site's palette and mode, picked in the site's header as a reader picks them.
//   5. An accessibility palette fills the bars from texture definitions, and the page put them back
//      in each slide: the baked file keeps one copy for all nine (bake-defs.mjs).
//   6. With JavaScript off the frame says why it is empty, and offers nothing to press.
//   7. axe finds nothing in the scene, light and dark.
//   8. Each choice is big enough to hit (44 px for a finger), and the chosen one is marked by more
//      than its color: a thicker border, and in high contrast (forced colors) the system's
//      selection colors. Nothing in the switch animates, so there is no motion to reduce.
//   9. After leaving the page and coming back, the slide on show is the checked radio's.
//  10. The switch reads in every palette the site offers, light and dark: its words, the chosen
//      one's border and the keyboard's ring.
//  11. A load that fails is not a dead end. Without the baked file the three layouts draw live.
//      Without the island's script the frame keeps its caption and its size, says the slide did not
//      load, and offers nothing to press.
//  12. In a 320 px window no label is cut and the frame stays inside the page.
// Tagged @parity: desktop, and the touch projects at 1440, 820 and 390 (playwright.config.ts). On a
// touch project every press below is a tap, the radios are 44px tall, and at 390 they take their
// own row under the frame's title. All but the axe and palette-contrast tests also run in real
// WebKit (an iPhone and an iPad profile) and in Gecko, and @crosswidth keeps those on `desktop` and
// adds the 390px mouse project.

const SCENE = 'Slide two. They get it in seconds.';
const HEADLINE = 'Revenue grew 22%, led by new customers.';
const LAYOUTS = [
	['Waterfall', 'design-waterfall'],
	['Bars', 'design-bars'],
	['Table', 'design-table'],
] as const;

const require = createRequire(import.meta.url);
const AXE_SRC = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

/** A press as this project's reader makes it: a tap on a touch screen, a click with a mouse. */
type Press = (target: Locator) => Promise<void>;
const pressWith =
	(hasTouch: boolean | undefined): Press =>
	(target) =>
		hasTouch ? target.tap() : target.click();

/** The scene's parts. `scene` is the whole beat: clock line, headline, sentence, the pair, the link. */
function parts(page: Page) {
	const scene = page.locator('.st-scene', { has: page.getByRole('heading', { name: SCENE }) });
	const frame = scene.locator('.ds-frame');
	return { scene, frame, stage: frame.locator('.ds-stage'), group: frame.getByRole('radiogroup', { name: 'Slide layout' }) };
}

/** Bring the scene into view, which loads its island. */
async function toScene(page: Page) {
	await page.getByRole('heading', { name: SCENE }).scrollIntoViewIfNeeded();
	await parts(page).frame.scrollIntoViewIfNeeded();
	return parts(page);
}

/** Wait until the island is in and all three slides are drawn (a baked frame is hidden until it is scaled). */
async function slidesDrawn(page: Page) {
	const { frame, stage } = parts(page);
	await expect(frame).toHaveAttribute('data-ready', '');
	for (const [, id] of LAYOUTS) await expect(stage.locator(`iframe[data-baked="${id}"]`)).toHaveCSS('visibility', 'visible');
}

/** Bring the scene into view and wait for its slides. */
async function sceneDrawn(page: Page) {
	await toScene(page);
	await slidesDrawn(page);
	return parts(page);
}

async function openScene(page: Page) {
	await page.goto('/');
	return sceneDrawn(page);
}

/** Press a radio of the switch, and wait for the browser to check it. */
async function choose(press: Press, group: Locator, label: string) {
	const radio = group.getByRole('radio', { name: label });
	await press(radio);
	await expect(radio).toBeChecked();
}

/**
 * What must not change: the size of the scene, the frame, its caption bar and its stage, and where the
 * last three sit inside the scene.
 */
const boxes = (page: Page) =>
	parts(page).scene.evaluate((scene) => {
		const at = scene.getBoundingClientRect();
		return [scene, ...['.ds-frame', '.ds-frame .live-frame-bar', '.ds-stage'].map((s) => scene.querySelector(s) as Element)].map((el) => {
			const r = el.getBoundingClientRect();
			return `${r.width.toFixed(2)}x${r.height.toFixed(2)} at ${(r.left - at.left).toFixed(2)},${(r.top - at.top).toFixed(2)}`;
		});
	});

/** The site header's controls answer once their island has hydrated; Astro drops its `ssr` attribute then (#32). */
const headerReady = (page: Page) =>
	expect
		.poll(() =>
			page.evaluate(() => {
				const islands = [...document.querySelectorAll('astro-island[component-url*="NavActions"]')];
				return islands.length > 0 && islands.every((i) => !i.hasAttribute('ssr'));
			}),
		)
		.toBe(true);

/**
 * Pick a palette as a reader does: the header's picker. A narrow screen keeps the picker in the
 * header's menu, so there the reader opens the menu, picks, and closes it.
 */
async function pickPalette(page: Page, press: Press, label: string, id: string) {
	await headerReady(page);
	const inHeader = page.locator('.sh-actions [data-slot="select-trigger"][aria-label="Palette"]');
	const narrow = !(await inHeader.isVisible());
	const menu = page.locator('.lx-sheet[role="dialog"]');
	if (narrow) await press(page.getByRole('button', { name: 'Menu', exact: true }));
	await press(narrow ? menu.locator('[data-slot="select-trigger"][aria-label="Palette"]') : inHeader);
	await press(page.getByRole('option', { name: label, exact: true }));
	await expect(page.locator('html')).toHaveAttribute('data-palette', id);
	// The list closes on a pick; the menu is the reader's to close.
	await expect(page.getByRole('option')).toHaveCount(0);
	if (narrow) {
		await press(menu.getByRole('button', { name: 'Close' }));
		await expect(menu).toBeHidden();
	}
}

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet the keyboard works the layout switch: one tab stop, arrows, announced state, a focus ring', async ({ page, hasTouch }) => {
	const press = pressWith(hasTouch);
	const { frame, stage, group } = await openScene(page);
	const radio = (name: string) => group.getByRole('radio', { name });
	/** The ring is an outline on the radio's drawn label (landing.css `.ds-opt`). */
	const ring = (name: string) => radio(name).evaluate((el) => getComputedStyle(el.nextElementSibling as Element).outlineStyle);
	const shown = stage.locator('.ds-layer[data-on]');
	await expect(group.locator('label')).toHaveText(LAYOUTS.map(([label]) => label));
	await expect(radio('Waterfall')).toBeChecked();
	await expect(shown).toHaveAttribute('data-bake-id', 'design-waterfall');

	// A pointer first (a tap on a touch screen): it changes the slide and draws no ring.
	await choose(press, group, 'Bars');
	await expect(shown).toHaveAttribute('data-bake-id', 'design-bars');
	expect(await ring('Bars')).toBe('none');

	// Then the keyboard, from that radio: each arrow moves the focus and the choice, and draws the ring.
	// WebKit does not call that keyboard focus, so the island says it (`data-keys`). The steps stay
	// inside the group's ends: Chromium and Firefox wrap a radio group around, WebKit does not.
	await radio('Bars').focus();
	for (const [key, [label, id]] of [
		['ArrowRight', LAYOUTS[2]],
		['ArrowLeft', LAYOUTS[1]],
		['ArrowLeft', LAYOUTS[0]],
	] as const) {
		await page.keyboard.press(key);
		await expect(radio(label)).toBeFocused();
		await expect(radio(label)).toBeChecked();
		await expect(group.getByRole('radio', { checked: true })).toHaveCount(1);
		await expect(shown).toHaveAttribute('data-bake-id', id);
		// The two slides not on show are out of the accessibility tree and the tab order.
		await expect(stage.locator('.ds-layer[inert]')).toHaveCount(2);
		expect(await ring(label)).toBe('solid');
	}

	// One tab stop: Tab leaves the group for the frame's next control.
	await page.keyboard.press('Tab');
	await expect(frame.getByRole('button', { name: 'Expand the slide: After · one slide' })).toBeFocused();
	// What assistive tech is given: a named group of three radios, one checked.
	await expect(group).toMatchAriaSnapshot(`
		- radiogroup "Slide layout":
		  - radio "Waterfall" [checked]
		  - radio "Bars"
		  - radio "Table"
	`);
	// A pointer again, after the keys: still no ring.
	await choose(press, group, 'Table');
	await expect(shown).toHaveAttribute('data-bake-id', 'design-table');
	expect(await ring('Table')).toBe('none');
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet the choices: each is big enough to hit, and the chosen one is marked by more than its color', async ({ page }) => {
	const { frame, group } = await openScene(page);
	// Nothing here moves, so there is no motion to reduce: no choice and no slide has a transition or an animation.
	const motion = await frame.evaluate((f) => {
		const parts = [...f.querySelectorAll('.ds-opt span, .ds-layer')];
		const moving = parts.filter((el) => {
			const cs = getComputedStyle(el);
			return cs.animationName !== 'none' || cs.transitionDuration.split(',').some((d) => Number.parseFloat(d) > 0);
		});
		return [parts.length, moving.length];
	});
	expect(motion).toEqual([6, 0]);

	// A finger gets 44 px, a mouse at least 24 px (WCAG 2.5.5 and 2.5.8).
	const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
	const heights = await group.locator('label').evaluateAll((labels) => labels.map((l) => l.getBoundingClientRect().height));
	expect(heights).toHaveLength(3);
	for (const h of heights) expect(h).toBeGreaterThanOrEqual(coarse ? 44 : 24);

	// The chosen radio's border is thicker (an inset ring on top of its 1px border).
	const borders = () =>
		group.getByRole('radio').evaluateAll((radios) =>
			(radios as HTMLInputElement[]).map((r) => [r.checked, getComputedStyle(r.nextElementSibling as Element).boxShadow === 'none' ? 'thin' : 'thick']),
		);
	expect(await borders()).toEqual([
		[true, 'thick'],
		[false, 'thin'],
		[false, 'thin'],
	]);

	// High contrast (forced colors) repaints borders and fills alike and drops shadows, so the chosen
	// radio takes the system's selection colors, and its keyboard ring the system's text color.
	await page.emulateMedia({ forcedColors: 'active' });
	const system = await page.evaluate(() => {
		const probe = document.body.appendChild(document.createElement('span'));
		const read = (color: string) => {
			probe.style.color = color;
			return getComputedStyle(probe).color;
		};
		const colors = { fill: read('Highlight'), text: read('HighlightText'), ringColor: read('CanvasText') };
		probe.remove();
		return colors;
	});
	await group.getByRole('radio', { name: 'Waterfall' }).focus();
	await page.keyboard.press('ArrowRight');
	const chosen = group.getByRole('radio', { name: 'Bars' });
	await expect(chosen).toBeChecked();
	const drawn = await chosen.evaluate((el) => {
		const cs = getComputedStyle(el.nextElementSibling as Element);
		return { fill: cs.backgroundColor, text: cs.color, ring: cs.outlineStyle, ringColor: cs.outlineColor, innerLine: cs.boxShadow };
	});
	expect(drawn).toEqual({ ...system, ring: 'solid', innerLine: 'none' });
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet nothing moves when the slides arrive, or when the layout changes', async ({ page, hasTouch }) => {
	const press = pressWith(hasTouch);
	// Hold the demos' script, so the scene is first measured exactly as the page rendered it.
	const holds = routeHolds();
	await page.route(/\/_astro\/LiveDemos\.[^/]+\.js$/, async (route) => {
		await holds.hold();
		await route.continue();
	});
	// Not the `load` event: WebKit and Gecko hold it until the held script arrives.
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	const { frame, group } = await toScene(page);
	await holds.held();
	await expect(frame).not.toHaveAttribute('data-ready', /.*/);
	// Until the island is in there is no slide to switch or to expand, and the frame offers neither.
	await expect(group).toBeHidden();
	await expect(frame.locator('.live-frame-expand')).toBeHidden();
	await expect(frame.locator('.live-frame-zoom')).toBeHidden();
	// Not loaded yet is not failed: the island holds the page's placeholder, so the failure line stays away.
	await expect(frame.locator('.ds-failed')).toBeHidden();
	const rendered = await boxes(page);
	// Which slides the stage holds, each time one joins it.
	await frame.locator('.ds-stage').evaluate((stage) => {
		const seen: string[] = [];
		(window as unknown as { dsSeen: string[] }).dsSeen = seen;
		new MutationObserver(() => {
			const now = [...stage.querySelectorAll('iframe[data-baked]')].map((f) => f.getAttribute('data-baked')).join(' ');
			if (now && now !== seen.at(-1)) seen.push(now);
		}).observe(stage, { childList: true, subtree: true });
	});

	holds.releaseAll();
	await slidesDrawn(page);
	await expect(group).toBeVisible();
	await expect(frame.locator('.live-frame-expand')).toBeVisible();
	expect(await boxes(page), 'the scene after its slides arrived').toEqual(rendered);
	// The slide on show is drawn first, alone; the other two follow with nothing pressed
	// (DesignDemo.tsx: three frames at once kept the one a reader sees waiting on the two they do not).
	expect(await page.evaluate(() => (window as unknown as { dsSeen: string[] }).dsSeen)).toEqual(['design-waterfall', 'design-waterfall design-bars design-table']);

	// A change of layout: no control in the scene moves, and no size changes.
	const still = await watchStillness(page, '.st-scene:has(.ds-frame)');
	for (const [label, id] of [LAYOUTS[1], LAYOUTS[2], LAYOUTS[0]]) {
		await choose(press, group, label);
		await expect(frame.locator('.ds-layer[data-on]')).toHaveAttribute('data-bake-id', id);
		expect(await boxes(page), `the scene showing ${label}`).toEqual(rendered);
	}
	// The switch is instant: nothing in the stage animates, so reduced motion has nothing to turn off.
	expect(await frame.locator('.ds-stage').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	expect(await still.unexpected()).toEqual([]);
	await still.stop();
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet expanding opens the layout on show, from the button and from the slide', async ({ page, hasTouch }) => {
	const press = pressWith(hasTouch);
	const { frame, group } = await openScene(page);
	// The expand listener is an island hydrated at idle; Astro drops its `ssr` attribute once it has (#32).
	await expect(page.locator('astro-island[component-url*="SlideExpand"]')).not.toHaveAttribute('ssr', /.*/);
	await choose(press, group, 'Table');
	await press(frame.getByRole('button', { name: 'Expand the slide: After · one slide' }));
	const dialog = page.getByRole('dialog', { name: 'After · one slide · Table' });
	await expect(dialog).toBeVisible();
	await expect(dialog.locator('iframe[data-baked="design-table"]')).toHaveCSS('visibility', 'visible');
	// The slide itself is the other way in: the layer over it takes the press.
	await press(dialog.getByRole('button', { name: 'Close' }));
	await expect(dialog).toBeHidden();
	await press(frame.locator('.live-frame-zoom'));
	await expect(dialog).toBeVisible();
	await expect(dialog.locator('iframe[data-baked="design-table"]')).toHaveCSS('visibility', 'visible');
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet the slide on show is the checked radio’s after leaving the page and coming back', async ({ page, hasTouch }) => {
	const { stage, group } = await openScene(page);
	await choose(pressWith(hasTouch), group, 'Table');
	await expect(stage.locator('.ds-layer[data-on]')).toHaveAttribute('data-bake-id', 'design-table');
	await page.goto('/features/');
	await page.goBack();
	// A browser puts the radios back as they were left (Chromium, Firefox and WebKit all do today), and
	// the island takes up what it finds: the slide and the radios never disagree.
	await sceneDrawn(page);
	const checked = await group.getByRole('radio', { checked: true }).getAttribute('value');
	await expect(stage.locator('.ds-layer[data-on]')).toHaveAttribute('data-bake-id', `design-${checked}`);
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet the slide follows the palette and the mode a reader picks in the site’s header', async ({ page, hasTouch }) => {
	const press = pressWith(hasTouch);
	const { stage } = await openScene(page);
	const slide = stage.locator('iframe[data-baked="design-waterfall"]');
	const ground = () => slide.evaluate((f: HTMLIFrameElement) => getComputedStyle(f.contentDocument?.querySelector('section') as Element).backgroundColor);
	const mode = () => slide.evaluate((f: HTMLIFrameElement) => f.contentDocument?.getElementById('bk-mode')?.textContent);
	const html = page.locator('html');
	const cuoio = await ground();
	expect(await mode()).toBe(':root{color-scheme:light}');

	// The palette, from the header's picker (in the header's menu on a narrow screen).
	await pickPalette(page, press, 'Indaco', 'indaco');
	await expect.poll(ground, 'the slide takes the new palette').not.toBe(cuoio);
	const indaco = await ground();

	// The mode, from the header's button. It steps through three stops (the system's, dark, light), and
	// stamps the stop on <html>: wait for each stamp, and stop at dark.
	const modeButton = page.locator('.sh-actions button[aria-label^="Color mode"]');
	for (let presses = 0; presses < 2 && (await html.getAttribute('data-mode')) !== 'dark'; presses++) {
		const stop = (await html.getAttribute('data-mode-pref')) ?? '';
		await press(modeButton);
		await expect(html).not.toHaveAttribute('data-mode-pref', stop);
	}
	await expect(html).toHaveAttribute('data-mode', 'dark');
	await expect.poll(mode, 'the slide takes the new mode').toBe(':root{color-scheme:dark}');
	await expect.poll(ground).not.toBe(indaco);
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet an accessibility palette fills the bars with textures the slide holds', async ({ page, hasTouch }) => {
	const { stage } = await openScene(page);
	await pickPalette(page, pressWith(hasTouch), 'Deuteranopia', 'a11y-deuteranopia');
	for (const id of ['design-waterfall', 'design-bars']) {
		const textures = () =>
			stage.locator(`iframe[data-baked="${id}"]`).evaluate((f: HTMLIFrameElement) => {
				const doc = f.contentDocument as Document;
				const fills = [...doc.querySelectorAll('article *')].map((el) => /^url\("#([^"]+)"\)/.exec(getComputedStyle(el).fill)?.[1]).filter((x) => x !== undefined);
				return {
					filled: fills.length,
					// A fill that names a pattern the document lacks paints nothing: the bar would be blank.
					missing: fills.filter((x) => doc.getElementById(x)?.tagName.toLowerCase() !== 'pattern'),
					copies: doc.querySelectorAll('svg.fey-a11y-defs').length,
					markerLeft: doc.documentElement.outerHTML.includes('bk-defs'),
				};
			});
		// Six bars, one per line of the memo. Polled: the palette's sheet is fetched, then swapped in.
		await expect.poll(textures, id).toEqual({ filled: 6, missing: [], copies: 1, markerLeft: false });
	}
});

test('@parity the switch reads in every palette the site offers, light and dark', async ({ page }) => {
	// Colors are the stylesheet's, the same in every engine, so one engine reads them (the @parity projects).
	const weakest: Record<string, string> = {};
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		const { group } = await openScene(page);
		await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
		// The header's island stamps the stored palette when it hydrates; after that the attribute is ours to set.
		await headerReady(page);
		// Bars chosen by the keyboard: the chosen look and the ring are both on screen.
		await group.getByRole('radio', { name: 'Waterfall' }).focus();
		await page.keyboard.press('ArrowRight');
		await expect(group.getByRole('radio', { name: 'Bars' })).toBeChecked();
		// Every palette the picker lists (its labels are all in the page's HTML). Set by hand here: 36
		// looks at one page. The road from the picker to this attribute is the test above.
		const palettes = await page.evaluate(() => [...new Set([...document.querySelectorAll('.sh-actions [data-palette-label]')].map((n) => n.getAttribute('data-palette-label') ?? ''))]);
		expect(palettes.length, 'the palettes the header lists').toBeGreaterThanOrEqual(18);
		for (const palette of palettes) {
			await page.evaluate((name) => document.documentElement.setAttribute('data-palette', name), palette);
			const ratios = await page.evaluate(() => {
				// One pixel of canvas resolves any CSS color, and layers one over another as the page paints them.
				const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
				const paint = (colors: string[]) => {
					g.fillStyle = '#fff';
					g.fillRect(0, 0, 1, 1);
					for (const c of colors) {
						g.fillStyle = c;
						g.fillRect(0, 0, 1, 1);
					}
					return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
				};
				const light = (rgb: number[]) => {
					const [r, gr, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
					return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
				};
				const ratio = (a: number[], b: number[]) => {
					const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
					return (hi + 0.05) / (lo + 0.05);
				};
				/** Every background from the page down to `el`, outermost first. */
				const grounds = (el: Element) => {
					const chain: string[] = [];
					for (let a: Element | null = el; a; a = a.parentElement) chain.unshift(getComputedStyle(a).backgroundColor);
					return chain;
				};
				const labels = [...document.querySelectorAll<HTMLElement>('.ds-opt span')];
				const chosen = labels.find((l) => (l.previousElementSibling as HTMLInputElement).checked) as HTMLElement;
				const other = labels.find((l) => !(l.previousElementSibling as HTMLInputElement).checked) as HTMLElement;
				const bar = document.querySelector('.ds-frame .live-frame-bar') as Element;
				const [onBar, onChosen, onOther] = [bar, chosen, other].map((el) => paint(grounds(el)));
				const [cs, os] = [getComputedStyle(chosen), getComputedStyle(other)];
				return {
					'the words of a choice not chosen': ratio(paint([...grounds(other), os.color]), onOther),
					'the words of the chosen one': ratio(paint([...grounds(chosen), cs.color]), onChosen),
					'the chosen one’s border against the bar': ratio(paint([...grounds(bar), cs.borderTopColor]), onBar),
					'the chosen one’s border against its fill': ratio(paint([...grounds(chosen), cs.borderTopColor]), onChosen),
					'the keyboard’s ring against the bar': cs.outlineStyle === 'solid' ? ratio(paint([...grounds(bar), cs.outlineColor]), onBar) : 0,
				};
			});
			// WCAG 1.4.3 for words (4.5 to 1), 1.4.11 for the marks that carry state and focus (3 to 1).
			for (const [what, value] of Object.entries(ratios)) {
				const floor = what.startsWith('the words') ? 4.5 : 3;
				expect(value, `${what}, ${palette} ${scheme}`).toBeGreaterThanOrEqual(floor);
				if (!weakest[what] || value < Number.parseFloat(weakest[what])) weakest[what] = `${value.toFixed(2)} (${palette} ${scheme})`;
			}
		}
	}
	test.info().annotations.push({ type: 'weakest contrast', description: JSON.stringify(weakest) });
});

test('@parity axe finds nothing in the scene, in light and dark', async ({ page }) => {
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await openScene(page);
		// Evaluated, not added as a script tag: the site's content security policy refuses an inline script (as axe-site.spec.ts does).
		await page.evaluate(AXE_SRC);
		const found = await page.evaluate(async () => {
			const scene = document.querySelector('.st-scene:has(.ds-frame)') as Element;
			type Rule = { id: string; nodes: { target: string[]; any?: { data?: { messageKey?: string } }[] }[] };
			const axe = (window as unknown as { axe: { run(el: Element, o: unknown): Promise<{ violations: Rule[]; incomplete: Rule[] }> } }).axe;
			// The baked slides are script-less frames axe cannot enter; a deck's own markup is scanned on the engine side
			// (test/integration/invariants/axe-a11y.test.js). This is the page's part: the frame, the switch, the memo.
			const r = await axe.run(scene, { iframes: false, runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'] } });
			const exact = r.incomplete.filter((i) => i.id === 'color-contrast').flatMap((i) => i.nodes.filter((n) => n.any?.some((a) => a.data?.messageKey === 'equalRatio')));
			return [...r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`)), ...exact.map((n) => `color-contrast (ink equals ground): ${n.target.join(' ')}`)];
		});
		expect(found, `axe, ${scheme}`).toEqual([]);
	}
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet without the baked file the three layouts draw live, and the switch and the expand button work', async ({ page, hasTouch }) => {
	const press = pressWith(hasTouch);
	// The file the page's slides come from does not load: the page draws each slide with the engine instead.
	await page.route(/\/home-bake\/bake\.json$/, (route) => route.abort());
	await page.goto('/');
	const { frame, stage, group } = await toScene(page);
	await expect(frame).toHaveAttribute('data-ready', '');
	await expect(stage.locator('iframe[data-baked]')).toHaveCount(0);
	// Each layer holds a live frame with its own layout of the one slide.
	for (const [id, layout] of [
		['design-waterfall', 'section.waterfall'],
		['design-bars', 'section.bar.row'],
		['design-table', 'section.list-tabular.metric'],
	] as const) {
		const slide = stage.locator(`.ds-layer[data-bake-id="${id}"] iframe.live`).contentFrame();
		await expect(slide.locator(layout).getByRole('heading', { name: HEADLINE })).toHaveCount(1);
	}
	await choose(press, group, 'Bars');
	await expect(stage.locator('.ds-layer[data-on]')).toHaveAttribute('data-bake-id', 'design-bars');
	await expect(page.locator('astro-island[component-url*="SlideExpand"]')).not.toHaveAttribute('ssr', /.*/);
	await press(frame.getByRole('button', { name: 'Expand the slide: After · one slide' }));
	const dialog = page.getByRole('dialog', { name: 'After · one slide · Bars' });
	await expect(dialog.locator('iframe.live').contentFrame().locator('section.bar.row').getByRole('heading', { name: HEADLINE })).toHaveCount(1);
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet without the island’s script the frame keeps its caption and its size, says so, and offers nothing to press', async ({ page }) => {
	// The script both deferred demos share is held, then refused: the state a reader on a failing
	// connection is left in. Held first, so the frame is measured while the script is still on its way.
	const holds = routeHolds();
	await page.route(/\/_astro\/HomeDemo\.[^/]+\.js$/, async (route) => {
		await holds.hold();
		await route.abort();
	});
	await page.goto('/');
	const { scene, frame, stage, group } = await toScene(page);
	await holds.held();
	await page.evaluate(() => document.fonts.ready);
	const failure = stage.locator('.ds-failed');
	// On its way: the island holds its loader, and the frame says nothing yet.
	await expect(stage.locator('astro-island [aria-busy]')).toHaveCount(1);
	await expect(failure).toBeHidden();
	const waiting = await boxes(page);

	holds.releaseAll();
	// React gives up on an island whose code did not arrive, and leaves it empty.
	await expect(stage.locator('astro-island')).toBeEmpty();
	await expect(failure).toBeVisible();
	await expect(failure).toHaveText('The slide did not load. Reload the page to see it.');
	// The line covers the stage: no skeleton is left pulsing around it.
	expect(await failure.evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height].join('x'))).toBe(
		await stage.evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height].join('x')),
	);
	// Nothing to press that would do nothing, and nothing moved.
	await expect(frame).not.toHaveAttribute('data-ready', /.*/);
	await expect(group).toBeHidden();
	await expect(frame.locator('.live-frame-expand')).toBeHidden();
	await expect(frame.locator('.live-frame-zoom')).toBeHidden();
	expect(await boxes(page), 'the scene after its script failed').toEqual(waiting);
	// The scene still reads whole around it.
	await expect(scene.getByRole('heading', { name: SCENE })).toBeVisible();
	await expect(scene.getByText('Before · the memo')).toBeVisible();
	await expect(frame.locator('.live-frame-title')).toHaveText('After · one slide');
});

test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet in a 320 px window no label of the switch is cut and the frame stays inside the page', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 720 });
	const { frame, group } = await openScene(page);
	const fit = await group.locator('label span').evaluateAll((labels) => labels.map((l) => [l.textContent, l.scrollWidth <= l.clientWidth, l.scrollHeight <= l.clientHeight]));
	expect(fit).toEqual(LAYOUTS.map(([label]) => [label, true, true]));
	// The frame inside the page, and each thing in its caption bar inside the bar: a choice that sticks out
	// of the frame can still be inside the page.
	const edges = await frame.evaluate((f) => {
		const within = (el: Element, left: number, right: number) => {
			const r = el.getBoundingClientRect();
			return r.left >= left && r.right <= right;
		};
		const bar = (f.querySelector('.live-frame-bar') as Element).getBoundingClientRect();
		return [within(f, 0, document.documentElement.clientWidth), ...[...f.querySelectorAll('.ds-opt, .live-frame-expand, .live-frame-title')].map((el) => within(el, bar.left, bar.right))];
	});
	expect(edges).toEqual([true, true, true, true, true, true]);
	// The three choices share one row, under the title.
	const tops = await group.locator('label').evaluateAll((labels) => labels.map((l) => Math.round(l.getBoundingClientRect().top)));
	expect(new Set(tops).size).toBe(1);
});

test.describe('with JavaScript off', () => {
	// No storage pin: seeding it navigates and runs script, which hangs Gecko with script off (concepts-hero-controls.spec.ts).
	test.use({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });

	test('@parity @crosswidth @gecko @webkit-phone @webkit-tablet the frame says why it is empty, and offers nothing to press', async ({ page }) => {
		await page.goto('/');
		const { scene, frame } = parts(page);
		// The scene still reads whole: its headline, its sentence, the memo and the frame's caption.
		await expect(scene.getByRole('heading', { name: SCENE })).toBeVisible();
		await expect(scene.getByText('Before · the memo')).toBeVisible();
		await expect(frame.locator('.live-frame-title')).toHaveText('After · one slide');
		// By class, not by text: Playwright's text matching skips everything inside a <noscript>.
		const lines = frame.locator('.ds-off');
		await expect(lines.filter({ visible: true })).toHaveCount(1);
		await expect(frame.locator('noscript .ds-off')).toBeVisible();
		await expect(frame.locator('noscript .ds-off')).toHaveText('Turn on JavaScript to see the slide.');
		// The other line is for a script that failed to load, not for one that was never asked for.
		await expect(frame.locator('.ds-failed')).toBeHidden();
		await expect(frame.locator('.live-frame-expand')).toBeHidden();
		await expect(frame.locator('.live-frame-zoom')).toBeHidden();
		// The switch is gone, space and all: on a phone it leaves no empty row under the title.
		await expect(frame.locator('.live-frame-tools')).toHaveCSS('display', 'none');
	});
});
