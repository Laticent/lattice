// The start-after-a-publish probe (#4651), in real Mobile Safari: PROBE=start-late, the iPhone, by hand through the warm
// harness (`/harness sh`). For some seconds after a publish the host can serve the new page while its main script is still a
// 404. The page then waits for its files and loads itself once more (src/lib/stale-deploy-recovery.js, WHEN THE START
// FAILED). docs/e2e/studio-start-after-publish.spec.ts proves the cases in three browsers; this says a phone does the same.
//
// Four first visits: a normal start and a late one, upright and then sideways. Each has a server, so an origin, of its own:
// no storage, cache or worker from the visit before. Every wait is for a state of the page, never a duration.
//
// The files come straight from the build, under the live site's cache rule (docs/public/_headers). It used to be a proxy to
// the preview server, whose rule makes a new page ask about all 190 files again, one new connection each: on the Mac some of
// those timed out, and the start failed for a reason no visitor has (run 52534180794: 5 of 6 late starts, 0 of 6 this way).
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENTRIES, findEntryChunk, MARKER, resolveTransitiveDeps } from '../inject-modulepreload.mjs';
import { serveDist } from '../lib/serve-dist.mjs';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

/** The page with the preload links production has. The e2e build this suite serves leaves them out. */
function withPreloads(html) {
	if (html.includes(MARKER)) return html;
	const graph = JSON.parse(readFileSync(path.join(DIST, 'chunk-graph.json'), 'utf8'));
	const files = resolveTransitiveDeps(graph, findEntryChunk(graph, ENTRIES[0].sourceSuffix)).jsChunks;
	return html.replace('</head>', `${MARKER}${files.map((f) => `<link rel="modulepreload" href="/${f}">`).join('')}</head>`);
}

/** In-page, before any other script: what Astro said when it gave up on an island, kept where STATE can read it. */
const RECORD = `<script>addEventListener('astro:hydration-error', (e) => { document.documentElement.dataset.startError = String(e.detail?.error?.message ?? e.detail?.error).slice(0, 200); });</script>`;

/** In-page: where this start stands. An island Astro has not started still carries `ssr`. */
const STATE = `const el = [...document.querySelectorAll('astro-island[component-url]')].find((e) => e.getAttribute('component-url').includes('/StudioIsland.'));
return { started: !!el && !el.hasAttribute('ssr'), wait: document.documentElement.getAttribute('data-start-wait'), error: document.documentElement.dataset.startError ?? null, ready: document.readyState, files: performance.getEntriesByType('resource').length, w: innerWidth, h: innerHeight, ua: navigator.userAgent };`;

/**
 * @param {(method: string, url: string, body?: unknown) => Promise<any>} wd run.mjs's WebDriver call
 * @param {{ turn: () => Promise<{ by: string, notes: string[] }>, shot: (name: string) => Promise<void>, page?: (html: string) => string }} at
 *   `page` changes the served page, for a run that must fail (the page without the wait).
 */
export async function runStartLateProbe(wd, id, { turn, shot, page = (html) => html }) {
	const steps = [];
	let last = {};
	/** How the last wait went: its length, and how often the page answered. A stalled Mac and a dead page look alike without it. */
	let asked = '';
	const until = async (want, ms) => {
		const from = Date.now();
		const deadline = from + ms;
		let answers = 0;
		let lost = 0;
		do {
			// A page that is just leaving aborts the script: ask the next one.
			last = await wd('POST', `/session/${id}/execute/sync`, { script: STATE, args: [] }).then(
				(state) => {
					answers++;
					return state;
				},
				() => {
					lost++;
					return last;
				},
			);
			asked = `${Math.round((Date.now() - from) / 1000)} s, ${answers} answers, ${lost} lost`;
			if (want(last)) return true;
			await new Promise((r) => setTimeout(r, 250));
		} while (Date.now() < deadline);
		return false;
	};
	const visit = async (held, late) => {
		const name = `${held}, ${late ? 'main script late' : 'normal start'}`;
		const state = { late, refused: 0, served: 0, loads: 0 };
		const bad = [];
		const server = serveDist(DIST, 0, {
			first: (req, res) => {
				const { pathname } = new URL(req.url, 'http://localhost');
				res.on('close', () => {
					if (pathname.startsWith('/_astro/') && !(res.writableFinished && res.statusCode === 200)) bad.push(`${pathname} ${res.writableFinished ? res.statusCode : 'cut'}`);
				});
				if (/^\/_astro\/StudioIsland\.[^/]+\.js$/.test(pathname)) {
					state[state.late ? 'refused' : 'served']++;
					if (state.late) {
						res.writeHead(404, { 'cache-control': 'no-store', 'content-type': 'text/plain' }).end('not found');
						return true;
					}
				}
				res.setHeader('cache-control', pathname.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'no-cache');
				if (pathname !== '/studio/') return false;
				// The page asks for itself with `fetch` too: only a navigation is a load.
				if (req.headers['sec-fetch-mode'] !== 'cors') state.loads++;
				const html = page(withPreloads(readFileSync(path.join(DIST, 'studio', 'index.html'), 'utf8')));
				res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html.replace('<head>', `<head>${RECORD}`));
				return true;
			},
		});
		await once(server, 'listening');
		const step = (what, pass) => steps.push({ name: `${name}: ${what}`, pass, detail: `${last.w}x${last.h}, wait ${last.wait ?? 'none'}, ${state.loads} page load(s), ${state.refused} refused, ${state.served} served${pass ? '' : `; ${why()}`}` });
		/** For a step that failed: what the page and the server saw. */
		const why = () => `${asked}; page ${last.ready}, ${last.files} files, island error: ${last.error ?? 'none'}; bad files: ${bad.filter((l) => !/StudioIsland\S* 404$/.test(l)).join(', ') || 'none'}`;
		last = {};
		try {
			await wd('POST', `/session/${id}/url`, { url: `http://127.0.0.1:${server.address().port}/studio/` });
			if (late) {
				const waits = await until((s) => s.wait === 'waiting', 60000);
				step('the page waits for its script', waits && !last.started && state.refused > 0 && state.loads === 1);
				// At once, before anything slow: the page asks for a minute, and a screenshot here took longer than that on the Mac.
				state.late = false;
			}
			const started = await until((s) => s.started || (s.wait === 'stopped' && !state.served), 150000);
			await shot(`${held}-${late ? 'late' : 'normal'}-started`);
			// The page gave up before the script was there to have, so this visit says nothing about the page.
			if (last.wait === 'stopped' && !state.served) return step('NOT TESTED: the Mac was too slow to bring the script back in time', false);
			step(late ? 'the Studio starts by itself after one reload' : 'the Studio starts without a reload', started && last.wait === null && state.loads === (late ? 2 : 1));
			step(`the screen is ${held}`, held === 'sideways' ? last.w > last.h : last.w < last.h);
		} finally {
			server.close();
			server.closeAllConnections();
		}
	};
	await visit('upright', false);
	await visit('upright', true);
	const turned = await turn();
	steps.push({ name: 'the phone is turned sideways', pass: !!turned.by, detail: [turned.by, ...turned.notes].filter(Boolean).join('; ') });
	await visit('sideways', false);
	await visit('sideways', true);
	const failed = steps.filter((s) => !s.pass);
	return { ok: !failed.length, error: failed.map((s) => s.name).join('; ') || undefined, steps, ua: last.ua, width: last.w };
}
