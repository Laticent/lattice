// keep-old-files.mjs: a publish keeps the files of earlier versions online for 30 days (#3449). Each test publishes into a
// folder and serves that folder as the live site to the next publish.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILD_FILES, buildList, choose, HOST_LIMIT, KEEP_DAYS, keepable, keepOldFiles, LIVE, MOST_FILES, readList, takenAway } from './keep-old-files.mjs';
import { SITE_FILES, walk, writeSiteFiles } from './site-files.mjs';

const roots = [];
afterEach(() => {
	for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});
const day = (n) => new Date(Date.UTC(2027, 0, 1 + n));
const sum = (text) => createHash('sha256').update(text).digest('hex');
const A = '_astro/Panel.AAAAAAAA.js';
const B = '_astro/Panel.BBBBBBBB.js';
const C = '_astro/Panel.CCCCCCCC.js';
const page = (build) => `<meta name="feybon-build" content="${build}">`;
const PAGES = { 'index.html': page('1.0.0 aaa'), 'sw.js': 'worker', 'version.json': '{}', '404.html': 'gone', 'offline/index.html': 'offline', 'robots.txt': 'r' };

/** A staged folder, as stage-studio-origin.mjs leaves it. */
function folder(files) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-old-'));
	roots.push(root);
	const out = path.join(root, 'dist');
	for (const [f, text] of Object.entries({ ...PAGES, ...files })) {
		fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
		fs.writeFileSync(path.join(out, f), text);
	}
	writeSiteFiles(out);
	return out;
}
const read = (out, f) => (fs.existsSync(path.join(out, f)) ? fs.readFileSync(path.join(out, f), 'utf8') : null);
/** A host that serves `out`. `broken(path, nth)` may answer for it. */
function host(out, broken = () => undefined) {
	const asked = [];
	const get = async (url) => {
		const f = decodeURI(new URL(url).pathname).slice(1) || 'index.html';
		asked.push(f);
		const odd = broken(f, asked.filter((a) => a === f).length);
		if (odd) return odd;
		const body = out && fs.existsSync(path.join(out, f)) ? fs.readFileSync(path.join(out, f)) : null;
		return new Response(body, { status: body ? 200 : 404 });
	};
	return { get, asked };
}
const publish = (out, live, n, opts = {}) => keepOldFiles(out, opts.target ?? 'release', { get: host(live, opts.broken).get, now: day(n), pauseMs: 0, waitMs: live ? 5000 : 10, ...opts });
/** The old version is live, and the new one is about to go out. */
async function twoVersions(more = {}) {
	const old = folder({ [A]: 'a', 'playground/v/aaaaaaaaaaaa/feybon.js': 'engine a', ...more });
	await publish(old, null, 0);
	return { old, next: folder({ [B]: 'b', 'playground/v/bbbbbbbbbbbb/feybon.js': 'engine b' }) };
}

