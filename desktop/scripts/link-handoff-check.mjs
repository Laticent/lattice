#!/usr/bin/env node
// THE DESKTOP LINK HAND-OFF CHECK (#4533 claim 16, from #4352 claim 15): on Windows, Studio Desktop hands a deck's
// phone and email links to the system's handler, from the preview's Open and from a tap in Present.
//
// The app is the real debug build (`cargo build --features tauri/custom-protocol`, serving docs/dist) with the real
// Studio in it. Nothing in it is stubbed. Two things stand in for the person and the phone:
//   - WebView2's DevTools port (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS), which Playwright attaches to, to place the deck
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
const DECK = ['---', 'marp: true', '---', '', `## [Call us](${TEL})`, '', `## [Write to us](${MAIL})`, ''].join('\n');
const PORT = 9333;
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
/** Wait for the record to hold `n` lines, up to `ms`. */
async function handedCount(n, ms = 15000) {
	for (let waited = 0; waited < ms && handed().length < n; waited += 250) await sleep(250);
	return handed();
}

// 2. The app, with its DevTools port open and a vault folder of its own. The port goes in through WebView2's per-app
//    policy (HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments, value named after the exe):
//    the WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS variable is ignored here, because wry passes arguments of its own
//    (harness run 51718475547, #3: the webview's command line had no port).
const POLICY = 'HKCU\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
const exeName = path.basename(exe);
const pol = spawnSync('reg', ['add', POLICY, '/v', exeName, '/d', `--remote-debugging-port=${PORT}`, '/f'], { encoding: 'utf8' });
if (pol.status !== 0) {
	console.error(`could not set the WebView2 policy: ${pol.stderr || pol.stdout}`);
	process.exit(2);
}
const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-vault-'));
const app = spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, LATTICE_VAULT_DIR: vault }, stdio: ['ignore', 'pipe', 'pipe'] });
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
		if (waited > 120000) throw new Error('no DevTools port after 120 s');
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
	await page.evaluate(fs.readFileSync(path.join(repo, 'docs/scripts/ios-safari/show-editor.js'), 'utf8') + '\nlatticeShowDeckEditor()');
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

	// 4. The preview: a click shows the address with Open; Open hands it to the system.
	for (const [href, n] of [
		[TEL, 1],
		[MAIL, 2],
	]) {
		const kind = href.split(':')[0];
		const p = await waitLink(PREVIEW, href);
		await page.mouse.click(p.x, p.y);
		const tip = page.locator('[data-lat-link-tip]');
		await tip.waitFor({ timeout: 10000 }).catch(() => {});
		const shown = (await tip.count()) ? await tip.textContent() : null;
		const early = handed().length;
		await page.screenshot({ path: path.join(out, `2-preview-${kind}-bubble.png`) });
		add(`preview ${kind}: a click shows the address with Open, and hands nothing off yet`, shown?.includes(href) && (await page.locator('[data-link-open]').count()) === 1 && early === n - 1, `bubble "${shown}", handed off so far ${early}`);
		await page.locator('[data-link-open]').click().catch(() => {});
		const got = await handedCount(n);
		add(`preview ${kind}: Open hands ${href} to the system's handler`, got[n - 1] === href, `handler got ${JSON.stringify(got)}`);
	}

	// 5. Present: one click on the link hands it off at once.
	await page.getByRole('button', { name: 'Present', exact: true }).first().click();
	await waitLink(PRESENTED, TEL);
	await sleep(1500);
	const pt = await linkAt(PRESENTED, TEL);
	await page.mouse.click(pt.x, pt.y);
	const got = await handedCount(3);
	await page.screenshot({ path: path.join(out, '3-present-tel.png') });
	add('present tel: one click hands the number to the system\'s handler', got[2] === TEL, `handler got ${JSON.stringify(got)}`);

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
	spawnSync('reg', ['delete', POLICY, '/v', exeName, '/f']);
}
const ok = !failed && steps.length > 0 && steps.every((s) => s.pass);
console.log(`link hand-off check: ${ok ? 'PASSED' : 'FAILED'} (${steps.filter((s) => s.pass).length}/${steps.length} steps)`);
process.exit(ok ? 0 : 1);
