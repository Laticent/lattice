#!/usr/bin/env node
// Keep the files of earlier versions online, so a Studio that is open during a publish can still load its own parts
// (#3449, the owner, 2027-01-02: 30 days). Cloudflare Pages serves only what the last publish brought, so without this an
// old version's files are gone the moment the next one is out.
//
//   node docs/scripts/keep-old-files.mjs <release|test> [--out docs/.studio-origin/dist] [--take-away "<names>"] [--also-from <deployment>]
//
// It runs on the staged folder, between stage-studio-origin.mjs and the deploy (.github/actions/publish-studio):
//   1. It writes `_build-files.json`: each file of this build that has a code in its name, with its SHA-256 sum.
//   2. It reads that list from the version that is live, fetches the files this build does not have, and checks each sum.
//      `--also-from` adds a deployment by its own address, for files a failed run left behind (RELEASE.md, "The Studio").
//   3. It puts the good ones into the folder and adds them to the list, with the day their version was replaced.
//
// IT NEVER STOPS A PUBLISH. Without a list, or with a file that does not come, the publish goes out without those files
// and the run's summary says so. Every file is checked before it enters the folder, so a stop at any point leaves a
// whole site. ONLY THE FILES OF `KEEPABLE` COUNT: never a page, the service worker or anything else whose name stays the same.
//
// WHY THE LIVE ADDRESS, and not Cloudflare's list of deployments: after a rollback this is the version people have, and
// it needs no key. But for some seconds after a publish it can answer with two versions in turn (2027-01-02), and the older
// one's list would drop the version just before. So it is asked until `LOOKS` looks in a row give the newest list seen. That
// is right after a rollback too: the newer list has the files of both versions.
//
// THE SERVICE WORKER'S LIST (`_site-files.json`) LEAVES THESE FILES OUT. The worker never evicts a file on that list, so
// 30 days of versions would pile up in each browser, and a browser short of space deletes the site's decks too.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk } from './site-files.mjs';
import { flag, HASHED_ASTRO_NAME } from './stage-studio-origin.mjs';

export const BUILD_FILES = '_build-files.json';
export const KEEP_DAYS = 30;
/** The most files a publish may have, kept ones included. Cloudflare's free plan refuses a publish with more than `HOST_LIMIT`. */
export const MOST_FILES = 15_000;
export const HOST_LIMIT = 20_000;
/** Where each target's live version answers. Cloudflare's own addresses: nothing between them and the files. */
export const LIVE = Object.freeze({ release: 'https://feybon-studio.pages.dev', test: 'https://test.feybon-studio.pages.dev' });
const DAY = 86_400_000;
const LOOKS = 5;
/** A deployment's own address, which never changes what it serves. */
const DEPLOYMENT = /^https:\/\/[0-9a-f]{8}\.feybon-studio\.pages\.dev$/;
/** The build a Studio page names (docs/src/lib/running-build.mjs), or ''. PURE. */
const buildOf = (html) => /<meta name="feybon-build" content="([^"]+)"/.exec(html)?.[1] ?? '';

/** A file whose address changes with its content: Astro's build files, and the engine folder with its version in the path.
 *  The list comes over the network, so the shape is strict: plain names, no `..`, and never an `index.html`. PURE. */
export function keepable(f) {
	if (!/^(?:[\w@+()-][\w@.+()-]*\/)+[\w@+()-][\w@.+()-]*$/.test(f) || f.endsWith('/index.html')) return false;
	return /^_astro\/[^/]+$/.test(f) ? HASHED_ASTRO_NAME.test(f) : /^playground\/v\/[0-9a-f]{8,}\/./.test(f);
}

const sum = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The files of the folder that later publishes may keep: name → [sum, null]. Null: this version has it. */
export function buildList(out) {
	return Object.fromEntries(walk(out).filter(keepable).sort().map((f) => [f, [sum(fs.readFileSync(path.join(out, f))), null]]));
}

