import type { Page } from '@playwright/test';
import { layoutSettled, motionSettled } from './barriers';
import { insertVia, openDeckInCompose, savedDeck } from './compose-insert';
import { turnedClear } from './side-cutout';
import { expect, studioUndo, test } from './studio-fixture';
import { witnessTap } from './tap-witness';

/**
 * COMPOSE — the avatar and icon editors.
 *
 * Compose draws every avatar and icon as the slide draws it, as one inline object: a tap selects it and opens one editor, and each
 * pick rewrites ONLY the word the author changed (docs/src/lib/compose/inline-objects.ts, lib/core/segno-edit.js). The oracle is the
 * PERSISTED SOURCE, whole deck, byte for byte, with one substitution. The two promises that would hurt an author silently are an edit
 * that rewrites bytes it was not asked to touch and a deck that changes just because it was opened, so they carry `@smoke`.
 * Design: engineering/decisions/2026-10-21-compose-point-and-click.md §3.
 */

const DECK = ['<!-- @meta{layout=content} -->', '', '## Team', '', 'Lead `!{Ada Okafor, c3}` works with `^{database, lg}` on the `{LIVE, c2}` store.', '', 'Plain line here.'].join('\n');

const editor = (page: Page) => page.locator('[data-slot="popover-content"]');
const avatarButton = (page: Page) => page.getByRole('button', { name: 'Edit avatar Ada Okafor' });
const iconButton = (page: Page) => page.getByRole('button', { name: 'Edit icon database' });

