import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { firefox, type Page, test } from '@playwright/test';

/**
 * THROWAWAY MEASUREMENT (devices desk for the jank desk, 2026-12-18; never merged): the owner saw Compose "slide all the
 * way to the left or right" in Firefox on Windows. Linux Gecko keeps overlay scrollbars, so the lead (a classic 17px
 * gutter flipping `.cs-host`'s container width) cannot be seen there. This drives HEADED Firefox with classic scrollbars
 * and an unsized page (`viewport: null`, as scrollbar-width.spec.ts does), sizes the real window through user32, and
 * records, per step, every non-zero scrollLeft, the boxes of the editor pane, `.cs-host` and its ProseMirror, and the
 * gutter, plus a screenshot; during a divider drag or a window resize it also samples those boxes every frame for 1.5 s.
 * It asserts nothing: it reports.
 */

const OUT = path.resolve(process.cwd(), '..', 'platform-suite-artifacts', 'compose-hslide');

/** Size Firefox's top-level window (Windows only): user32 MoveWindow on the main window of each firefox process. */
function sizeWindow(w: number, h: number) {
	if (process.platform !== 'win32') return;
	const ps = `Add-Type @"
using System; using System.Runtime.InteropServices;
public class W { [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool r); }
"@
Get-Process firefox -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [W]::MoveWindow($_.MainWindowHandle, 0, 0, ${w}, ${h}, $true) | Out-Null }`;
	execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', timeout: 30000 });
}

/** Best effort: set the runner's screen to 1920x1080 so a 1440x900 window fits (a stock runner is 1024x768). */
function raiseScreen(): string {
	if (process.platform !== 'win32') return 'not windows';
	try {
		return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'try { Set-DisplayResolution -Width 1920 -Height 1080 -Force; "Set-DisplayResolution ok" } catch { "Set-DisplayResolution failed: " + $_ }'], { encoding: 'utf8', timeout: 60000 }).trim();
	} catch (e) {
		return `powershell failed: ${(e as Error).message.slice(0, 200)}`;
	}
}

