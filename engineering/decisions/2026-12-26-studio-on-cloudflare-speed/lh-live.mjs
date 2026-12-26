// Lighthouse 13.6 (docs/node_modules), mobile settings copied from docs/lighthouserc.mobile.cjs.
// Arms per round, hosts alternated and order flipped each round:
//   cold      — fresh profile, storage reset (what Lighthouse always reports)
//   warm-sw   — same profile, one priming load, then measured with disableStorageReset (service worker live)
//   warm-nosw — as warm-sw, but /sw.js blocked, so only the HTTP cache serves the repeat visit
// Usage: node lh-live.mjs <outdir> <rounds> <arms,csv> <url1> <url2> ...
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire('/home/user/feybon/docs/package.json');
const lighthouse = (await import(require.resolve('lighthouse'))).default;
const chromeLauncher = await import(require.resolve('chrome-launcher'));

const [outdir, roundsArg, armsArg, ...urls] = process.argv.slice(2);
const rounds = Number(roundsArg);
const arms = armsArg.split(',');
fs.mkdirSync(outdir, { recursive: true });

const proxy = process.env.HTTPS_PROXY ? `--proxy-server=${process.env.HTTPS_PROXY}` : null;
const flagsBase = ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', ...(proxy ? [proxy] : [])];
const settings = {
	formFactor: 'mobile',
	screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 2, disabled: false },
	throttling: { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4, requestLatencyMs: 0, downloadThroughputKbps: 0, uploadThroughputKbps: 0 },
	onlyCategories: ['performance'],
};

function summarize(lhr) {
	const a = lhr.audits;
	const reqs = a['network-requests']?.details?.items ?? [];
	const net = reqs.filter((r) => r.transferSize > 0);
	const s304 = reqs.filter((r) => r.statusCode === 304).length;
	const astroNet = reqs.filter((r) => /\/_astro\//.test(r.url) && r.transferSize > 0).length;
	return {
		perf: Math.round(lhr.categories.performance.score * 100),
		fcp: a['first-contentful-paint'].numericValue,
		lcp: a['largest-contentful-paint'].numericValue,
		tbt: a['total-blocking-time'].numericValue,
		cls: a['cumulative-layout-shift'].numericValue,
		si: a['speed-index'].numericValue,
		ttfb: a['server-response-time']?.numericValue,
		kib: a['total-byte-weight'].numericValue / 1024,
		requests: reqs.length,
		onNetwork: net.length,
		r304: s304,
		astroOnNetwork: astroNet,
		benchmarkIndex: lhr.environment.benchmarkIndex,
		protocol: reqs[0]?.protocol,
	};
}

// Arms: cold | warm-sw | warm-nosw | expired-nosw. Warm arms prime in one Chrome, then RELAUNCH Chrome on the same
// profile for the measured load (disk cache, not memory cache). expired-nosw relaunches under libfaketime +5h, so
// every cached entry with max-age under 5 hours is stale and must revalidate, as for a visitor returning 5 hours later.
// Only the utility processes (the network service, which owns the HTTP cache) run under the shifted clock: shifting the
// renderer or the browser breaks painting and tracing (NO_FCP).
const FAKE = '--utility-cmd-prefix=env LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 FAKETIME=+5h FAKETIME_DONT_FAKE_MONOTONIC=1';
async function launch(userDataDir, fake = false) {
	return chromeLauncher.launch({ chromePath: process.env.CHROME_PATH, chromeFlags: [...flagsBase, ...(fake ? [FAKE] : [])], userDataDir });
}
async function run(url, arm, round) {
	const host = new URL(url).host;
	const cfgSettings = { ...settings };
	if (arm.endsWith('-nosw')) cfgSettings.blockedUrlPatterns = ['*/sw.js'];
	const config = { extends: 'lighthouse:default', settings: cfgSettings };
	const profile = fs.mkdtempSync(path.join(outdir, 'profile-'));
	let chrome = await launch(profile);
	try {
		const opts = (c) => ({ port: c.port, output: 'json', logLevel: 'error' });
		if (arm !== 'cold') {
			await lighthouse(url, opts(chrome), config);
			await chrome.kill();
			chrome = await launch(profile, arm.startsWith('expired'));
			config.settings = { ...cfgSettings, disableStorageReset: true };
		}
		const r = await lighthouse(url, opts(chrome), config);
		fs.writeFileSync(path.join(outdir, `${host}-${arm}-${round}.json`), r.report);
		return { url, arm, round, ...summarize(r.lhr) };
	} finally {
		await chrome.kill();
		fs.rmSync(profile, { recursive: true, force: true });
	}
}

const rows = [];
for (let i = 0; i < rounds; i++) {
	const order = i % 2 ? [...urls].reverse() : urls;
	for (const arm of arms) {
		for (const url of order) {
			try {
				const row = await run(url, arm, i);
				rows.push(row);
				console.log(JSON.stringify(row));
			} catch (e) {
				console.log(JSON.stringify({ url, arm, round: i, error: String(e?.message || e) }));
			}
		}
	}
}
fs.writeFileSync(path.join(outdir, 'rows.json'), JSON.stringify(rows, null, 1));
