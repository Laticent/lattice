// Repeat visit, service worker blocked, so only the HTTP cache serves it.
// Prime in one Chrome, close it, relaunch on the same profile and measure. Arm `expired` relaunches with the network
// service's clock 5 hours ahead (libfaketime via --utility-cmd-prefix), so an entry with max-age under 5 hours is stale,
// as for a visitor who comes back 5 hours later. Arm `fresh` relaunches with the real clock.
// Measured load: CDP network emulation (150 ms RTT, 1.6 Mbps down, 750 kbps up, the Lighthouse mobile profile applied
// for real, not simulated) and 4x CPU throttle; 390x844 at 2x.
// Usage: node repeat.mjs <outdir> <rounds> <arm,csv> <url>...
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire('/home/user/feybon/docs/package.json');
const puppeteer = require('puppeteer-core');

const [outdir, roundsArg, armsArg, ...urls] = process.argv.slice(2);
fs.mkdirSync(outdir, { recursive: true });
const FAKE = (off) => `--utility-cmd-prefix=env LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 FAKETIME=${off} FAKETIME_DONT_FAKE_MONOTONIC=1`;

async function open(profile, fake) {
	const args = ['--no-sandbox', '--headless=new', '--disable-dev-shm-usage', `--proxy-server=${process.env.HTTPS_PROXY}`, ...(fake ? [FAKE(fake)] : [])];
	return puppeteer.launch({ executablePath: process.env.CHROME_PATH, args, userDataDir: profile, defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
}

async function load(browser, url, throttle) {
	const page = await browser.newPage();
	const c = await page.createCDPSession();
	await c.send('Network.enable');
	await c.send('Network.setBlockedURLs', { urls: ['*/sw.js'] });
	if (throttle) {
		await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1638.4 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
		await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
	}
	const req = new Map();
	// FIXED after the runs: this handler used to overwrite the memory-cache flag set below, so the committed rows count
	// memory-cache hits as network (about 90 a load, in every arm alike). Timings are unaffected; take counts from count-requests.mjs.
	c.on('Network.responseReceived', (e) => req.set(e.requestId, { ...(req.get(e.requestId) ?? {}), url: e.response.url, status: e.response.status, disk: e.response.fromDiskCache, bytes: 0 }));
	c.on('Network.requestServedFromCache', (e) => req.set(e.requestId, { ...(req.get(e.requestId) ?? {}), mem: true }));
	let wire = 0;
	c.on('Network.loadingFinished', (e) => { wire += e.encodedDataLength; const r = req.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
	await page.evaluateOnNewDocument(() => {
		window.__lcp = 0;
		new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
	});
	const t0 = Date.now();
	await page.goto(url, { waitUntil: 'networkidle0', timeout: 180000 });
	const wall = Date.now() - t0;
	const m = await page.evaluate(() => {
		const nav = performance.getEntriesByType('navigation')[0];
		const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
		return { ttfb: nav.responseStart, fcp, lcp: window.__lcp, load: nav.loadEventEnd };
	});
	await page.close();
	const all = [...req.values()];
	const net = all.filter((r) => !r.disk && !r.mem);
	return {
		...m,
		networkIdle: wall,
		requests: all.length,
		onNetwork: net.length,
		astroOnNetwork: net.filter((r) => r.url.includes('/_astro/')).length,
		playgroundOnNetwork: net.filter((r) => r.url.includes('/playground/v/')).length,
		status304: all.filter((r) => r.status === 304).length,
		wireKiB: wire / 1024,
	};
}

const rows = [];
for (let i = 0; i < Number(roundsArg); i++) {
	const order = i % 2 ? [...urls].reverse() : urls;
	for (const arm of armsArg.split(',')) {
		for (const url of order) {
			const profile = fs.mkdtempSync(path.join(outdir, 'p-'));
			try {
				let b = await open(profile, false);
				await load(b, url, false); // priming visit, unthrottled
				await b.close();
				b = await open(profile, arm === 'expired' ? '+5h' : arm === 'fake0' ? '+0' : false);
				const row = { url, arm, round: i, ...(await load(b, url, true)) };
				await b.close();
				rows.push(row);
				console.log(JSON.stringify(row));
			} catch (e) {
				console.log(JSON.stringify({ url, arm, round: i, error: String(e?.message || e) }));
			} finally {
				fs.rmSync(profile, { recursive: true, force: true });
			}
		}
	}
}
fs.writeFileSync(path.join(outdir, 'rows.json'), JSON.stringify(rows, null, 1));
