#!/usr/bin/env node
// How much memory a page takes in a browser with NOTHING attached to it: WebKit, Chromium or Firefox on Linux.
//
// Playwright and any other inspector change the answer. In WebKit their inspector objects keep closed frames alive, so a page
// that levels off reads as a leak (engineering/gotchas/memory-profiling.md, "WebKit memory grows under Playwright and not
// without it"). This starts Playwright's own browser builds by hand, with no inspector, and the page drives itself: a proxy
// adds one script to the page, which asks this process for the next step and reports when it is done.
//
// Printed per step, in MB of private and shared memory (code and other mapped files are left out):
//   page   the browser's page processes. all: every process of the browser, where Chromium keeps canvases and pictures.
//   peak   the highest reading while the step ran and until `after` was taken
//   after  the lowest of six readings, ten seconds after the step ended
// Then whatever the page's security policy refused during the step: a page without its fonts or a script is not the real one.
// WebKit reports this for the page only, not for its frames, so there the Studio's `deck` step says what its preview loaded.
//
// Two steps are built in. `idle=20` waits that many seconds. `warn` (WebKit only) makes WebKit give back what it holds only
// as a cache. WebKit reads /proc/meminfo to see whether the machine is short of memory, so the run has its own copy of that
// file (a private mount, invisible to every other process) and `warn` makes the copy say so for 12 seconds. A WebKit run
// therefore needs root, which the cloud sandbox has.
//
// Usage: npm run browser-memory -- <url> <steps.js> <plan> [--browser webkit] [--size 393x852] [--set key=value ...] [--json file]
//   url    a page served over HTTP/2, e.g. https://localhost:4430/studio/ (docs/scripts/serve-h2.mjs)
//   steps  a script that sets `window.__steps = { async name(arg) {…} }`, run in the page (studio-steps.js is one)
//   plan   steps in order, `name`, `name=arg` or `name*3`: ready,deck=@deck.md,warn,pdf,warn,decks*4,warn
//          `@file` passes the file's content: text for .md, a data: URL for anything else
//   --set  a localStorage entry written before the page's own scripts run, e.g. feybon-device-tier-override=lite

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STEP_LIMIT_MS = 10 * 60_000;
const ANSWER_LIMIT_MS = 60_000;
const ENDPOINT = '/__browser-memory';
const REFUSED = `${ENDPOINT}-refused`;

