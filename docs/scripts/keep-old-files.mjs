#!/usr/bin/env node
// Keep the files of earlier versions online, so a Studio that is open during a publish can still load its own parts
// (#3449, the owner, 2027-01-02: 30 days). Cloudflare Pages serves only what the last publish brought, so without this an
// old version's files are gone the moment the next one is out.
//
//   node docs/scripts/keep-old-files.mjs <release|test> [--out docs/.studio-origin/dist] [--take-away "<names>"]
//
// It runs on the staged folder, between stage-studio-origin.mjs and the deploy (.github/actions/publish-studio):
//   1. It writes `_build-files.json`: each file of this build that has a code in its name, with its SHA-256 sum.
//   2. It reads that list from the version that is live, fetches the files this build does not have, and checks each sum.
//   3. It puts the good ones into the folder and adds them to the list, with the day their version was replaced.
//
// IT NEVER STOPS A PUBLISH. Without a list, or with a file that does not come, the publish goes out without those files
// and the run's summary says so. Every file is checked before it enters the folder, so a stop at any point leaves a
// whole site. ONLY THE FILES OF `KEEPABLE` COUNT: never a page, the service worker or anything else whose name stays the same.
//
// WHY THE LIVE ADDRESS, and not Cloudflare's list of deployments: after a rollback this is the version people have, and
// it needs no key. Just after a publish two servers can differ, but a file must match the sum beside its name.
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

/** The names to take away, as a test for one: whole names, `start*`, or `all`. PURE. */
export function takenAway(text = '') {
	const names = text.split(/[\s,]+/).filter(Boolean).map((n) => n.replace(/^\//, ''));
	return (f) => names.some((n) => n === 'all' || n === f || (n.endsWith('*') && f.startsWith(n.slice(0, -1))));
}

/**
 * Which files of the live version to fetch, the newest first. PURE.
 * @param {Record<string, [string, string | null]>} now this build's list
 * @param {Record<string, [string, string | null]>} live the live version's list: a date says since when a file is kept
 * @param {{ at: string, others: number, away?: (f: string) => boolean }} opts `others`: how many files the folder has already
 */
export function choose(now, live, { at, others, away = () => false }) {
	const r = { keep: [], clash: [], old: 0, over: 0, away: 0 };
	let all = [];
	for (const [file, [want, until]] of Object.entries(live)) {
		if (!keepable(file)) continue;
		if (now[file]) {
			if (now[file][0] !== want) r.clash.push(file);
		} else if (away(file)) r.away++;
		else if (until && Date.parse(at) - Date.parse(until) > KEEP_DAYS * DAY) r.old++;
		else all.push({ file, sum: want, until: until ?? at, before: !until });
	}
	all = all.sort((a, b) => b.before - a.before || Date.parse(b.until) - Date.parse(a.until) || (a.file < b.file ? -1 : 1));
	// The version just before may pass our own limit, never Cloudflare's.
	const before = all.filter((f) => f.before).length;
	const room = Math.min(Math.max(MOST_FILES - others, before), HOST_LIMIT - 100 - others);
	r.keep = all.slice(0, Math.max(0, room));
	r.over = all.length - r.keep.length;
	return r;
}

/** The live version's list. Throws, with the reason in words, when there is none to trust. PURE. */
export function readList(text, target) {
	const list = JSON.parse(text);
	if (list?.target !== target) throw new Error(`the list there is for "${list?.target}", not "${target}"`);
	const entries = Object.entries(list.files ?? {});
	const good = ([, v]) => Array.isArray(v) && /^[0-9a-f]{64}$/.test(v[0]) && (v[1] === null || Number.isFinite(Date.parse(v[1])));
	if (!entries.length || !entries.every(good)) throw new Error('the list there is damaged');
	return list.files;
}

/** Write a file whole or not at all. */
function put(file, body) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(`${file}.part`, body);
	fs.renameSync(`${file}.part`, file);
}

/**
 * Add the live version's files to the folder `out`. Resolves with what it did, in words, whatever happens.
 * @param {string} out @param {'release' | 'test'} target
 */
export async function keepOldFiles(out, target, { from = LIVE[target], now = new Date(), away = '', get = fetch, limitMs = 8 * 60_000, pauseMs = 1000 } = {}) {
	const at = now.toISOString();
	const files = buildList(out);
	const write = () => put(path.join(out, BUILD_FILES), JSON.stringify({ target, files }));
	// First of all: the next publish can keep this version even if nothing below works.
	write();
	const signal = AbortSignal.timeout(limitMs);
	/** Three tries. A 404 is an answer, so it is not asked again. */
	const fetched = async (name) => {
		for (let n = 1; ; n++) {
			try {
				const res = await get(`${from}/${encodeURI(name)}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
				if (res.ok) return Buffer.from(await res.arrayBuffer());
				if (res.status === 404 || n === 3) throw Object.assign(new Error(`status ${res.status}`), { final: true });
			} catch (e) {
				if (e.final || n === 3 || signal.aborted) throw e;
			}
			await new Promise((r) => setTimeout(r, pauseMs * n));
		}
	};
	const warnings = [];
	let live;
	try {
		live = readList((await fetched(BUILD_FILES)).toString('utf8'), target);
	} catch (e) {
		return { kept: 0, lines: ['No old files were kept.'], warnings: [`No old files were kept: ${from}/${BUILD_FILES} could not be used (${e.message}). The publish goes on without them.`] };
	}
	const plan = choose(files, live, { at, others: walk(out).length + 1, away: takenAway(away) });
	const missed = [];
	const queue = [...plan.keep];
	let kept = 0;
	const worker = async () => {
		for (let one = queue.shift(); one; one = queue.shift()) {
			try {
				const body = await fetched(one.file);
				if (sum(body) !== one.sum) throw new Error('its content is not what the list says');
				put(path.join(out, one.file), body);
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
	if (missed.length) warnings.push(`${missed.length} old file(s) did not come and are not kept: ${some(missed)}. The publish goes on without them.`);
	if (plan.clash.length) warnings.push(`${plan.clash.length} old file(s) have a name this build uses for other content. This build's file goes out: ${some(plan.clash)}`);
	if (away && !plan.away) warnings.push(`Nothing matched what was to be taken away: "${away}".`);
	const lines = [`Kept ${kept} file(s) of earlier versions.`];
	if (plan.old) lines.push(`${plan.old} were older than ${KEEP_DAYS} days and went.`);
	if (plan.over) lines.push(`${plan.over} went to stay within ${MOST_FILES} files, the oldest first.`);
	if (away) lines.push(`${plan.away} were taken away by hand.`);
	return { kept, lines, warnings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const argv = process.argv.slice(2);
	const target = argv[0];
	if (!Object.hasOwn(LIVE, target)) throw new Error('usage: keep-old-files.mjs <release|test> [--out <folder>] [--take-away "<names>"]');
	const out = path.resolve(flag(argv, '--out', path.join(path.dirname(fileURLToPath(import.meta.url)), '../.studio-origin/dist')));
	const { lines, warnings } = await keepOldFiles(out, target, { away: flag(argv, '--take-away', '') });
	for (const w of warnings) console.log(`::warning title=Old Studio files::${w.replace(/[\r\n]+/g, ' ')}`);
	console.log(lines.join('\n'));
	if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Files of earlier versions\n\n${[...lines, ...warnings].map((l) => `- ${l}`).join('\n')}\n`);
}