describe('a publish after another', () => {
	it('keeps the old version’s files beside the new ones, and never a page, the worker or the version file', async () => {
		const { old, next } = await twoVersions();
		for (const f of Object.keys(PAGES).filter((n) => n !== 'index.html')) fs.writeFileSync(path.join(old, f), `old ${f}`);
		const r = await publish(next, old, 1);
		expect(r.warnings).toEqual([]);
		expect(r.kept).toBe(2);
		expect([read(next, A), read(next, 'playground/v/aaaaaaaaaaaa/feybon.js'), read(next, B)]).toEqual(['a', 'engine a', 'b']);
		for (const [f, text] of Object.entries(PAGES)) expect(read(next, f), f).toBe(text);
		expect(walk(next).sort()).toEqual([...Object.keys(PAGES), A, B, BUILD_FILES, 'playground/v/aaaaaaaaaaaa/feybon.js', 'playground/v/bbbbbbbbbbbb/feybon.js'].sort());
	});

	it('leaves the kept files off the service worker’s list, so a full browser may let them go', async () => {
		const { old, next } = await twoVersions();
		const before = read(next, SITE_FILES);
		await publish(next, old, 1);
		expect(read(next, SITE_FILES)).toBe(before);
		expect(before).not.toContain(A);
	});

	it('counts the 30 days from the day a version was replaced, not from the day it came out', async () => {
		const { old, next } = await twoVersions();
		await publish(next, old, 100);
		const third = folder({ [C]: 'c' });
		await publish(third, next, 100 + KEEP_DAYS);
		expect([read(third, A), read(third, B)]).toEqual(['a', 'b']);
		const fourth = folder({ [C]: 'c' });
		const r = await publish(fourth, third, 101 + KEEP_DAYS);
		expect([read(fourth, A), read(fourth, B)]).toEqual([null, 'b']);
		expect(r.lines.join(' ')).toContain('2 were older than 30 days');
	});

	it('starts a file’s days anew when a version brought it back', async () => {
		const { old, next } = await twoVersions();
		await publish(next, old, 1);
		const again = folder({ [A]: 'a' });
		await publish(again, next, 2);
		const last = folder({ [C]: 'c' });
		await publish(last, again, 31.5);
		expect([read(last, A), read(last, B)]).toEqual(['a', 'b']);
		expect(JSON.parse(read(last, BUILD_FILES)).files[A][1]).toBe(day(31.5).toISOString());
	});

	it('sends out the new build’s file when an old one has its name, and says so', async () => {
		const { old, next } = await twoVersions();
		fs.writeFileSync(path.join(next, A), 'the new content');
		const r = await publish(next, old, 1);
		expect(read(next, A)).toBe('the new content');
		expect(r.warnings.join()).toContain(`1 old file(s) have a name this build uses for other content. This build's file goes out: ${A}`);
		expect(JSON.parse(read(next, BUILD_FILES)).files[A]).toEqual([sum('the new content'), null]);
	});

	it('just after a publish, waits until the address stops answering with two versions in turn', async () => {
		const { old, next } = await twoVersions();
		fs.writeFileSync(path.join(next, 'index.html'), page('1.0.1 bbb'));
		await publish(next, old, 1);
		// One server still has the version before. Its list alone would drop B without a word.
		let looks = 0;
		const turns = { get: (url) => host(url.includes('?look=') && looks++ < 16 && looks % 4 < 2 ? old : next).get(url) };
		const third = folder({ [C]: 'c' });
		const r = await keepOldFiles(third, 'release', { ...turns, now: day(2), pauseMs: 0, waitMs: 5000 });
		expect([read(third, A), read(third, B), r.warnings]).toEqual(['a', 'b', []]);
	});

	it('never settles on an older version after it has seen a newer one', async () => {
		const { old, next } = await twoVersions();
		await publish(next, old, 1);
		// The newer one once, then only the older one: many equal looks, and still the wrong list.
		let pages = 0;
		const get = (url) => host(url.includes('?look=') && Math.ceil(++pages / 2) !== 1 ? old : next).get(url);
		const third = folder({ [C]: 'c' });
		const r = await keepOldFiles(third, 'release', { get, now: day(2), pauseMs: 0, waitMs: 100 });
		expect([read(third, A), read(third, B)]).toEqual(['a', 'b']);
		expect(r.lines[0]).toContain(`published ${day(1).toISOString()}`);
	});

	it('the live version published again still protects the version before it', async () => {
		const { old, next } = await twoVersions();
		await publish(next, old, 1);
		const live = readList(read(next, BUILD_FILES), 'release');
		const now = buildList(folder({ [B]: 'b', 'playground/v/bbbbbbbbbbbb/feybon.js': 'engine b' }));
		expect(choose(now, live, { at: day(2).toISOString(), others: MOST_FILES }).keep.map((k) => k.file)).toContain(A);
	});

	it('fetches what an outage left behind from that deployment’s own address, beside the live version', async () => {
		const { old, next } = await twoVersions();
		// The outage: version 2 went out without version 1's files.
		expect((await publish(next, null, 1, { waitMs: 30 })).warnings.join()).toContain('RELEASE.md');
		const deployment = 'https://a1b2c3d4.feybon-studio.pages.dev';
		const both = (url) => host(url.startsWith(deployment) ? old : next).get(url);
		const repair = folder({ [C]: 'c' });
		const r = await keepOldFiles(repair, 'release', { get: both, now: day(2), pauseMs: 0, waitMs: 5000, alsoFrom: deployment });
		expect([read(repair, A), read(repair, B), r.warnings]).toEqual(['a', 'b', []]);
		const other = await keepOldFiles(folder({ [C]: 'c' }), 'release', { get: both, now: day(2), pauseMs: 0, waitMs: 5000, alsoFrom: 'https://example.com' });
		expect([other.kept, other.warnings.join()]).toEqual([2, expect.stringContaining('not the address of a deployment')]);
	});

	it('leaves nothing behind when a name is a file in one version and a folder in the other', async () => {
		const { old } = await twoVersions({ 'playground/v/cccccccccccc/x': 'file' });
		const next = folder({ 'playground/v/cccccccccccc/x/y.js': 'inside' });
		const before = walk(next);
		const r = await publish(next, old, 1);
		expect(r.warnings.join()).toContain('playground/v/cccccccccccc/x (');
		expect(walk(next).sort()).toEqual([...before, A, BUILD_FILES, 'playground/v/aaaaaaaaaaaa/feybon.js'].sort());
		expect(fs.readdirSync(path.dirname(next))).toEqual(['dist']);
	});

	it('after a rollback, keeps what the version people have has', async () => {
		const { old, next } = await twoVersions();
		await publish(next, old, 1);
		// Cloudflare serves the older version again; the repair is the next publish.
		const repair = folder({ [C]: 'c' });
		await publish(repair, old, 2);
		expect([read(repair, A), read(repair, B)]).toEqual(['a', null]);
	});
});

