/**
 * THE PDF EXPORT PHASE HOOK, loaded into `lattice.js` with `node -r` by tools/pdf-profile.mjs. It changes no product code:
 * it wraps what the CLI already calls and writes one JSON record to $PDF_PROFILE_OUT when the process exits.
 *
 *   node.composeStart/End  the vector PDF step (lib/export/cli-pdf.js printVectorPdf), on the Node clock
 *   page                   composeDeckPdf's own phase marks (its `onProgress` hook: fonts, photo, write), plus the time
 *                          spent in its camera and asset fetchers; installed in the page right after the writer loads
 *   nav, launches          puppeteer page loads and browser launches (puppeteer is ESM, so its class prototypes)
 *   spawns                 synchronous child processes: fit grace's trial renders (lib/cli/fit-grace.js)
 *
 * $PDF_PROFILE_CPU=<file> also writes a CDP CPU profile of the page across the compose. $PDF_PROFILE_BUNDLE=<file> hands
 * the CLI that bundle in place of dist/lattice-pdf-compose-min.js, so the profile can name functions (an unminified build).
 */
'use strict';

const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');

const T0 = performance.now();
const now = () => performance.now() - T0;
const rec = { node: {}, page: null, nav: [], spawns: [] };

// In the page: composeDeckPdf with phase marks and timed camera and asset fetchers.
const INSTALL = `(() => {
	const L = globalThis.LatticePdfCompose;
	if (!L || L.__profiled) return;
	const compose = L.composeDeckPdf;
	L.composeDeckPdf = async (secs, host) => {
		const t = { slides: secs.length, marks: [], cam: 0, shots: 0, asset: 0, fetches: 0 };
		const t0 = performance.now();
		const timed = (fn, ms, n) => fn && (async (...a) => { const s = performance.now(); try { return await fn(...a); } finally { t[ms] += performance.now() - s; t[n]++; } });
		const onProgress = (i, n, ph) => {
			if (t.marks[t.marks.length - 1]?.ph !== ph) t.marks.push({ ph, at: performance.now() - t0 });
			host.onProgress?.(i, n, ph);
		};
		const h = { ...host, onProgress, camera: timed(host.camera, 'cam', 'shots'), fetchAsset: timed(host.fetchAsset, 'asset', 'fetches'), fetchBytes: timed(host.fetchBytes, 'asset', 'fetches') };
		try { return await compose(secs, h); } finally { t.end = performance.now() - t0; window.__latticePdfProfile = t; }
	};
	L.__profiled = true;
})()`;

/** Time every call of `names` on `proto` into rec.nav. */
function timeProto(proto, names) {
	for (const name of names) {
		if (!Object.hasOwn(proto, name) || typeof proto[name] !== 'function') continue;
		const orig = proto[name];
		proto[name] = async function (...a) {
			const s = now();
			try {
				return await orig.apply(this, a);
			} finally {
				rec.nav.push({ op: name, at: s, ms: now() - s });
			}
		};
	}
}

function wrapPuppeteer() {
	const root = path.join(path.dirname(require.resolve('puppeteer-core/package.json', { paths: [process.cwd(), __dirname] })), 'lib/puppeteer');
	timeProto(require(path.join(root, 'api/Page.js')).Page.prototype, ['goto', 'setContent']);
	timeProto(require(path.join(root, 'cdp/Page.js')).CdpPage.prototype, ['goto', 'reload', 'setContent']);
	const node = require(path.join(root, 'node/PuppeteerNode.js')).PuppeteerNode.prototype;
	const launch = node.launch;
	node.launch = async function (...a) {
		const s = now();
		try {
			return await launch.apply(this, a);
		} finally {
			(rec.node.launches ||= []).push({ at: s, ms: now() - s });
		}
	};
}

/** Wrap printVectorPdf: install the page wrapper after the writer loads; read the marks before the browser closes. */
function wrapCliPdf(m) {
	const create = m.createCliPdf;
	m.createCliPdf = (opts) => {
		const api = create(opts);
		const print = api.printVectorPdf;
		api.printVectorPdf = async (args) => {
			const { page } = args;
			const addScriptTag = page.addScriptTag.bind(page);
			page.addScriptTag = async (o) => {
				const r = await addScriptTag(o);
				await page.evaluate(INSTALL);
				return r;
			};
			let cdp = null;
			if (process.env.PDF_PROFILE_CPU) {
				cdp = await page.createCDPSession();
				await cdp.send('Profiler.enable');
				await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
				await cdp.send('Profiler.start');
			}
			rec.node.composeStart = now();
			const closeBrowser = async () => {
				rec.node.composeEnd = now();
				rec.page = await page.evaluate(() => window.__latticePdfProfile || null).catch(() => null);
				if (cdp) fs.writeFileSync(process.env.PDF_PROFILE_CPU, JSON.stringify((await cdp.send('Profiler.stop')).profile));
				const s = now();
				await args.closeBrowser();
				rec.node.close = now() - s;
			};
			try {
				return await print({ ...args, closeBrowser });
			} finally {
				page.addScriptTag = addScriptTag;
			}
		};
		return api;
	};
}

const load = Module._load;
Module._load = function (request, ...rest) {
	const m = load.call(this, request, ...rest);
	if (/lib[\\/]export[\\/]cli-pdf(\.js)?$/.test(request) && m?.createCliPdf && !m.__profiled) {
		wrapCliPdf(m);
		m.__profiled = true;
	}
	return m;
};

try {
	wrapPuppeteer();
} catch (e) {
	console.error(`pdf-profile: page loads and launches not timed (${e.message})`);
}

const cp = require('node:child_process');
const spawnSync = cp.spawnSync;
cp.spawnSync = function (cmd, args, ...rest) {
	const s = now();
	try {
		return spawnSync.call(this, cmd, args, ...rest);
	} finally {
		const trial = Array.isArray(args) ? args.find((a) => /\.fit-grace-/.test(String(a))) : null;
		rec.spawns.push({ at: s, ms: now() - s, trial: trial ? path.basename(trial).replace(/^\.fit-grace-\d+-/, '') : null });
	}
};

if (process.env.PDF_PROFILE_BUNDLE) {
	const readFileSync = fs.readFileSync;
	fs.readFileSync = function (file, ...rest) {
		const swap = typeof file === 'string' && file.endsWith('lattice-pdf-compose-min.js');
		return readFileSync.call(this, swap ? process.env.PDF_PROFILE_BUNDLE : file, ...rest);
	};
}

process.on('exit', () => {
	rec.node.exit = now();
	if (process.env.PDF_PROFILE_OUT) fs.writeFileSync(process.env.PDF_PROFILE_OUT, JSON.stringify(rec));
});