async function measure(page: Page) {
	return page.evaluate(() => {
		const box = (sel: string) => {
			const el = document.querySelector(sel) as HTMLElement | null;
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { left: Math.round(r.left * 10) / 10, width: Math.round(r.width * 10) / 10 };
		};
		const scrolled: string[] = [];
		for (const el of document.querySelectorAll<HTMLElement>('*')) {
			if (el.scrollLeft !== 0) scrolled.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).split(' ').slice(0, 2).join('.')}=${el.scrollLeft}`);
		}
		const host = document.querySelector('.cs-host') as HTMLElement | null;
		return {
			win: `${innerWidth}x${innerHeight}`,
			screen: `${screen.width}x${screen.height}`,
			docScrollLeft: document.scrollingElement?.scrollLeft ?? null,
			scrolled,
			pane: box('#studio-pane-editor'),
			host: box('.cs-host'),
			pm: box('.cs-host .ProseMirror'),
			gutter: host ? { client: host.clientWidth, offset: host.offsetWidth, scrollW: host.scrollWidth } : null,
		};
	});
}

/** Resolve once the three boxes have held still for 10 frames (bounded at 5 s): the signal that layout settled. */
async function settle(page: Page) {
	await page.evaluate(
		() =>
			new Promise<void>((done) => {
				const key = () => ['#studio-pane-editor', '.cs-host', '.cs-host .ProseMirror'].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? `${r.left},${r.width}` : '-'; }).join('|');
				const t0 = performance.now();
				let last = key();
				let still = 0;
				const tick = () => {
					const k = key();
					still = k === last ? still + 1 : 0;
					last = k;
					if (still >= 10 || performance.now() - t0 > 5000) done();
					else requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			}),
	);
}

/** Sample the three boxes every frame for `ms` while `act` runs: the frame strip for anything that moves. */
async function strip(page: Page, act: () => Promise<void>, ms = 1500) {
	await page.evaluate((dur) => {
		const w = window as unknown as { __strip: string[]; __stripDone: boolean };
		w.__strip = [];
		w.__stripDone = false;
		const t0 = performance.now();
		const tick = () => {
			const b = (s: string) => {
				const r = document.querySelector(s)?.getBoundingClientRect();
				return r ? `${Math.round(r.left)}+${Math.round(r.width)}` : '-';
			};
			const host = document.querySelector('.cs-host') as HTMLElement | null;
			w.__strip.push(`${Math.round(performance.now() - t0)}ms pane ${b('#studio-pane-editor')} host ${b('.cs-host')} pm ${b('.cs-host .ProseMirror')} gutter ${host ? host.offsetWidth - host.clientWidth : '-'} sl ${host?.scrollLeft ?? '-'}`);
			if (performance.now() - t0 < dur) requestAnimationFrame(tick);
			else w.__stripDone = true;
		};
		requestAnimationFrame(tick);
	}, ms);
	await act();
	await page.waitForFunction(() => (window as unknown as { __stripDone: boolean }).__stripDone, undefined, { timeout: ms + 10_000 });
	const rows = await page.evaluate(() => (window as unknown as { __strip: string[] }).__strip);
	// Keep only the frames where something changed: the strip shows motion, not 90 identical rows.
	return rows.filter((r, i) => i === 0 || r.replace(/^\d+ms /, '') !== rows[i - 1].replace(/^\d+ms /, ''));
}

test('Compose holds its horizontal position in headed Firefox on Windows (report only) @gecko', async () => {
	test.skip(process.platform === 'linux' && !process.env.DISPLAY, 'headed Firefox needs a display');
	test.setTimeout(600_000);
	fs.mkdirSync(OUT, { recursive: true });
	const report: Record<string, unknown> = { platform: process.platform, screenSet: raiseScreen() };
	const browser = await firefox.launch({
		headless: false,
		firefoxUserPrefs: { 'widget.windows.overlay-scrollbars.enabled': false, 'widget.gtk.overlay-scrollbars.enabled': false, 'ui.useOverlayScrollbars': 0 },
	});
	try {
		for (const [w, h] of [
			[1440, 900],
			[820, 900],
		] as const) {
			const page = await browser.newPage({ viewport: null });
			sizeWindow(w, h);
			await page.goto(new URL('/studio/', test.info().project.use.baseURL).href, { waitUntil: 'domcontentloaded' });
			await page.locator('.cs-host .ProseMirror').first().waitFor({ timeout: 120_000 });
			await settle(page);
			const steps: Record<string, unknown> = {};
			const step = async (name: string, act: () => Promise<void>, withStrip = false) => {
				const rows = withStrip ? await strip(page, act) : (await act(), undefined);
				await settle(page);
				steps[name] = { ...(await measure(page)), ...(rows ? { strip: rows } : {}) };
				await page.screenshot({ path: path.join(OUT, `${w}-${name}.png`) });
			};
			const pm = page.locator('.cs-host .ProseMirror').first();
			await step('idle', async () => {});
			await step('click-type', async () => {
				await pm.click({ position: { x: 40, y: 40 } });
				await page.keyboard.type(' a long sentence typed at the end of the first line to see whether anything moves sideways');
			});
			await step('wheel-vertical', async () => {
				await pm.hover();
				await page.mouse.wheel(0, 600);
			});
			await step('wheel-horizontal', async () => {
				await pm.hover();
				await page.mouse.wheel(400, 0);
				await page.keyboard.down('Shift');
				await page.mouse.wheel(0, 400);
				await page.keyboard.up('Shift');
			});
			await step('shift-end-arrows', async () => {
				await pm.click({ position: { x: 40, y: 40 } });
				await page.keyboard.press('Shift+End');
				for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
				for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
			});
			await step('drag-select-past-edge', async () => {
				const b = await pm.boundingBox();
				if (!b) return;
				await page.mouse.move(b.x + 30, b.y + 30);
				await page.mouse.down();
				await page.mouse.move(b.x + b.width + 120, b.y + 60, { steps: 12 });
				await page.mouse.move(b.x - 120, b.y + 60, { steps: 12 });
				await page.mouse.up();
			}, true);
			// The editor/preview handle (jank desk, 12-18): dragged by real pointer moves, 20 steps each.
			const handle = page.locator('[data-slot="resizable-handle"][aria-label="Resize editor and preview"]').first();
			report[`${w}-handle-found`] = (await handle.count()) > 0;
			const drag = async (path: number[]) => {
				const b = await handle.boundingBox();
				if (!b) return;
				const x0 = b.x + b.width / 2;
				const y0 = b.y + b.height / 2;
				await page.mouse.move(x0, y0);
				await page.mouse.down();
				for (const dx of path) await page.mouse.move(x0 + dx, y0, { steps: 20 });
				await page.mouse.up();
			};
			for (const dx of [60, -60, 200, -200, 400, -400]) {
				await step(`divider${dx > 0 ? '+' : ''}${dx}`, async () => drag([dx]), true);
			}
			// Fast flicks past each pane's minimum (3 pointer steps): what used to snap a pane shut. #4308: it must stop at 300px.
			const flick = async (dx: number) => {
				const b = await handle.boundingBox();
				if (!b) return;
				await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
				await page.mouse.down();
				await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 3 });
				await page.mouse.up();
			};
			for (const dx of [900, -900]) {
				await step(`flick${dx > 0 ? '+' : ''}${dx}`, async () => flick(dx), true);
				const panes = await page.evaluate(() => {
					const ed = document.querySelector('#studio-pane-editor')?.getBoundingClientRect().width ?? 0;
					const pv = document.querySelector('#studio-pane-preview')?.getBoundingClientRect().width ?? null;
					return { editor: Math.round(ed), preview: pv === null ? null : Math.round(pv) };
				});
				report[`${w}-flick${dx}`] = panes;
			}
			// Across the preview iframe and back: Gecko pointer capture over an iframe is the classic runaway.
			await step('divider-across-iframe-and-back', async () => {
				const frame = await page.locator('#studio-pane-preview iframe, [data-studio-pane] iframe').first().boundingBox().catch(() => null);
				const b = await handle.boundingBox();
				if (!b) return;
				const into = frame ? frame.x + frame.width / 2 - (b.x + b.width / 2) : 300;
				await drag([into, into + 80, 0]);
			}, true);
			if (w === 1440) {
				await step('resize-to-820', async () => sizeWindow(820, 900), true);
				await step('resize-back-to-1440', async () => sizeWindow(1440, 900), true);
			}
			report[`${w}`] = steps;
			await page.close();
		}
	} finally {
		await browser.close();
		fs.writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
		console.log(`compose-hslide: ${JSON.stringify(report)}`);
	}
});
