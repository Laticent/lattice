#!/usr/bin/env node
/**
 * Relay check: measures Nostr relays for exactly what Live needs from one (docs/src/components/studio/live/live-relays.js),
 * from a real Chromium, the way the Studio reaches them. Each round, per relay: open two sockets, subscribe on one to a
 * fresh topic, publish one of Trystero's own ephemeral signed events (`createEvent`: the kind and `#x` tag it announces
 * with) on the other, and time the delivery. A relay passes a round only when the event arrives. One JSON line per
 * round on stdout, then a summary table on stderr.
 *
 * It reaches third-party relays, so it is ON-DEMAND only and never part of the test suite or CI, like
 * tools/live-session-check.mjs. Run it before changing the list (engineering/decisions/2026-12-11-studio-csp.md §8).
 *
 * Usage: node tools/live-relay-check.mjs [host,host,...] [rounds=20] [gap-ms=60000] > rounds.jsonl
 * Default hosts: the current list. Honors HTTPS_PROXY.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const { chromium } = await import(pathToFileURL(path.join(DOCS, 'node_modules', 'playwright', 'index.mjs')).href);
const { createEvent, subscribe } = await import(pathToFileURL(path.join(DOCS, 'node_modules/@trystero-p2p/nostr/dist/index.mjs')).href);
const { LIVE_RELAYS } = await import(pathToFileURL(path.join(DOCS, 'src/components/studio/live/live-relays.js')).href);
const HOSTS = process.argv[2] ? process.argv[2].split(',') : LIVE_RELAYS.map((u) => new URL(u).host);
const ROUNDS = Number(process.argv[3] ?? 20);
const GAP = Number(process.argv[4] ?? 60000);
const proxy = process.env.HTTPS_PROXY;
const executablePath = existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: proxy ? [`--proxy-server=${proxy}`] : [] });
const page = await (await browser.newContext({ ignoreHTTPSErrors: Boolean(proxy) })).newPage();
await page.goto('about:blank');

/** In the page: one relay, one round. */
function probe({ host, evt, req, sub }) {
	const open = (url) =>
		new Promise((res) => {
			const t0 = performance.now();
			const ws = new WebSocket(url);
			const to = setTimeout(() => {
				ws.close();
				res({ err: 'timeout' });
			}, 8000);
			ws.onopen = () => {
				clearTimeout(to);
				res({ ws, ms: Math.round(performance.now() - t0) });
			};
			ws.onerror = () => {
				clearTimeout(to);
				res({ err: 'error' });
			};
		});
	return Promise.all([open(`wss://${host}`), open(`wss://${host}`)]).then(([a, b]) => {
		const out = { host, connectMs: a.ms ?? null };
		if (!a.ws || !b.ws) {
			a.ws?.close();
			b.ws?.close();
			return { ...out, ok: false, why: a.err ?? b.err };
		}
		return new Promise((res) => {
			let okMsg = null;
			const t0 = performance.now();
			const done = (r) => {
				clearTimeout(to);
				a.ws.close();
				b.ws.close();
				res({ ...out, ...r });
			};
			const to = setTimeout(() => done({ ok: false, why: okMsg ? `no delivery (OK=${okMsg})` : 'no delivery, no OK' }), 6000);
			b.ws.onmessage = (m) => {
				const d = JSON.parse(m.data);
				if (d[0] === 'EOSE' && d[1] === sub) a.ws.send(evt);
				if (d[0] === 'EVENT' && d[1] === sub) done({ ok: true, deliverMs: Math.round(performance.now() - t0) });
				if (d[0] === 'CLOSED') done({ ok: false, why: `CLOSED ${d[2]}` });
			};
			a.ws.onmessage = (m) => {
				const d = JSON.parse(m.data);
				if (d[0] !== 'OK') return;
				okMsg = `${d[2]}${d[3] ? ` ${d[3]}` : ''}`;
				if (!d[2]) done({ ok: false, why: `rejected ${d[3]}` });
			};
			b.ws.send(req);
		});
	});
}

const summary = {};
for (let i = 0; i < ROUNDS; i++) {
	const jobs = await Promise.all(
		HOSTS.map(async (host) => {
			const topic = `lattice-relay-check-${Math.random().toString(36).slice(2)}`;
			const sub = `s${Math.random().toString(36).slice(2, 8)}`;
			return { host, evt: await createEvent(topic, JSON.stringify({ check: true })), req: subscribe(sub, topic), sub };
		}),
	);
	const rs = await Promise.all(jobs.map((j) => page.evaluate(probe, j)));
	console.log(JSON.stringify({ round: i, at: new Date().toISOString(), rs }));
	for (const r of rs) {
		const s = (summary[r.host] ??= { ok: 0, n: 0, connect: [], deliver: [], why: new Set() });
		s.n++;
		if (r.ok) {
			s.ok++;
			s.connect.push(r.connectMs);
			s.deliver.push(r.deliverMs);
		} else s.why.add(r.why);
	}
	if (i < ROUNDS - 1) await new Promise((r) => setTimeout(r, GAP));
}
await browser.close();
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : '-');
for (const [host, s] of Object.entries(summary)) console.error(`${host.padEnd(28)} ${s.ok}/${s.n}  connect ${median(s.connect)} ms  deliver ${median(s.deliver)} ms  ${[...s.why].join(' | ')}`);