/** How to start each browser on `url` with a profile in `home`, and which of its processes run pages. WebKit takes the proxy's certificate; the other two treat http://localhost as secure. */
const BROWSERS = {
	webkit: {
		secure: true,
		start: (exe, { url, size }) => [path.join(path.dirname(exe), 'minibrowser-wpe', 'MiniBrowser'), ['--headless', '--ignore-tls-errors', `--size=${size}`, url]],
		isPage: (args) => args.includes('WPEWebProcess'),
	},
	chromium: {
		// Drawing goes through an emulated graphics chip: without one, Chromium keeps every photo decoded at full size (#4591).
		start: (exe, { url, size, home }) => [
			exe,
			['--headless=new', '--no-sandbox', '--no-first-run', '--use-angle=swiftshader', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', `--window-size=${size.replace('x', ',')}`, `--user-data-dir=${home}/profile`, url],
		],
		isPage: (args) => args.includes('--type=renderer'),
	},
	firefox: {
		start: (exe, { url, size, home }) => {
			fs.mkdirSync(`${home}/profile`);
			const [width, height] = size.split('x');
			return [exe, ['--headless', '--no-remote', '--profile', `${home}/profile`, `--width=${width}`, `--height=${height}`, url], { MOZ_HEADLESS_WIDTH: width, MOZ_HEADLESS_HEIGHT: height }];
		},
		isPage: (args) => /-contentproc.*\btab$/.test(args),
	},
};

/** What each option accepts, and where its value goes. */
const OPTIONS = {
	'--size': { accepts: (value) => /^\d+x\d+$/.test(value), put: (opts, value) => (opts.size = value) },
	'--browser': { accepts: (value) => Object.hasOwn(BROWSERS, value), put: (opts, value) => (opts.browser = value) },
	'--json': { accepts: () => true, put: (opts, value) => (opts.json = value) },
	'--set': { accepts: (value) => value.includes('='), put: (opts, value) => (opts.set[value.slice(0, value.indexOf('='))] = value.slice(value.indexOf('=') + 1)) },
};

export function parseArgs(argv) {
	const [url, stepsFile, plan, ...rest] = argv;
	if (!plan) throw new Error('usage: run.mjs <url> <steps.js> <plan> [--browser webkit|chromium|firefox] [--size WxH] [--set key=value] [--json file]');
	const opts = { url: new URL(url), stepsFile, plan: parsePlan(plan), browser: 'webkit', size: '393x852', set: {}, json: null };
	for (let i = 0; i < rest.length; i += 2) {
		const [name, value] = [rest[i], rest[i + 1]];
		if (value === undefined) throw new Error(`${name} needs a value`);
		if (!Object.hasOwn(OPTIONS, name) || !OPTIONS[name].accepts(value)) throw new Error(`cannot read the option ${name} ${value}`);
		OPTIONS[name].put(opts, value);
	}
	checkBuiltInSteps(opts);
	return opts;
}

function checkBuiltInSteps({ plan, browser }) {
	for (const { name, arg } of plan) {
		if (name === 'idle' && !(Number(arg) > 0)) throw new Error('idle needs a number of seconds: idle=20');
		if (name === 'warn' && browser !== 'webkit') throw new Error('warn works in WebKit only');
	}
}

/** `pdf*3,open=Q3 Board` as `[{ name: 'pdf', times: 3 }, { name: 'open', arg: 'Q3 Board', times: 1 }]`. */
export function parsePlan(plan) {
	return plan.split(',').map((item) => {
		const m = /^([\w-]+)(?:=(.*?))?(?:\*(\d+))?$/.exec(item.trim());
		if (!m) throw new Error(`cannot read the step "${item}"`);
		return { name: m[1], arg: m[2], times: Number(m[3] ?? 1) };
	});
}

/** The page's half: it says which steps it has, then asks for one, runs it, reports, and asks again. Runs before the page's own scripts. */
function driver(set, endpoint) {
	for (const [key, value] of Object.entries(set)) localStorage.setItem(key, value);
	(async () => {
		let report = { steps: Object.keys(window.__steps ?? {}) };
		for (;;) {
			let next = {};
			try {
				next = await (await fetch(endpoint, { method: 'POST', body: JSON.stringify(report) })).json();
			} catch {
				await new Promise((resolve) => setTimeout(resolve, 500));
			}
			report = {};
			if (!next.name) continue;
			try {
				report = { done: next.name, value: next.name === 'alive' ? true : await window.__steps[next.name](next.arg) };
			} catch (e) {
				report = { done: next.name, error: String(e?.message ?? e) };
			}
		}
	})();
}

function certificate(tmp) {
	const [key, cert] = [path.join(tmp, 'key.pem'), path.join(tmp, 'cert.pem')];
	execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
	return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

const POLICY = /<meta[^>]*http-equiv="?Content-Security-Policy[^>]*content="([^"]*)"[^>]*>/i;

/**
 * Name the proxy's own address in the page's security policy, as a deployed page names its site. Once the Studio's service
 * worker is running, Firefox does not count these files as `'self'` in a preview frame, and refuses its script and fonts.
 */
export function withOwnOrigin(html, origin) {
	return html.replace(POLICY, (meta) => meta.replaceAll("'self'", `'self' ${origin}`));
}

/** The page's policy as a header that blocks nothing and reports what the policy refuses. The page's frames inherit it; a `<meta>` policy cannot report. */
export function reportHeader(html, endpoint) {
	const policy = POLICY.exec(html)?.[1].replaceAll('&#39;', "'").replaceAll('&amp;', '&');
	return policy ? { 'content-security-policy-report-only': `${policy}; report-uri ${endpoint}` } : {};
}

/** Serve `target`'s origin with `script` added to the page itself, plus the one endpoint the page asks for its steps. */
async function startProxy(target, script, tls, fail) {
	const upstream = http2.connect(target.origin, { rejectUnauthorized: false });
	upstream.on('error', (e) => fail(new Error(`${target.origin} does not answer over HTTP/2: ${e.message}`)));
	upstream.on('close', () => fail(new Error(`${target.origin} stopped`)));
	let queued = null;
	let waiting = null;
	let finish = null;
	let loaded = null;
	const steps = new Promise((resolve) => (loaded = resolve));
	let loads = 0;
	const refused = new Set();
	const hand = () => {
		if (!queued || !waiting) return;
		waiting.end(JSON.stringify(queued));
		queued = waiting = null;
	};
	const answer = (req, res) => {
		if (req.url === `${ENDPOINT}.js`) {
			res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
			res.end(script);
			return;
		}
		if (req.url === REFUSED) {
			let body = '';
			req.on('data', (chunk) => (body += chunk));
			req.on('end', () => {
				const { 'effective-directive': directive, 'violated-directive': older, 'blocked-uri': uri } = JSON.parse(body)['csp-report'];
				refused.add(`${directive ?? older} ${uri}`);
				res.writeHead(204).end();
			});
			return;
		}
		if (req.url === ENDPOINT) {
			let body = '';
			req.on('data', (chunk) => (body += chunk));
			req.on('end', () => {
				const report = JSON.parse(body || '{}');
				if (report.steps && ++loads > 1) fail(new Error('the page loaded again: it crashed or reloaded itself, so its memory started over'));
				if (report.steps) loaded(report.steps);
				if (report.done) finish(report);
				res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
				waiting = res;
				hand();
			});
			return;
		}
		if (upstream.closed || upstream.destroyed) return res.destroy();
		const { host, connection, 'keep-alive': _k, ...headers } = req.headers;
		const isPage = req.url === target.pathname + target.search;
		if (isPage) delete headers['accept-encoding'];
		const up = upstream.request({ ...headers, ':path': req.url, ':method': req.method });
		up.on('response', (h) => {
			const { ':status': status, ...rest } = h;
			if (isPage) {
				const chunks = [];
				up.on('data', (chunk) => chunks.push(chunk));
				up.on('end', () => {
					const raw = Buffer.concat(chunks);
					const html = withOwnOrigin((rest['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw).toString('utf8'), `${tls ? 'https' : 'http'}://${host}`);
					res.writeHead(status, { 'content-type': rest['content-type'], 'cache-control': 'no-store', ...reportHeader(html, REFUSED) });
					res.end(html.replace(/<head[^>]*>|<body/, (tag) => (tag === '<body' ? `<script src="${ENDPOINT}.js"></script><body` : `${tag}<script src="${ENDPOINT}.js"></script>`)));
				});
				return;
			}
			res.writeHead(status, Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith(':'))));
			up.pipe(res);
		});
		up.on('error', () => res.destroy());
		req.pipe(up);
	};
	const server = tls ? https.createServer(tls, answer) : http.createServer(answer);
	await new Promise((resolve) => server.listen(0, resolve));
	const run = (name, arg) =>
		new Promise((resolve, reject) => {
			finish = (report) => (report.error ? reject(new Error(`${name}: ${report.error}`)) : resolve(report.value));
			queued = { name, arg };
			hand();
		});
	const close = () => {
		upstream.destroy();
		server.close();
		server.closeAllConnections();
	};
	return { origin: `${tls ? 'https' : 'http'}://localhost:${server.address().port}`, steps, run, refused, close };
}

/** MB in the browser started as `root`, by its page processes and by all of them (only this run's, so another browser cannot move the sum). */
function memory(root, isPage) {
	const kids = new Map();
	const args = new Map();
	for (const line of execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' }).trim().split('\n')) {
		const [, pid, ppid, command] = /^\s*(\d+)\s+(\d+)\s+(.*?)\s*$/.exec(line);
		args.set(pid, command);
		kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
	}
	const sum = { page: 0, all: 0 };
	const queue = [String(root)];
	while (queue.length) {
		const pid = queue.pop();
		queue.push(...(kids.get(pid) ?? []));
		let rollup;
		try {
			rollup = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
		} catch {
			continue; // The process ended between the listing and the read.
		}
		const mb = [...rollup.matchAll(/^Pss_(?:Anon|Shmem):\s+(\d+)/gm)].reduce((total, m) => total + Number(m[1]), 0) / 1024;
		sum.all += mb;
		if (isPage(args.get(pid) ?? '')) sum.page += mb;
	}
	return { page: Math.round(sum.page), all: Math.round(sum.all) };
}

function readArg(arg) {
	if (!arg?.startsWith('@')) return arg;
	const bytes = fs.readFileSync(arg.slice(1));
	return arg.endsWith('.md') ? bytes.toString('utf8') : `data:application/octet-stream;base64,${bytes.toString('base64')}`;
}

async function warn(meminfo) {
	const real = fs.readFileSync(meminfo, 'utf8');
	const short = real.replace(/^MemAvailable:.*$/m, 'MemAvailable:     200000 kB');
	if (short === real) throw new Error('warn: no MemAvailable line to change, so WebKit would not be warned');
	fs.writeFileSync(meminfo, short);
	await sleep(12_000);
	fs.writeFileSync(meminfo, real);
}

/** Whatever ends a run early calls `fail`: the server or the browser stopping, the page loading again, Ctrl-C. `within` waits for work, a time limit or that. */
function endings() {
	let fail;
	const failed = new Promise((_, reject) => (fail = reject));
	failed.catch(() => {}); // It may fail between two waits.
	for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => fail(new Error(`stopped by ${signal}`)));
	const within = async (ms, what, work) => {
		let timer;
		const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 60_000} minutes`)), ms)));
		try {
			return await Promise.race([work, failed, late]);
		} finally {
			clearTimeout(timer);
		}
	};
	return { fail, within };
}

function openBrowser(opts, origin, home, fail) {
	const playwright = createRequire(fileURLToPath(new URL('../../docs/package.json', import.meta.url)))('@playwright/test');
	const [command, args, env] = BROWSERS[opts.browser].start(playwright[opts.browser].executablePath(), { url: `${origin}${opts.url.pathname}${opts.url.search}`, size: opts.size, home });
	const browser = spawn(command, args, { env: { ...process.env, HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home, XDG_CONFIG_HOME: home, ...env }, stdio: 'ignore', detached: true });
	browser.on('error', fail);
	browser.on('exit', (code, signal) => fail(new Error(`the browser stopped (${signal ?? code})`)));
	return browser;
}

function closeBrowser(browser) {
	if (!browser?.pid) return;
	browser.removeAllListeners('exit');
	try {
		process.kill(-browser.pid, 'SIGKILL'); // The group: every process the browser started.
	} catch {
		// It had already stopped.
	}
}

/** `better` of two readings, for each sum. */
const pick = (better, a, b) => ({ page: better(a.page, b.page), all: better(a.all, b.all) });

/** Do `work`, then read what stays: `{ value, peak, after }`. */
async function measure(work, read) {
	let peak = read();
	const watch = setInterval(() => (peak = pick(Math.max, peak, read())), 250);
	let value;
	try {
		value = await work();
	} finally {
		clearInterval(watch);
	}
	let after = read();
	for (let i = 1; i < 6; i++) {
		await sleep(500);
		after = pick(Math.min, after, read());
	}
	return { value, peak: pick(Math.max, peak, after), after };
}

function print({ step, peak, after, value, refused }) {
	const cells = ['page', 'all'].map((key) => `${key}: peak ${String(peak[key]).padStart(5)} after ${String(after[key]).padStart(5)}`);
	console.log(`${step.padEnd(16)} ${cells.join('  ')}  ${value ?? ''}`.trimEnd());
	for (const what of refused) console.log(`  refused by the page's policy: ${what}`);
}

/** Run the whole plan in an open page, adding a row per step to `rows`. */
async function runPlan({ opts, meminfo, proxy, browser, within, rows }) {
	const builtIn = { idle: (arg) => sleep(Number(arg) * 1000), warn: () => warn(meminfo) };
	const steps = [...(await within(ANSWER_LIMIT_MS, 'the page', proxy.steps)), ...Object.keys(builtIn)];
	const unknown = opts.plan.find(({ name }) => !steps.includes(name));
	if (unknown) throw new Error(`no step "${unknown.name}". This page has: ${steps.join(', ')}`);

	const read = () => memory(browser.pid, BROWSERS[opts.browser].isPage);
	for (const { name, arg, times } of opts.plan) {
		const run = builtIn[name] ?? ((text) => proxy.run(name, readArg(text)));
		const work = async () => {
			let value;
			for (let i = 0; i < times; i++) value = await within(STEP_LIMIT_MS, name, run(arg));
			await within(STEP_LIMIT_MS, name, sleep(10_000));
			return value;
		};
		const measured = await measure(work, read);
		// A crashed page is replaced by an error page, which would read as a page that uses little.
		await within(ANSWER_LIMIT_MS, `the page, after ${name}`, proxy.run('alive'));
		if (!measured.after.page) throw new Error(`${name}: found no page process, so BROWSERS.${opts.browser}.isPage no longer matches this browser`);
		rows.push({ step: times > 1 ? `${name} x${times}` : name, ...measured, refused: [...proxy.refused] });
		proxy.refused.clear();
		print(rows.at(-1));
	}
}

async function main(opts, meminfo) {
	if (opts.json) fs.writeFileSync(opts.json, '[]'); // A path that cannot be written stops the run here, not after it.
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-memory-'));
	const { fail, within } = endings();
	const rows = [];
	let proxy;
	let browser;
	try {
		const script = `${fs.readFileSync(opts.stepsFile, 'utf8')}\n;(${driver})(${JSON.stringify(opts.set)}, ${JSON.stringify(ENDPOINT)});`;
		proxy = await startProxy(opts.url, script, BROWSERS[opts.browser].secure ? certificate(tmp) : null, fail);
		browser = openBrowser(opts, proxy.origin, tmp, fail);
		await runPlan({ opts, meminfo, proxy, browser, within, rows });
	} finally {
		closeBrowser(browser);
		proxy?.close();
		await sleep(500);
		fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
		if (opts.json) fs.writeFileSync(opts.json, JSON.stringify(rows, null, '\t'));
	}
}

/** Run this script again where /proc/meminfo is a copy that `warn` can change. */
function withOwnMeminfo() {
	const copy = path.join(os.tmpdir(), `browser-memory-meminfo-${process.pid}`);
	fs.writeFileSync(copy, fs.readFileSync('/proc/meminfo')); // Not copyFile: a /proc file has size 0, so the copy is empty.
	const child = spawn('unshare', ['--mount', '--propagation', 'private', 'sh', '-c', 'mount --bind "$BROWSER_MEMORY_MEMINFO" /proc/meminfo && exec "$@"', 'sh', process.execPath, ...process.argv.slice(1)], {
		env: { ...process.env, BROWSER_MEMORY_MEMINFO: copy },
		stdio: 'inherit',
	});
	for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
	const end = (code) => {
		fs.rmSync(copy, { force: true });
		process.exitCode = code;
	};
	child.on('error', (e) => {
		console.error(`cannot give the run its own /proc/meminfo: ${e.message}`);
		end(1);
	});
	child.on('exit', (code) => end(code ?? 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	try {
		const opts = parseArgs(process.argv.slice(2));
		const meminfo = process.env.BROWSER_MEMORY_MEMINFO;
		if (meminfo || opts.browser !== 'webkit') await main(opts, meminfo);
		else withOwnMeminfo();
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
