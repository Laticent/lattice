#!/usr/bin/env node
// THE DESKTOP LINK HAND-OFF CHECK (#4533 claim 16, from #4352 claim 15): on Windows, Studio Desktop hands a deck's
// phone and email links to the system's handler, from the preview's Open and from a tap in Present.
//
// The app is the real debug build (`cargo build --features tauri/custom-protocol`, serving docs/dist) with the real
// Studio in it. Nothing in it is stubbed. Two things stand in for the person and the phone:
//   - WebView2's DevTools port (opened by the test build's window config, below), which Playwright attaches to, to place the deck
//     and to click like a mouse does;
//   - a stand-in handler for `tel:` and `mailto:`, registered for this user only (HKCU\Software\Classes), that writes
//     every address Windows hands it to a file. The verdict is that file: the click reached the system's handler.
//
// Run on a Windows runner after building the app, from the repository root:
//   node desktop/scripts/link-handoff-check.mjs <path to lattice-studio.exe> [artifact folder]
// Exit 0 when every step passed, 1 when one failed, 2 on a usage or setup error.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const PORT = 9333;
if (process.argv[2] === '--config') {
	// The shipped window, plus the DevTools port, and wry's own defaults kept (setting the list replaces them).
	const conf = JSON.parse(fs.readFileSync(path.join(repo, 'desktop/src-tauri/tauri.conf.json'), 'utf8'));
	const windows = conf.app.windows.map((w) => ({ ...w, additionalBrowserArgs: `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=${PORT}` }));
	console.log(JSON.stringify({ build: { beforeBuildCommand: '' }, app: { windows } }));
	process.exit(0);
}
const [exe, outArg] = process.argv.slice(2);
if (!exe || process.platform !== 'win32') {
	console.error('usage (Windows only): node desktop/scripts/link-handoff-check.mjs <lattice-studio.exe> [artifact folder]');
	process.exit(2);
}
const out = path.resolve(outArg || 'link-handoff');
fs.mkdirSync(out, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(repo, 'docs/node_modules/playwright/index.mjs')).href);