/** The names to take away, as a test for one: whole names or addresses, `start*`, or `all`. PURE. */
export function takenAway(text = '') {
	const names = text.split(/[\s,]+/).filter(Boolean).map((n) => n.replace(/^(?:https?:\/\/[^/]+)?\//, ''));
	return (f) => names.some((n) => n === 'all' || n === f || (n.endsWith('*') && f.startsWith(n.slice(0, -1))));
}

/**
 * Which files of the live version to fetch, the newest first. PURE.
 * THE LIMIT DROPS WHOLE VERSIONS. Files that left at one moment left with one version, and an older version may also use
 * files that left later. So the groups go in from the newest, and the first that does not fit ends it: no version is cut in two.
 * @param {Record<string, [string, string | null]>} now this build's list
 * @param {Record<string, [string, string | null]>} live the live version's list: a date says since when a file is kept
 * @param {{ at: string, others: number, away?: (f: string) => boolean }} opts `others`: how many files the folder has already
 */
export function choose(now, live, { at, others, away = () => false }) {
	const r = { keep: [], clash: [], old: 0, over: 0, away: 0 };
	/** @type {Map<string, { file: string, sum: string, until: string }[]>} since when → the files that left then */
	const groups = new Map();
	for (const [file, [want, until]] of Object.entries(live)) {
		if (!keepable(file)) continue;
		if (now[file]) {
			if (now[file][0] !== want) r.clash.push(file);
		} else if (away(file)) r.away++;
		else if (until && Date.parse(at) - Date.parse(until) > KEEP_DAYS * DAY) r.old++;
		else {
			const since = until ?? at;
			if (!groups.has(since)) groups.set(since, []);
			groups.get(since)?.push({ file, sum: want, until: since });
		}
	}
	// The newest is the version just before, also when the live version itself is published again. It may pass our own
	// limit, never Cloudflare's.
	const since = [...groups.keys()].sort((a, b) => Date.parse(b) - Date.parse(a));
	let full = false;
	for (const day of since) {
		const group = groups.get(day) ?? [];
		full ||= others + r.keep.length + group.length > (day === since[0] ? HOST_LIMIT - 100 : MOST_FILES);
		if (full) r.over += group.length;
		else r.keep.push(...group);
	}
	return r;
}

/** The live version's list. Throws, with the reason in words, when there is none to trust. PURE. */
export function readList(text, target) {
	const list = JSON.parse(text);
	if (list?.target !== target) throw new Error(`the list there is for "${list?.target}", not "${target}"`);
	const entries = Object.entries(list.files ?? {});
	const good = ([, v]) => Array.isArray(v) && /^[0-9a-f]{64}$/.test(v[0]) && (v[1] === null || Number.isFinite(Date.parse(v[1])));
	if (!entries.length || !entries.every(good) || !Number.isFinite(Date.parse(list.published))) throw new Error('the list there is damaged');
	return list.files;
}

/** How the files are fetched: each request waits at most 30 s, and all of them together `limitMs`. */
function reader({ target, get, limitMs, waitMs, pauseMs }) {
	const signal = AbortSignal.timeout(limitMs);
	const rest = (ms) => new Promise((r) => setTimeout(r, ms));
	const ask = (url) => get(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
	/** Three tries, for a 404 too: one server may not have the file yet. */
	const fetched = async (url) => {
		for (let tries = 1; ; tries++) {
			try {
				const res = await ask(url);
				if (res.ok) return Buffer.from(await res.arrayBuffer());
				throw new Error(`status ${res.status}`);
			} catch (e) {
				if (tries === 3 || signal.aborted) throw e;
			}
			await rest(pauseMs * tries);
		}
	};
	let n = 0;
	/** The list at an address, its build and when that was published. A missing list is an answer too: this version has none yet. */
	const look = async (base) => {
		const fresh = `?look=${Date.now()}-${n++}`;
		const [page, list] = [await ask(`${base}/${fresh}`), await ask(`${base}/${BUILD_FILES}${fresh}`)];
		if (!page.ok) throw new Error(`the page answers ${page.status}`);
		const build = buildOf(await page.text());
		if (list.status === 404) return { build, published: '', time: 0, files: null };
		if (!list.ok) throw new Error(`the list answers ${list.status}`);
		const text = await list.text();
		const files = readList(text, target);
		const { build: listed, published } = JSON.parse(text);
		if (listed !== build) throw new Error('the page and the list are of different builds');
		return { build, published, time: Date.parse(published), files };
	};
	/** The live version's list, once `LOOKS` looks in a row give the newest one seen. Still mixed at the end: the newest. */
	const liveList = async (from) => {
		const end = Date.now() + waitMs;
		let newest = null;
		let same = 0;
		let why = '';
		while (same < LOOKS) {
			try {
				const seen = await look(from);
				if (!newest || seen.time > newest.time) [newest, same] = [seen, 0];
				same = seen.time === newest.time && seen.build === newest.build ? same + 1 : 0;
			} catch (e) {
				[why, same] = [e.message, 0];
			}
			if (same === LOOKS) break;
			if (Date.now() > end || signal.aborted) {
				if (newest?.files) break;
				throw new Error(why || 'it answers with two versions in turn');
			}
			await rest(5 * pauseMs);
		}
		if (!newest?.files) throw Object.assign(new Error('this version has no list'), { first: true });
		return newest;
	};
	return { fetched, liveList };
}

/**
 * Add the live version's files to the folder `out`. Resolves with what it did, in words, whatever happens.
 * @param {string} out @param {'release' | 'test'} target
 * `waitMs`: how long a live version that does not answer, or answers with two builds, is asked again.
 */
export async function keepOldFiles(out, target, { from = LIVE[target], now = new Date(), away = '', alsoFrom = '', get = fetch, limitMs = 8 * 60_000, waitMs = 120_000, pauseMs = 1000 } = {}) {
	const at = now.toISOString();
	const files = buildList(out);
	const build = buildOf(fs.readFileSync(path.join(out, 'index.html'), 'utf8'));
	// Written beside the folder and moved in whole, so a stop halfway leaves nothing in what is published.
	const desk = fs.mkdtempSync(path.join(path.dirname(out), '.keep-'));
	let n = 0;
	const put = (name, body) => {
		const file = path.join(out, name);
		const part = path.join(desk, String(n++));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(part, body);
		fs.renameSync(part, file);
	};
	const write = () => put(BUILD_FILES, JSON.stringify({ target, build, published: at, files }));
	try {
		return await add();
	} finally {
		fs.rmSync(desk, { recursive: true, force: true });
	}

	async function add() {
		// First of all: the next publish can keep this version even if nothing below works.
		write();
		const { fetched, liveList } = reader({ target, get, limitMs, waitMs, pauseMs });
		const warnings = [];
		const again = 'To get them back: RELEASE.md, "The Studio", "When old files were left behind".';
		/** Each old file once, and where it is. The live version's word goes first. */
		const old = {};
		const place = {};
		let source = '';
		for (const [base, read] of [[from, () => liveList(from)], [alsoFrom, async () => ({ files: readList((await fetched(`${alsoFrom}/${BUILD_FILES}`)).toString('utf8'), target) })]]) {
			if (!base) continue;
			try {
				if (base === alsoFrom && !DEPLOYMENT.test(base)) throw new Error('not the address of a deployment of feybon-studio');
				const there = await read();
				if (there.build) source = ` The live version was ${there.build}, published ${there.published}.`;
				for (const [f, entry] of Object.entries(there.files)) {
					if (Object.hasOwn(old, f)) continue;
					old[f] = entry;
					place[f] = base;
				}
			} catch (e) {
				warnings.push(`No old files were kept from ${base}: ${e.message}. The publish goes on without them.${e.first ? '' : ` ${again}`}`);
			}
		}
		const plan = choose(files, old, { at, others: walk(out).length + 1, away: takenAway(away) });
		const missed = [];
		const queue = [...plan.keep];
		let kept = 0;
		const worker = async () => {
			for (let one = queue.shift(); one; one = queue.shift()) {
				try {
					const body = await fetched(`${place[one.file]}/${encodeURI(one.file)}`);
					if (sum(body) !== one.sum) throw new Error('its content is not what the list says');
					put(one.file, body);
					files[one.file] = [one.sum, one.until];
					kept++;
				} catch (e) {
					missed.push(`${one.file} (${e.message})`);
				}
			}
		};
		await Promise.all(Array.from({ length: 40 }, worker));
		write();
		const some = (list) => `${list.slice(0, 5).join(', ')}${list.length > 5 ? ', …' : ''}`;
		if (missed.length) warnings.push(`${missed.length} old file(s) did not come and are not kept: ${some(missed)}. The publish goes on without them. ${again}`);
		if (plan.clash.length) warnings.push(`${plan.clash.length} old file(s) have a name this build uses for other content. This build's file goes out: ${some(plan.clash)}`);
		if (away && !plan.away) warnings.push(`Nothing matched what was to be taken away: "${away}".`);
		const lines = [`Kept ${kept} file(s) of earlier versions.${source}`];
		if (plan.old) lines.push(`${plan.old} were older than ${KEEP_DAYS} days and went.`);
		if (plan.over) lines.push(`${plan.over} went to stay within ${MOST_FILES} files: whole versions, the oldest first.`);
		if (away) lines.push(`${plan.away} were taken away by hand.`);
		return { kept, lines, warnings };
	}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const argv = process.argv.slice(2);
	const target = argv[0];
	if (!Object.hasOwn(LIVE, target)) throw new Error('usage: keep-old-files.mjs <release|test> [--out <folder>] [--take-away "<names>"] [--also-from <deployment>]');
	const out = path.resolve(flag(argv, '--out', path.join(path.dirname(fileURLToPath(import.meta.url)), '../.studio-origin/dist')));
	const { lines, warnings } = await keepOldFiles(out, target, { away: flag(argv, '--take-away', ''), alsoFrom: flag(argv, '--also-from', '').replace(/\/$/, '') });
	for (const w of warnings) console.log(`::warning title=Old Studio files::${w.replace(/[\r\n]+/g, ' ')}`);
	console.log(lines.join('\n'));
	if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Files of earlier versions\n\n${[...lines, ...warnings].map((l) => `- ${l}`).join('\n')}\n`);
}
