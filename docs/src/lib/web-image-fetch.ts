// The page's side of the sealed picture fetch (lib/packages/image-fetch-shell.mjs says why it is a frame, and what
// the frame may and may not do).
//
// One hidden frame, opened on the first request and closed after a quiet spell, so a Studio that never reads another
// site's picture never opens it. Requests and answers are matched by id; each answer comes only from that frame's
// window, on the site's own origin's terms (the frame posts to it and to nothing else).

import { FETCH_READY, FETCH_REQUEST, FETCH_RESULT, IMAGE_FETCH_FILE, MAX_PICTURE_PIXELS, MAX_PICTURE_SIDE } from '../../../lib/packages/image-fetch-shell.mjs';
import { engineBase, sameOriginAsset } from './engine-base';

export type FetchFailure = 'not-allowed' | 'refused' | 'timeout' | 'http' | 'not-image' | 'too-large' | 'undecodable' | 'animated' | 'unavailable';
export type FetchedPicture = { ok: true; bytes: Uint8Array<ArrayBuffer>; type: string; width: number; height: number } | { ok: false; reason: FetchFailure; detail: string };

/** How long the frame may take to say hello, and how long a quiet frame stays open. */
const READY_MS = 10_000;
const IDLE_MS = 30_000;

type Pending = { resolve: (r: FetchedPicture) => void; timer: number };

let frame: HTMLIFrameElement | null = null;
let ready: Promise<boolean> | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let idle = 0;
let listening = false;

function close() {
	window.clearTimeout(idle);
	frame?.remove();
	frame = null;
	ready = null;
	for (const [id, p] of pending) {
		window.clearTimeout(p.timer);
		p.resolve({ ok: false, reason: 'unavailable', detail: '' });
		pending.delete(id);
	}
}

function onMessage(e: MessageEvent) {
	if (!frame || e.source !== frame.contentWindow) return;
	const d = e.data as { t?: string; id?: number } & Record<string, unknown>;
	if (d?.t !== FETCH_RESULT || typeof d.id !== 'number') return;
	const p = pending.get(d.id);
	if (!p) return;
	pending.delete(d.id);
	window.clearTimeout(p.timer);
	const w = Number(d.width);
	const h = Number(d.height);
	// The frame refused an oversized picture before decoding it; this page decodes the copy again, so it holds the same
	// line rather than trust the frame's word.
	const sane = w > 0 && h > 0 && w <= MAX_PICTURE_SIDE && h <= MAX_PICTURE_SIDE && w * h <= MAX_PICTURE_PIXELS;
	if (d.ok === true && d.buffer instanceof ArrayBuffer && sane && (d.type === 'image/png' || d.type === 'image/jpeg')) {
		p.resolve({ ok: true, bytes: new Uint8Array(d.buffer), type: String(d.type), width: w, height: h });
	} else if (d.ok === true) {
		p.resolve({ ok: false, reason: 'too-large', detail: `${w}x${h}` });
	} else {
		p.resolve({ ok: false, reason: (d.reason as FetchFailure) ?? 'refused', detail: String(d.detail ?? '') });
	}
	if (!pending.size) idle = window.setTimeout(close, IDLE_MS);
}

/** Open the frame, or reuse it; resolves false when there is no shell to open (no engine loaded yet). */
function open(): Promise<boolean> {
	if (ready) return ready;
	const base = engineBase();
	const url = base ? sameOriginAsset(base, IMAGE_FETCH_FILE) : null;
	if (!url) return Promise.resolve(false);
	const f = document.createElement('iframe');
	// Opaque origin, scripts only: no storage, no cookies, no reach into this page (image-fetch-shell.mjs).
	f.setAttribute('sandbox', 'allow-scripts');
	f.setAttribute('aria-hidden', 'true');
	f.tabIndex = -1;
	f.title = 'Picture fetch';
	f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none;';
	frame = f;
	if (!listening) {
		window.addEventListener('message', onMessage);
		listening = true;
	}
	ready = new Promise<boolean>((resolve) => {
		const timer = window.setTimeout(() => {
			window.removeEventListener('message', hello);
			close();
			resolve(false);
		}, READY_MS);
		function hello(e: MessageEvent) {
			if (e.source !== f.contentWindow || (e.data as { t?: string })?.t !== FETCH_READY) return;
			window.clearTimeout(timer);
			window.removeEventListener('message', hello);
			resolve(true);
		}
		window.addEventListener('message', hello);
	});
	f.src = url.href;
	document.body.appendChild(f);
	return ready;
}

/**
 * Fetch one picture from another site through the sealed frame, as freshly encoded bytes. `origins` are the sites the
 * author agreed to contact: the frame refuses any other. Never throws.
 */
export async function fetchWebPicture(
	url: string,
	{ origins, followRedirects = false, maxBytes = 8 * 1024 * 1024, timeoutMs = 20_000 }: { origins: string[]; followRedirects?: boolean; maxBytes?: number; timeoutMs?: number },
): Promise<FetchedPicture> {
	window.clearTimeout(idle);
	if (!(await open()) || !frame?.contentWindow) return { ok: false, reason: 'unavailable', detail: '' };
	const id = nextId++;
	const win = frame.contentWindow;
	return new Promise<FetchedPicture>((resolve) => {
		// The frame has its own deadline for the fetch; this one covers a frame that stopped answering.
		const timer = window.setTimeout(() => {
			pending.delete(id);
			resolve({ ok: false, reason: 'timeout', detail: '' });
			if (!pending.size) idle = window.setTimeout(close, IDLE_MS);
		}, timeoutMs + 5_000);
		pending.set(id, { resolve, timer });
		// The frame's origin is opaque, so its target origin is `*`; the frame itself answers only to this site.
		win.postMessage({ t: FETCH_REQUEST, id, url, origins, followRedirects, maxBytes, timeoutMs }, '*');
	});
}

/**
 * A `fetch` for lib/export/inline-url-media.mjs `browserFetchDataUri`: this site's own addresses through the page's
 * fetch, any other through the sealed frame, whose freshly encoded bytes come back as a Response. A refusal is thrown as
 * the network error a cross-site fetch reports, so the export names it the way it always has.
 */
export function framedFetch(ownOrigin: string): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		let origin = '';
		try {
			origin = new URL(url, document.baseURI).origin;
		} catch {
			return fetch(input, init);
		}
		if (origin === ownOrigin) return fetch(input, init);
		const got = await fetchWebPicture(url, { origins: [origin], followRedirects: init?.redirect === 'follow' });
		if (got.ok) return new Response(got.bytes, { status: 200, headers: { 'content-type': got.type, 'content-length': String(got.bytes.length) } });
		if (got.reason === 'http') return new Response(null, { status: Number(got.detail) || 502 });
		if (got.reason === 'not-image') return new Response(new Uint8Array(0), { status: 200, headers: { 'content-type': got.detail || 'application/octet-stream' } });
		throw new TypeError(`Failed to fetch (${got.reason})`);
	}) as typeof fetch;
}