describe('when the old files do not come', () => {
	const untouched = (out) => expect([read(out, B), read(out, A), read(out, 'index.html')]).toEqual(['b', null, PAGES['index.html']]);

	it.each([
		['there is no list yet', () => new Response('', { status: 404 }), 'this version has no list'],
		['the host is down', () => { throw new TypeError('fetch failed'); }, 'fetch failed'],
		['the host answers with an error', () => new Response('', { status: 503 }), 'the list answers 503'],
		['the answer is a page', () => new Response('<!doctype html>'), 'not valid JSON'],
		['the list is half there', () => new Response('{"target":"release","files":{"_astro/Pa'), 'JSON'],
		['the list has no sums', () => new Response(JSON.stringify({ target: 'release', files: { [A]: ['x', null] } })), 'damaged'],
		['the list is the other address’s', () => new Response(JSON.stringify({ target: 'test', files: { [A]: [sum('a'), null] } })), 'the list there is for "test", not "release"'],
		['the list is another build’s', () => new Response(JSON.stringify({ target: 'release', build: '0.9.0 zzz', published: day(0), files: { [A]: [sum('a'), null] } })), 'of different builds'],
	])('goes on and says so: %s', async (_what, answer, why) => {
		const { old, next } = await twoVersions();
		const r = await publish(next, old, 1, { waitMs: 30, broken: (f) => (f === BUILD_FILES ? answer() : undefined) });
		untouched(next);
		expect(r.kept).toBe(0);
		expect(r.warnings.join()).toContain('No old files were kept');
		expect(r.warnings.join()).toContain(why);
		// The next publish can keep this version all the same.
		expect(Object.keys(readList(read(next, BUILD_FILES), 'release'))).toContain(B);
	});

	it('keeps the files that came, leaves out a missing and a wrong one, and names both', async () => {
		const { old, next } = await twoVersions({ '_astro/Gone.GGGGGGGG.js': 'g', '_astro/Wrong.WWWWWWWW.js': 'w' });
		const broken = (f) => (f.includes('Gone') ? new Response('', { status: 404 }) : f.includes('Wrong') ? new Response('<!doctype html>') : undefined);
		const r = await publish(next, old, 1, { broken });
		expect([read(next, A), read(next, '_astro/Gone.GGGGGGGG.js'), read(next, '_astro/Wrong.WWWWWWWW.js')]).toEqual(['a', null, null]);
		expect(r.warnings.join()).toContain('2 old file(s) did not come and are not kept');
		expect(r.warnings.join()).toContain('_astro/Wrong.WWWWWWWW.js (its content is not what the list says)');
		expect(Object.keys(JSON.parse(read(next, BUILD_FILES)).files)).not.toContain('_astro/Gone.GGGGGGGG.js');
	});

	it('asks again after an error that passes', async () => {
		const { old, next } = await twoVersions();
		const r = await publish(next, old, 1, { broken: (_f, nth) => (nth < 3 ? new Response('', { status: 500 }) : undefined) });
		expect([r.kept, r.warnings]).toEqual([2, []]);
	});

	it('stops waiting for a host that never answers', async () => {
		const { old, next } = await twoVersions();
		const silent = (url, { signal }) => (url.includes('?look=') ? host(old).get(url) : new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))));
		const r = await keepOldFiles(next, 'release', { get: silent, now: day(1), pauseMs: 0, limitMs: 300 });
		untouched(next);
		expect(r.warnings.join()).toContain('2 old file(s) did not come');
	});
});