const TEL = 'tel:+15550100';
const MAIL = 'mailto:team@example.com';
// One slide: each heading starts a slide of its own here (harness run 51718475547, #9 put the email link on slide 2).
const DECK = ['---', 'marp: true', '---', '', '## Reach us', '', `- [Call us](${TEL})`, `- [Write to us](${MAIL})`, ''].join('\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
const add = (name, pass, detail) => {
	steps.push({ name, pass: !!pass, detail });
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};

// 1. The stand-in handler: `cmd /c echo %1>>file`, one line per address Windows hands it.
const record = path.join(out, 'handed-off.txt');
fs.writeFileSync(record, '');
for (const scheme of ['tel', 'mailto']) {
	const key = `HKCU\\Software\\Classes\\${scheme}`;
	const reg = (args) => spawnSync('reg', ['add', ...args, '/f'], { encoding: 'utf8' });
	const r = [reg([key, '/ve', '/d', `URL:${scheme}`]), reg([key, '/v', 'URL Protocol', '/d', '']), reg([`${key}\\shell\\open\\command`, '/ve', '/d', `cmd.exe /d /c echo %1>>"${record}"`])];
	const bad = r.find((x) => x.status !== 0);
	if (bad) {
		console.error(`could not register the ${scheme}: stand-in: ${bad.stderr || bad.stdout}`);
		process.exit(2);
	}
}
const handed = () => fs.readFileSync(record, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
/**
 * The processes whose command line names `address`, other than this check's own. Windows answers an address it has no
 * app for with its "How do you want to open this?" chooser (OpenWith.exe), whose command line carries the address: so
 * a process here means Windows was asked to open it, the stand-in's record aside (harness run 51731959315: the control
 * `start tel:` reached no stand-in on this image).
 */
function openers(address) {
	const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${address}*' -and $_.Name -notin @('powershell.exe','node.exe','cmd.exe','bash.exe') } | ForEach-Object { $_.Name + ' ' + $_.CommandLine }`;
	return spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}
/** Whether Windows was asked to open `address`: the stand-in wrote it, or a process opened for it. Waits up to `ms`. */
async function reached(address, ms = 15000) {
	for (let waited = 0; waited <= ms; waited += 500) {
		if (handed().includes(address)) return `the stand-in handler got ${address}`;
		const procs = openers(address);
		if (procs.length) return `Windows started ${procs.map((p) => p.slice(0, 160)).join(' | ')}`;
		await sleep(500);
	}
	return '';
}

// The control: Windows' own `start` reaches the stand-in, so a missing line later is the app's, not the stand-in's.
{
	const CONTROL = 'tel:+15550199';
	spawnSync('powershell', ['-NoProfile', '-Command', `Start-Process '${CONTROL}'`], { encoding: 'utf8' });
	const how = await reached(CONTROL, 10000);
	add("control: Windows' own Start-Process of a tel: address is seen", !!how, how || 'no stand-in line and no process for it');
	fs.writeFileSync(record, '');
}

// 2. The app, with its DevTools port open and a vault folder of its own. The port comes from the build: the main
//    window's `additionalBrowserArgs` in TAURI_CONFIG (see the run line below). Neither WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
//    nor WebView2's AdditionalBrowserArguments policy reached it, because wry passes arguments of its own (harness run
//    51718475547, #3 and #7). Build it, from desktop/src-tauri:
//      TAURI_CONFIG="$(node ../scripts/link-handoff-check.mjs --config)" cargo build --locked --features tauri/custom-protocol
const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-vault-'));
const app = spawn(exe, [], { env: { ...process.env, LATTICE_VAULT_DIR: vault }, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.on('data', (d) => fs.appendFileSync(path.join(out, 'app.log'), d));
app.stderr.on('data', (d) => fs.appendFileSync(path.join(out, 'app.log'), d));
let exited = null;
app.on('exit', (code) => (exited = code));

let browser;
let page;
let failed = false;
try {
	for (let waited = 0; !browser; waited += 1000) {
		if (exited !== null) throw new Error(`the app exited (${exited}) before its DevTools port opened`);
		if (waited > 120000) {
			const cmd = spawnSync('powershell', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Select-Object -First 1).CommandLine"], { encoding: 'utf8' }).stdout.trim();
			throw new Error(`no DevTools port after 120 s; the webview started with: ${cmd.slice(0, 400)}`);
		}
		browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
		if (!browser) await sleep(1000);
	}
	for (let waited = 0; !page; waited += 1000) {
		if (waited > 120000) throw new Error('no Studio page after 120 s');
		page = browser.contexts().flatMap((c) => c.pages()).find((p) => /\/studio\//.test(p.url())) ?? null;
		if (!page) await sleep(1000);
	}
	const dialogs = [];
	page.on('dialog', (d) => {
		dialogs.push(d.message());
		d.dismiss().catch(() => {});
	});
	const start = page.url();
	console.log(`attached: ${start}`);

	// The settings a returning reader has (no first-run tour over the editor), as every iOS probe seeds them.
	await page.evaluate(fs.readFileSync(path.join(repo, 'docs/scripts/ios-safari/seed-settings.js'), 'utf8'));
	await page.reload({ waitUntil: 'domcontentloaded' });

	// 3. The deck, through the Studio's own editor view (link-tap-probe.js `ltStudioPrepare`, the same path).
	// A wide window opens the rich editor (Compose); the deck's text is in Markdown source.
	await page.getByRole('button', { name: 'Markdown source', exact: true }).click({ timeout: 60000 });
	await page.waitForFunction(() => document.querySelector('.cm-content')?.cmTile?.root?.view, null, { timeout: 60000 });
	await page.evaluate((deck) => {
		const view = (document.querySelector('[aria-label="Deck source"]') ?? document.querySelector('.cm-content')).cmTile.root.view;
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: deck } });
	}, DECK);
	const PREVIEW = '[data-slide-frame] iframe.live';
	const PRESENTED = '[aria-label="Presented slide"] iframe.live';
	/** The middle of the link with this address on a surface, through the frame's scale, in the page's pixels. */
	const linkAt = (sel, href) =>
		page.evaluate(
			([s, h]) => {
				const f = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0);
				const a = f?.contentDocument?.querySelector(`a[href="${h}"]`);
				if (!a) return null;
				const fr = f.getBoundingClientRect();
				const S = fr.width / f.offsetWidth;
				const r = a.getBoundingClientRect();
				return { x: fr.left + (r.left + Math.min(r.width / 2, 40)) * S, y: fr.top + (r.top + r.height / 2) * S };
			},
			[sel, href],
		);
	const waitLink = async (sel, href) => {
		for (let waited = 0; waited < 90000; waited += 500) {
			const p = await linkAt(sel, href);
			if (p) return p;
			await sleep(500);
		}
		throw new Error(`no ${href} link on ${sel} after 90 s`);
	};
	await waitLink(PREVIEW, TEL);
	await sleep(1500);
	await page.screenshot({ path: path.join(out, '1-deck.png') });
	/** What the app shows after an Open: where the page is, its frames, any other page, and the app's last log lines. */
	const afterState = async (openErr) => {
		const pages = browser.contexts().flatMap((c) => c.pages()).map((p) => p.url());
		const here = await page.evaluate(() => ({ url: location.href, frames: document.querySelectorAll('iframe').length, preview: !!document.querySelector('[data-slide-frame] iframe.live'), tip: document.querySelector('[data-lat-link-tip]')?.textContent ?? null, marks: window.__linkHandingOff ?? null })).catch((e) => `no answer: ${e.message}`);
		let log = '';
		try {
			log = fs.readFileSync(path.join(out, 'app.log'), 'utf8').trim().split(/\r?\n/).slice(-6).join(' | ');
		} catch {}
		return JSON.stringify({ openErr, pages, here, log });
	};

	// 4. The preview: a click shows the address with Open; Open hands it to the system.
	for (const href of [TEL, MAIL]) {
		const kind = href.split(':')[0];
		const p = await waitLink(PREVIEW, href);
		await page.mouse.click(p.x, p.y);
		const tip = page.locator('[data-lat-link-tip]');
		await tip.waitFor({ timeout: 10000 }).catch(() => {});
		const shown = (await tip.count()) ? await tip.textContent() : null;
		const early = handed().length + openers(href).length;
		await page.screenshot({ path: path.join(out, `2-preview-${kind}-bubble.png`) });
		// The bubble labels the address without its scheme for a phone number (content-policy.js `linkAddressLabel`).
		add(`preview ${kind}: a click shows the address with Open, and hands nothing off yet`, shown?.includes(href.replace(/^tel:/, '')) && (await page.locator('[data-link-open]').count()) === 1 && early === 0, `bubble "${shown}", already opened ${early}`);
		// A mouse click, not locator.click: the hand-off starts a navigation the app cancels on purpose (it hands the
		// address to Windows instead), and locator.click waits for that navigation to finish (run 51731959315).
		const box = await page.locator('[data-link-open]').boundingBox();
		const openErr = box ? null : 'no Open button';
		if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		const how = await reached(href);
		await page.screenshot({ path: path.join(out, `2-preview-${kind}-after-open.png`) }).catch(() => {});
		console.log(`after Open on ${kind}: ${await afterState(openErr)}`);
		add(`preview ${kind}: Open asks Windows to open ${href}`, !!how, how || `no stand-in line and no process for it (stand-in got ${JSON.stringify(handed())})`);
	}

	// 5. Present: one click on the link hands it off at once.
	// Close what the preview's hand-offs opened, so the Present tap's own opener is the one seen.
	spawnSync('taskkill', ['/IM', 'OpenWith.exe', '/F']);
	const pbox = await page.getByRole('button', { name: 'Present', exact: true }).first().boundingBox();
	if (!pbox) throw new Error('no Present button');
	await page.mouse.click(pbox.x + pbox.width / 2, pbox.y + pbox.height / 2);
	await waitLink(PRESENTED, TEL);
	await sleep(1500);
	const pt = await linkAt(PRESENTED, TEL);
	await page.mouse.click(pt.x, pt.y);
	const howP = await reached(TEL);
	await page.screenshot({ path: path.join(out, '3-present-tel.png') });
	add('present tel: one click asks Windows to open the number', !!howP, howP || 'no stand-in line and no process for it');

	// 6. The Studio never left, and nothing asked "leave this page?".
	add('the Studio stays where it was, with no leave prompt', page.url() === start && dialogs.length === 0 && exited === null, `page ${page.url()}, dialogs ${JSON.stringify(dialogs)}, app ${exited === null ? 'running' : `exited ${exited}`}`);
} catch (e) {
	failed = true;
	console.error(`stuck: ${e.stack || e}`);
	await page?.screenshot({ path: path.join(out, 'stuck.png') }).catch(() => {});
} finally {
	fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ steps, handed: handed() }, null, 2));
	await browser?.close().catch(() => {});
	app.kill();
	for (const scheme of ['tel', 'mailto']) spawnSync('reg', ['delete', `HKCU\\Software\\Classes\\${scheme}`, '/f']);
}
const ok = !failed && steps.length > 0 && steps.every((s) => s.pass);
console.log(`link hand-off check: ${ok ? 'PASSED' : 'FAILED'} (${steps.filter((s) => s.pass).length}/${steps.length} steps)`);
process.exit(ok ? 0 : 1);