test.describe('compose avatar and icon editors', () => {
	test('@smoke an avatar and an icon are drawn as the slide draws them, and opening the deck writes nothing', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await expect(page.locator('.cs-npill .fey-avatar svg')).toHaveCount(1, { timeout: 20_000 });
		await expect(page.locator('.cs-npill .fey-icon svg')).toHaveCount(1);
		// DRAWN, not merely present: the Studio page has no Feybon Icons font, so the icon draws its <svg> and hides its glyph,
		// whose character would fall back to a text face ("ā" for database; Compose sweep, 2026-12-07).
		await expect(page.locator('.cs-npill .fey-icon svg')).toBeVisible();
		await expect(page.locator('.cs-npill .fey-icon-glyph')).toBeHidden();
		await expect(page.locator('.cs-npill .fey-pill')).toHaveCount(1);
		// A click that opens and closes an editor changes no bytes either.
		await avatarButton(page).click();
		await expect(editor(page)).toBeVisible();
		await editor(page).getByRole('button', { name: 'Done' }).click();
		await expect(editor(page)).toHaveCount(0);
		// Polled: the save is debounced (~400ms, `persistedSource` in studio-fixture.ts); a single read raced it on CI.
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	test('@smoke a trait pick writes one word and leaves every other byte alone', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await avatarButton(page).click();
		await editor(page).getByRole('button', { name: /Face and clothes/ }).click();
		await editor(page).getByRole('radio', { name: 'Hair: Bob' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('!{Ada Okafor, c3}', '!{Ada Okafor, c3, hair=bob}'));
		// The pick is shown as chosen, and "From name" says what the name would have picked.
		await expect(editor(page).getByRole('radio', { name: 'Hair: Bob' })).toHaveAttribute('aria-checked', 'true');
		await editor(page).getByRole('radio', { name: /^Hair: From name/ }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	test('tile color, size and shape write their words, and Standard removes the size word', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await avatarButton(page).click();
		await editor(page).getByRole('radio', { name: 'Color 5' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('!{Ada Okafor, c3}', '!{Ada Okafor, c5}'));
		await editor(page).getByRole('radio', { name: 'Size: Large' }).click();
		await expect.poll(() => savedDeck(page)).toContain('!{Ada Okafor, c5, lg}');
		await editor(page).getByRole('radio', { name: 'Shape: Square' }).click();
		await expect.poll(() => savedDeck(page)).toContain('!{Ada Okafor, c5, lg, square}');
		await editor(page).getByRole('radio', { name: 'Size: Standard' }).click();
		await expect.poll(() => savedDeck(page)).toContain('!{Ada Okafor, c5, square}');
	});

	test('the name is written when the author leaves the field, and the face follows it', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await avatarButton(page).click();
		const name = editor(page).getByRole('textbox', { name: 'Name' });
		await name.fill('Grace Hopper');
		// Nothing is written on each key.
		// Polled: the save is debounced (~400ms, `persistedSource` in studio-fixture.ts); a single read raced it on CI.
		await expect.poll(() => savedDeck(page)).toBe(DECK);
		await name.press('Enter');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('!{Ada Okafor, c3}', '!{Grace Hopper, c3}'));
		await expect(page.getByRole('button', { name: 'Edit avatar Grace Hopper' })).toBeVisible();
	});

	test('Undo takes a pick back as one step, and the editor follows', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await avatarButton(page).click();
		await editor(page).getByRole('radio', { name: 'Shape: Square' }).click();
		await expect.poll(() => savedDeck(page)).toContain('!{Ada Okafor, c3, square}');
		await editor(page).getByRole('button', { name: 'Done' }).click();
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	// EVERY PICK SHOWS IN THE PREVIEW. The panel's preview drew the icon at Large and the avatar at Extra large whatever was written,
	// so a size pick changed the slide and not the preview (owner, 2026-12-08). Both drawings grow with each size, and the preview's
	// box keeps one height, so the panel does not jump.
	for (const o of [
		{ name: 'icon', open: iconButton, drawn: '.fey-icon', sizes: ['Small', 'Standard', 'Large'] },
		{ name: 'avatar', open: avatarButton, drawn: '.fey-avatar', sizes: ['Small', 'Standard', 'Large', 'Extra large'] },
	])
		test(`@crosswidth @webkit-phone @gecko an ${o.name}'s size shows in its preview and on the slide`, async ({ page }) => {
			await openDeckInCompose(page, DECK);
			await o.open(page).click();
			// A popover on a wide screen, a sheet on a phone.
			const panel = page.locator('[data-slot="popover-content"], [data-slot="sheet-content"]').first();
			const preview = panel.locator(o.drawn).first();
			const inline = page.locator(`.cs-npill ${o.drawn}`).first();
			const box = panel.locator(`div:has(> article > section > ${o.drawn})`).first();
			const widths: { preview: number; inline: number; box: number }[] = [];
			for (const size of o.sizes) {
				await panel.getByRole('radio', { name: `Size: ${size}` }).click();
				await expect(panel.getByRole('radio', { name: `Size: ${size}` })).toHaveAttribute('aria-checked', 'true');
				const w = (l: typeof preview) => l.evaluate((e) => e.getBoundingClientRect().width);
				const prev = widths.at(-1);
				if (prev) await expect.poll(() => w(preview), `the preview at ${size}`).toBeGreaterThan(prev.preview);
				widths.push({ preview: await w(preview), inline: await w(inline), box: await box.evaluate((e) => e.getBoundingClientRect().height) });
			}
			for (let i = 1; i < widths.length; i++) expect(widths[i].inline, `the slide at ${o.sizes[i]}`).toBeGreaterThan(widths[i - 1].inline);
			expect(new Set(widths.map((x) => Math.round(x.box))).size, `the preview's box height: ${widths.map((x) => x.box).join(', ')}`).toBe(1);
			const frame = await panel.boundingBox();
			const last = await preview.boundingBox();
			expect(last && frame && last.x >= frame.x && last.x + last.width <= frame.x + frame.width, 'the largest size fits the panel').toBe(true);
		});

	// THE PREVIEW STAYS IN VIEW. Scrolled to a control further down, the panel kept its preview above the fold, out of sight
	// (owner, 2026-12-08). It is pinned to the top of the scroll area, opaque, over the controls that pass under it.
	for (const o of [
		{ name: 'icon', open: iconButton, drawn: '.fey-icon' },
		{ name: 'avatar', open: avatarButton, drawn: '.fey-avatar' },
	])
		test(`@crosswidth @webkit-phone @gecko an ${o.name}'s preview stays in view while its panel scrolls`, async ({ page }) => {
			await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 560 });
			await openDeckInCompose(page, DECK);
			await o.open(page).click();
			const panel = page.locator('[data-slot="popover-content"], [data-slot="sheet-content"]').first();
			const drawn = panel.locator(o.drawn).first();
			await expect(drawn).toBeVisible();
			const state = () =>
				drawn.evaluate((d) => {
					const stage = d.closest('[aria-hidden="true"]') as HTMLElement;
					let scroller = stage.parentElement as HTMLElement;
					while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement as HTMLElement;
					const s = scroller.getBoundingClientRect();
					const b = stage.getBoundingClientRect();
					const r = d.getBoundingClientRect();
					const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
					const frame = stage.closest('[data-slot="popover-content"], [data-slot="sheet-content"]') as HTMLElement;
					return { room: scroller.scrollHeight - scroller.clientHeight, scrolled: scroller.scrollTop, gap: b.top - s.top, onTop: !!hit && stage.contains(hit), bg: getComputedStyle(stage).backgroundColor, frameBg: getComputedStyle(frame).backgroundColor };
				});
			// Read only a panel at rest: the phone sheet slides in for 500ms, and under load the scroll and the read landed
			// mid-slide, the stage 2px off the top or under the controls (2026-12-15).
			const PANEL = '[data-slot="popover-content"], [data-slot="sheet-content"]';
			await motionSettled(page, PANEL);
			await drawn.evaluate((d) => {
				let el = d.parentElement as HTMLElement;
				while (el && getComputedStyle(el).overflowY !== 'auto') el = el.parentElement as HTMLElement;
				el.scrollTop = el.scrollHeight;
			});
			await layoutSettled(page);
			const after = await state();
			expect(after.room, 'the panel has room to scroll at this height').toBeGreaterThan(40);
			expect(after.scrolled, 'the panel scrolled').toBeGreaterThan(40);
			expect(Math.abs(after.gap), 'the preview sits at the top of the scroll area').toBeLessThanOrEqual(1);
			expect(after.onTop, 'the preview is drawn over the controls, not under them').toBe(true);
			expect(after.bg, 'the preview is opaque').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
			expect(after.bg, 'the preview is the panel\'s own color').toBe(after.frameBg);
		});

	// THE FIRST ROW CLEARS THE HEADER. The phone sheet's body has no top padding (a pinned preview needs the scroll edge), so the
	// panel inside takes that room; without it the first label touched the sheet's header line (owner sweep, 2026-12-08).
	test('@webkit-phone @mobile on a phone, each panel\'s first row sits clear of the sheet header', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		for (const open of [avatarButton, iconButton, (p: Page) => p.getByRole('button', { name: 'Edit pill LIVE' })]) {
			await open(page).click();
			const sheet = page.locator('[data-slot="sheet-content"]');
			await expect(sheet).toBeVisible();
			const gap = () =>
				sheet.evaluate((s) => {
					const head = s.querySelector('[data-slot="sheet-header"], header') ?? s.firstElementChild;
					const body = [...s.querySelectorAll('*')].find((e) => getComputedStyle(e).overflowY === 'auto') as HTMLElement;
					const first = body.firstElementChild?.firstElementChild as HTMLElement;
					return first.getBoundingClientRect().top - (head as HTMLElement).getBoundingClientRect().bottom;
				});
			await expect.poll(gap, 'the first row sits at least 12px below the header').toBeGreaterThanOrEqual(12);
			await sheet.getByRole('button', { name: 'Done' }).click();
			await expect(sheet).toBeHidden();
		}
	});

	// THE FIELD YOU TYPE IN STAYS ABOVE THE KEYBOARD. The phone sheet lifts clear of the keyboard and shortens, and the icon's
	// Spoken name, low in the panel, was left under the keyboard (owner, iPhone, 2026-12-08). While typing, its row is pinned at
	// the keyboard's top (`PINNED_FIELD_ROW`, bottom: var(--kb)); emulation has no keyboard (--kb is 0), so this checks the pin.
	test('@webkit-phone @mobile on a phone, the field being typed in pins itself above the keyboard', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await iconButton(page).click();
		const input = page.getByRole('textbox', { name: 'Spoken name' });
		await input.click();
		await expect(input).toBeFocused();
		const pin = () =>
			input.evaluate((el) => {
				const row = el.closest('div:has(> span[id])') as HTMLElement;
				const r = el.getBoundingClientRect();
				const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				return { pos: getComputedStyle(row).position, bottomGap: innerHeight - row.getBoundingClientRect().bottom, onTop: hit === el || el.contains(hit) };
			});
		await expect.poll(async () => (await pin()).pos, 'the row is pinned while typing').toBe('fixed');
		// The claim is about where the row rests, so wait for it to rest there (HARD RULE #32): one read right after the pin
		// once caught it 8.73px above the line in an 843-test run. Not reproduced (0 of 80 loaded runs) and not `--kb`, which is
		// whole pixels; whatever moved it settles. The read after the wait checks the line once more, so a row still moving at
		// that moment fails; a row that leaves the line later is not checked.
		await expect.poll(async () => Math.abs((await pin()).bottomGap), 'the row sits on the keyboard line (the screen bottom here)').toBeLessThanOrEqual(1);
		const p = await pin();
		expect(Math.abs(p.bottomGap), 'and stays there').toBeLessThanOrEqual(1);
		expect(p.onTop, 'nothing covers the field').toBe(true);
		await page.keyboard.press('Tab');
		await expect.poll(async () => (await pin()).pos, 'and lets go when the author leaves it').not.toBe('fixed');
	});

	test('an icon: its options write one word each, and Change icon picks from the grid', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await iconButton(page).click();
		await expect(editor(page)).toBeVisible();
		await editor(page).getByRole('radio', { name: 'Color 4' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('^{database, lg}', '^{database, lg, c4}'));
		await editor(page).getByRole('radio', { name: 'Size: Standard' }).click();
		await expect.poll(() => savedDeck(page)).toContain('^{database, c4}');
		await editor(page).getByRole('radio', { name: 'Look: Etch' }).click();
		await expect.poll(() => savedDeck(page)).toContain('^{database, c4, etch}');
		// The grid is the icon set, drawn and searchable; the editor stays open under it.
		await editor(page).getByRole('button', { name: 'Change icon' }).click();
		await page.getByRole('textbox', { name: 'Search icons' }).fill('server');
		await page.getByRole('button', { name: /^server/ }).first().click();
		await expect.poll(() => savedDeck(page)).toContain('^{server, c4, etch}');
		await expect(editor(page)).toBeVisible();
	});

	test('the icon grid keeps clear of the camera of a phone held sideways', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await iconButton(page).click();
		await editor(page).getByRole('button', { name: 'Change icon' }).click();
		await expect(page.getByRole('button', { name: /^server/ }).first()).toBeVisible();
		await turnedClear(page, '[role=dialog][data-state=open]:has([placeholder^="Search"], [aria-label="Search icons"])');
	});

	// A tablet held upright, and its neighbors: the editor stood over the grid it had opened and hid the first column of icons.
	for (const [width, height] of [[768, 1024], [820, 1180], [1024, 768]] as const)
		test(`at ${width}px the editor lies under the icon grid it opens, and comes back on top after it`, async ({ page }) => {
			await page.setViewportSize({ width, height });
			await openDeckInCompose(page, DECK);
			await iconButton(page).click();
			const back = editor(page).getByRole('button', { name: 'Change icon' });
			await back.click();
			const grid = page.getByRole('dialog', { name: 'Insert an icon' });
			await motionSettled(page, '[role="dialog"]');
			// What lies on top for the EYE: an editor behind an open picker takes no presses, so the hit test would look through it.
			await editor(page).evaluate((box) => box.style.setProperty('pointer-events', 'auto', 'important'));
			/** The icons on the screen, and those another thing lies over at any of four points. */
			const look = () =>
				grid.evaluate((panel) => {
					const icons = [...panel.querySelectorAll('button')].filter((b) => {
						const r = b.getBoundingClientRect();
						return r.width > 40 && r.top > 130 && r.bottom < innerHeight;
					});
					const covered = icons.filter((b) => {
						const r = b.getBoundingClientRect();
						return [0.1, 0.4, 0.6, 0.9].some((x) => !b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)));
					});
					return { seen: icons.length > 8, covered: covered.map((b) => b.textContent) };
				});
			await expect.poll(look).toEqual({ seen: true, covered: [] });
			// While the grid slides away the editor stays under it: the first frame of its leaving says so.
			await grid.evaluate((sheet) => {
				const wrapper = document.querySelector('[data-slot="popover-content"]')?.parentElement as HTMLElement;
				const seen: { first: 'over' | 'under' | null } = { first: null };
				(window as unknown as { __leaving: typeof seen }).__leaving = seen;
				const read = () => {
					if (!sheet.isConnected) return;
					if (sheet.getAttribute('data-state') !== 'closed') return void requestAnimationFrame(read);
					seen.first = Number(getComputedStyle(wrapper).zIndex) > Number(getComputedStyle(sheet).zIndex) ? 'over' : 'under';
				};
				read();
			});
			await page.keyboard.press('Escape');
			await expect(grid).toHaveCount(0);
			const leaving = await page.evaluate(() => (window as unknown as { __leaving: { first: string | null } }).__leaving);
			expect(leaving.first, 'the editor, as the grid starts to leave').toBe('under');
			// A real press: it lands only when nothing lies over the editor.
			await back.click();
			await expect(grid).toBeVisible();
		});

	test('the doors put a new avatar and a new icon at the caret and open their editors', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await page.locator('.cs-slide-content p').nth(1).click();
		await page.keyboard.press('End');
		await insertVia(page, 'Avatar');
		await expect(editor(page)).toBeVisible();
		await expect.poll(() => savedDeck(page)).toContain('Plain line here.`!{Alex Rivera}`');
		await editor(page).getByRole('button', { name: 'Done' }).click();
		// The paragraph now ends in an avatar, so click at its left edge, not its middle.
		await page.locator('.cs-slide-content p').nth(1).click({ position: { x: 3, y: 8 } });
		await page.keyboard.press('Home');
		await insertVia(page, 'Icon');
		await expect(editor(page)).toBeVisible();
		await expect.poll(() => savedDeck(page)).toContain('Plain `^{star}` line here.');
	});

	// The same oracle, run under BOTH pointer states (`@parity` runs on the `*-touch` projects at 1440, 820 and 390px as well as
	// `desktop`). On a touch project the avatar is opened with a real touch tap and the pick is a tap: the editor that opens (a
	// popover, or a bottom sheet on a phone) and the one word it writes are what a phone author depends on. That is touch
	// EMULATION in Chromium, not a device: it claims the event path and the layout, not a phone's keyboard or iOS.
	// It failed once on mobile-touch with no trace (the editor never showed after the tap) and could not be reproduced in
	// about 250 runs, so a witness records what each tap hit and what the editor did; a failure here prints that timeline.
	test('@parity a touch tap on an avatar opens the editor, and a pick writes only the word that was picked', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
		const panelSelector = '[data-slot="popover-content"], [role="dialog"]';
		const witness = await witnessTap(page, { target: 'button[aria-label="Edit avatar Ada Okafor"]', panel: panelSelector });
		const target = avatarButton(page);
		await witness.aim();
		if (touch) await target.tap();
		else await target.click();
		const panel = page.locator(panelSelector).last();
		await expect(panel).toBeVisible().catch(witness.explain);
		const pick = panel.getByRole('radio', { name: 'Shape: Square' });
		if (touch) await pick.tap();
		else await pick.click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('!{Ada Okafor, c3}', '!{Ada Okafor, c3, square}')).catch(witness.explain);
		await expect(page.locator('.cs-npill .fey-avatar')).toHaveAttribute('data-shape', 'square');
	});

	test('Edit as text turns an avatar back into the span it is, and the text door stays', async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await avatarButton(page).click();
		await editor(page).getByRole('button', { name: 'Edit as text' }).click();
		await expect(page.locator('.cs-npill .fey-avatar')).toHaveCount(0);
		await expect(page.locator('.cs-host .ProseMirror')).toContainText('!{Ada Okafor, c3}');
		// Polled: the save is debounced (~400ms, `persistedSource` in studio-fixture.ts); a single read raced it on CI.
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});
});