describe('which files', () => {
	const at = day(40).toISOString();
	const entries = (n, name, until) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`_astro/${name}${i}.AAAAAAAA.js`, [sum('x'), until]]));
	const names = (r, name) => r.keep.filter((k) => k.file.includes(name)).length;

	it('drops the oldest first at the limit, never the version just before', () => {
		const live = { ...entries(20, 'Older', day(20).toISOString()), ...entries(20, 'Newer', day(30).toISOString()), ...entries(20, 'Before', null) };
		// Room for five of the oldest version's twenty: it goes as a whole.
		const r = choose({}, live, { at, others: MOST_FILES - 45 });
		expect([names(r, 'Before'), names(r, 'Newer'), names(r, 'Older'), r.over]).toEqual([20, 20, 0, 20]);
		expect(choose({}, live, { at, others: MOST_FILES - 60 }).keep.length).toBe(60);
		const full = choose({}, live, { at, others: MOST_FILES });
		expect([names(full, 'Before'), full.keep.length]).toEqual([20, 20]);
	});

	it('does not skip a version that does not fit to keep an older, smaller one, which needs its files too', () => {
		const live = { ...entries(5, 'Older', day(20).toISOString()), ...entries(50, 'Newer', day(30).toISOString()), ...entries(20, 'Before', null) };
		const r = choose({}, live, { at, others: MOST_FILES - 30 });
		expect([names(r, 'Before'), names(r, 'Newer'), names(r, 'Older')]).toEqual([20, 0, 0]);
	});

	it('never goes past what Cloudflare takes', () => {
		for (const [others, kept] of [[HOST_LIMIT - 150, 50], [HOST_LIMIT - 149, 0], [HOST_LIMIT, 0]]) expect(choose({}, entries(50, 'Before', null), { at, others }).keep.length).toBe(kept);
	});

	it('takes a named file away by hand, and says when nothing has that name', async () => {
		const { old, next } = await twoVersions();
		const r = await publish(next, old, 1, { away: `/${A}` });
		expect([read(next, A), read(next, 'playground/v/aaaaaaaaaaaa/feybon.js')]).toEqual([null, 'engine a']);
		expect(r.lines).toContain('1 were taken away by hand.');
		// It is off the list, so it does not come back.
		const third = folder({ [C]: 'c' });
		await publish(third, next, 2);
		expect(read(third, A)).toBe(null);
		const typo = await publish(folder({ [B]: 'b' }), old, 1, { away: '_astro/Pannel.js' });
		expect(typo.warnings.join()).toContain('Nothing matched');
	});

	it('reads names, the start of a name, and "all"', () => {
		expect(takenAway('_astro/a.js, playground/v/aa*')('playground/v/aab/x.js')).toBe(true);
		expect(takenAway('_astro/a.js')('_astro/a.jsx')).toBe(false);
		expect(takenAway('https://feybon.studio/_astro/a.js')('_astro/a.js')).toBe(true);
		expect(takenAway('all')(A)).toBe(true);
		expect(takenAway('')(A)).toBe(false);
	});

	it('knows a file by its shape, and trusts no path that leaves the folder', () => {
		for (const f of [A, '_astro/ec.0vx5m.js', 'playground/v/b5c60392ef73/frames/a/b.html', 'playground/v/b5c60392ef73/feybon.js']) expect(keepable(f), f).toBe(true);
		for (const f of ['index.html', 'sw.js', 'version.json', BUILD_FILES, SITE_FILES, '_headers', '_astro/plain.js', 'playground/v/b5c60392ef73/newcomer/index.html', 'playground/v/b5c60392ef73/../../../index.html', '/_astro/Panel.AAAAAAAA.js', '_astro/../sw.AAAAAAAA.js', 'agents/a.md', '_astro/a b.AAAAAAAA.js', '_astro/.AAAAAAAA.js']) expect(keepable(f), f).toBe(false);
	});

	it('lists every file with a code in its name, and reads each address from its own place', () => {
		expect(Object.keys(buildList(folder({ [A]: 'a', 'agents/a.md': 'x' })))).toEqual([A]);
		expect(LIVE.release).not.toBe(LIVE.test);
	});
});
