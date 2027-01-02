// PARENT-HOSTED video playback overlay — plays an embedded clip IN PLACE over the
// preview, without ever putting a live iframe inside the slide.
//
// WHY PARENT-HOSTED (the whole point). The slide preview is a same-origin,
// transform-scaled `srcdoc` iframe, and:
//   - `sanitizeSlideHtml` strips every `<iframe>` from slide HTML (HARD RULE #22),
//     so a live embed can NEVER live inside the slide;
//   - iOS Safari mishandles nested + transform-scaled iframes (the whole preview
//     trap catalog in engineering/gotchas.md).
// So the player lives in the PARENT document, positioned OVER the poster — exactly
// the parent-hosted pattern the debug-overlay capture surface + chart-interact use
// (2026-07-01-debug-bounding-boxes.md). The cross-origin provider embed is
// browser-sandboxed FROM the parent (it can't reach the OpenRouter key or parent
// DOM), and we only ever build a src from an ALLOW-LISTED provider template +
// validated id — never from the raw author href — so an author can't smuggle a
// `javascript:`/phishing src. Export is untouched: the static poster still renders
// in PDF/PPTX; playback is a live-preview-only enhancement.
//
// The bridge: the in-iframe link guard (deck-preview.js) calls
// `window.__videoPlay(posterAnchor)` on a `.video-poster` tap (clicks DO reach the
// iframe on iOS — it's touch-move gestures that don't). We set that hook per frame;
// it returns true if it mounted a player (→ the guard suppresses navigation), false
// for a non-embeddable provider (→ the guard falls back to opening a tab).
//
// THAT IS NOT TRUE OF EVERY HOST. The Studio's live preview sits in a `pointer-events-none`
// box, because its holder owns swipe, wheel and pinch (docs/src/lib/preview-zoom.ts) and an
// iframe would swallow the touch. So no tap reaches the frame there, on desktop or iOS, and
// the in-frame guard never runs (followup 2358-p2). A host like that hit-tests the tap itself
// with `tapVideoAt` below, the parent-side pattern chart-interact already uses.

// The provider table lives in ONE place — `lib/core/video-providers.mjs` — because
// the static render (poster link, "Watch on {label}" badge, QR target) and this
// lightbox are two questions about the SAME four providers. This file used to carry
// its own copy with its own id regexes, so adding a provider meant two edits in
// unrelated trees and missing this one silently degraded playback to "opens a tab".
// Adding a provider is now one row there. See that file's header for the contract,
// and engineering/decisions/2026-09-13-plugin-architecture.md for why.
//
// `embedSrc` / `isEmbeddable` / `providerShape` are re-exported so this module's
// public surface is unchanged. Be precise about who that serves: `embedSrc` and
// `providerShape` are used INSIDE this file (below), and the only importer of the
// re-exports is this module's own unit suite — `installVideoBridge` is what
// single-slide-render and PlaygroundApp actually import, and `isEmbeddable` has no
// runtime consumer at all today. The safety property they carry is unchanged: a
// player src is ALWAYS rebuilt from the parsed video id against the provider's own
// template, never from the author's href.
export { embedSrc, isEmbeddable, providerShape } from '../../../lib/core/video-providers.mjs';

import { embedSrc, PROVIDERS, providerFor, providerShape } from '../../../lib/core/video-providers.mjs';
import { HOUSE_BUTTON, house, houseFont } from '../lib/house-look.js';
import { frameGeom } from './frame-geom.js';

/** A drawn icon (Lucide, ISC), never a typed glyph (HARD RULE #29). */
const icon = (size, paths) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${paths}</svg>`;
const CLOSE = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';
const OPENS_A_TAB = '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>';

/** A row by key — the async TikTok path and the Instagram origin check read theirs. */
const rowFor = (key) => PROVIDERS.find((p) => p.key === key);

/** Is `hostname` one of this row's declared hosts (exact, or a subdomain)? */
const ownsHost = (row, hostname) => {
	const h = String(hostname || '').toLowerCase();
	return Boolean(row) && row.hosts.some((owned) => h === owned || h.endsWith(`.${owned}`));
};

/** Height of the band under the player that holds the notice and the "Open on" link, so the player never reaches into it. */
const FOOT_ROOM = 84;
/** The tallest the player may be: the viewport, less the lightbox's padding and the footer band. */
const SHELL_ROOM = `calc(100vh - 8vmin - ${FOOT_ROOM}px)`;
/** How long a TikTok or Instagram player may stay silent before the lightbox says it did not load. */
const SIGNAL_TIMEOUT_MS = 8000;
/** Per provider: is this message the player saying it loaded? (Measured: TikTok `onPlayerReady`, Instagram `LOADING`/`MEASURE`.) */
const SIGNALS = {
	tiktok: (d) => !!d && typeof d === 'object' && d['x-tiktok-player'] === true && typeof d.type === 'string',
	instagram: (d) => {
		try {
			const m = typeof d === 'string' ? JSON.parse(d) : d;
			return !!m && (m.type === 'LOADING' || m.type === 'MEASURE');
		} catch (_e) {
			return false;
		}
	},
};

/** Host tests, read off the shared registry so they cannot drift from it. */
const isProvider = (href, key) => providerFor(href)?.key === key;
const isTikTok = (href) => isProvider(href, 'tiktok');
const isInstagram = (href) => isProvider(href, 'instagram');

/**
 * Resolve a TikTok URL (short `/t/{code}` OR canonical `/@user/video/{id}`) to its
 * official iframe player src, via TikTok's CORS-open oEmbed. The player src is built
 * from the parsed NUMERIC id only (never the response HTML) — no injection surface.
 * `fetchImpl` is injectable for tests. Returns null on any failure (→ link fallback).
 * @returns {Promise<string|null>}
 */
export async function resolveTikTokSrc(href, fetchImpl) {
	const doFetch =
		fetchImpl ||
		((u) => {
			// Bound the wait so a hung/blocked request can't leave the lightbox stuck
			// on "Loading…" forever — a timeout rejects → the in-lightbox link fallback.
			const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
			const t = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
			// Strip tracking signals so iPhone Safari's cross-site tracking prevention
			// (ITP) is less likely to block this cross-origin request to tiktok.com —
			// no cookies, no referrer. It's a plain public oEmbed GET; we need neither.
			return fetch(u, {
				signal: ctrl ? ctrl.signal : undefined,
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				cache: 'no-store',
			}).finally(() => {
				if (t) clearTimeout(t);
			});
		});
	try {
		const tiktok = rowFor('tiktok');
		const r = await doFetch(tiktok.oembed(String(href)));
		if (!r?.ok) return null;
		const j = await r.json();
		const html = String((j?.html) || '');
		const id = (html.match(/data-video-id="(\d+)"/) || html.match(/\/video\/(\d+)/) || [])[1];
		// Same rebuild-from-id rule as the sync path: the src comes from the row's own
		// template and the parsed NUMERIC id, never from the response HTML.
		return id ? tiktok.embed(id) : null;
	} catch (_e) {
		return null;
	}
}

// ── The player is a MODULE-LEVEL SINGLETON — one lightbox at a time across every
// surface (Playground, Studio, …). So the bridge can be installed on any preview
// frame's window (installVideoBridge) and they all share one player + close path.

let modal = null; // the mounted { root, onKey, prevOverflow, prevFocus } or null

function close() {
	if (!modal) return;
	document.removeEventListener('keydown', modal.onKey, true);
	if (modal.onMessage) window.removeEventListener('message', modal.onMessage, false); // IG auto-fit
	if (modal.onSignal) window.removeEventListener('message', modal.onSignal, false);
	clearTimeout(modal.signalTimer);
	document.documentElement.style.overflow = modal.prevOverflow; // restore page scroll
	modal.root.remove();
	try { modal.prevFocus?.focus?.(); } catch (_e) { /* focus best-effort */ }
	modal = null;
}

// Called (from a preview iframe's link guard) with the tapped poster anchor.
// Returns true if we're handling it (a player mounted, or an async TikTok resolve
// is in flight), false if the provider isn't embeddable or the host can't play one (→ the guard opens a tab).
//
// A CENTERED LIGHTBOX, not a tiny player pinned over the poster: on mobile the
// poster's rect is small, so a pinned player gave the controls at a size too small
// to hit. A large centered 16:9 modal (mounted on <body>, so `position:fixed` is
// viewport-relative even under a transformed ancestor) gives full-size controls.
function play(poster) {
	try {
		// The guard in the frame already checks, but the frame is page code: ask again here, in the parent, before an embed is built.
		if (!ownPoster(poster)) return false;
		if (!playsEmbeddedVideo()) return false;
		const href = poster?.getAttribute ? poster.getAttribute('href') : null;
		const direct = embedSrc(href); // YouTube/Vimeo: id is in the URL (sync)
		if (!direct && !isTikTok(href)) return false; // not embeddable → guard opens the tab
		const prevFocus = document.activeElement;
		close();

		const root = document.createElement('div');
		root.className = 'pg-video-modal';
		root.setAttribute('role', 'dialog');
		root.setAttribute('aria-modal', 'true');
		root.setAttribute('aria-label', 'Video player');
		root.style.cssText =
			'position:fixed;inset:0;z-index:2147483000;background:rgba(6,10,18,.8);' +
			'display:flex;align-items:center;justify-content:center;padding:4vmin 4vmin calc(4vmin + ' + FOOT_ROOM + 'px);' +
			'opacity:0;transition:opacity .18s ease;'; // fade-in (set to 1 after mount)
		const shell = document.createElement('div');
		// Size to the provider's native shape — a 16:9 box for YouTube/Vimeo, a tall
		// phone-shaped box for portrait video (TikTok, Instagram reels) so it isn't
		// letterboxed/cropped. Instagram is further auto-fit to its reported card height.
		const portrait = providerShape(href) === 'portrait';
		shell.style.cssText =
			'position:relative;' +
			(portrait
				? `width:min(92vw,420px);height:min(${SHELL_ROOM},760px);`
				: `width:min(92vw,960px);aspect-ratio:16/9;max-height:${SHELL_ROOM};`) +
			'border-radius:12px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.6);background:#000;' +
			// Centered "Loading…" shown until the player <iframe> is added (TikTok resolve).
			`display:grid;place-items:center;color:rgba(255,255,255,.7);font:500 14px/1.5 ${houseFont};`;
		shell.textContent = 'Loading…';
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.setAttribute('aria-label', 'Close video');
		btn.innerHTML = icon(16, CLOSE);
		// On the backdrop's corner, not inside the player: TikTok draws its logo and Instagram its menu in
		// the player's own top-right, and a button laid over either hides it and takes its taps.
		btn.style.cssText =
			'position:absolute;top:max(10px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:1;' +
			'width:34px;height:34px;border:0;border-radius:50%;cursor:pointer;display:grid;place-items:center;' +
			'background:rgba(0,0,0,.65);color:#fff;padding:0;';
		btn.addEventListener('click', (e) => { e.stopPropagation(); close(); });
		root.appendChild(btn);
		root.appendChild(shell);
		// Backdrop tap closes; a tap on the player/shell does not (it drives playback).
		// GHOST-CLICK GUARD (iOS): the tap that OPENS the modal is followed ~300ms later
		// by a synthesized `click` at the same coordinates — which now land on the
		// just-mounted backdrop, instantly dismissing it (the "shutter" + "kicked back to
		// edit" bug on the first tap). Ignore backdrop closes fired within 400ms of open;
		// the close button + Escape are separate handlers and stay live immediately.
		const openedAt = Date.now();
		root.addEventListener('click', (e) => {
			if (e.target !== root) return;
			if (Date.now() - openedAt < 400) return; // the opening gesture's ghost click
			close();
		});
		// Always-visible way out: a browser with its own tracker blocking (Firefox, Orion) can blank a third-party
		// player and the page cannot read the frame to tell. A real <a> the user taps opens the provider's own page.
		const providerLabel = providerFor(href)?.label || 'the site';
		const foot = document.createElement('div');
		foot.style.cssText =
			'position:absolute;inset-inline:0;bottom:max(10px,env(safe-area-inset-bottom));padding:0 16px;display:flex;' +
			`flex-direction:column;align-items:center;gap:4px;text-align:center;font:500 13px/1.35 ${houseFont};pointer-events:none;`;
		const note = document.createElement('div');
		note.setAttribute('role', 'status');
		note.style.cssText = 'color:#fff;display:none;max-width:min(92vw,420px);';
		foot.appendChild(note);
		if (/^https?:/i.test(href || '')) {
			const out = document.createElement('a');
			out.href = href;
			out.target = '_blank';
			out.rel = 'noreferrer noopener';
			out.textContent = `Not playing? Open on ${providerLabel}`;
			out.insertAdjacentHTML('beforeend', icon(14, OPENS_A_TAB));
			out.style.cssText = 'display:inline-flex;align-items:center;gap:6px;color:#fff;text-decoration:underline;text-underline-offset:3px;pointer-events:auto;';
			foot.appendChild(out);
		}
		root.appendChild(foot);

		const onKey = (e) => { if (e.key === 'Escape') close(); };
		const prevOverflow = document.documentElement.style.overflow;
		document.documentElement.style.overflow = 'hidden'; // lock background scroll

		// AUTO-FIT Instagram: its /embed/ page is a CARD (header + video + caption), whose
		// height varies per post, and it reports its own rendered height to the parent via
		// postMessage ({type:'MEASURE', details:{height}}). Size the shell to that height
		// (capped to the room above the footer) so the card fits with no letterbox. If the message never arrives
		// (or isn't Instagram), the fixed portrait box above stands. Origin-checked — we
		// only trust a height from instagram.com, never arbitrary cross-frame chatter.
		let onMessage = null;
		if (isInstagram(href)) {
			onMessage = (e) => {
				try {
					if (!modal || modal.root !== root) return;
					if (!ownsHost(rowFor('instagram'), new URL(e.origin).hostname)) return;
					const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
					const h = d && d.type === 'MEASURE' && d.details && Number(d.details.height);
					if (h && h > 0) shell.style.height = Math.min(Math.round(h), Math.round(window.innerHeight - 0.08 * Math.min(window.innerWidth, window.innerHeight) - FOOT_ROOM)) + 'px';
				} catch (_e) { /* ignore malformed / non-JSON messages */ }
			};
			window.addEventListener('message', onMessage, false);
		}

		modal = { root, onKey, prevOverflow, prevFocus, onMessage };
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(root);
		requestAnimationFrame(() => { if (modal && modal.root === root) root.style.opacity = '1'; });
		try { btn.focus(); } catch (_e) { /* focus best-effort */ }

		// Swap the "Loading…" shell for the real player <iframe> once we have a src.
		const mountPlayer = (src) => {
			if (!modal || modal.root !== root) return; // closed / replaced meanwhile
			shell.textContent = '';
			shell.style.color = ''; // drop the loading text color
			const player = document.createElement('iframe');
			player.src = src;
			player.title = 'Video player';
			player.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
			player.setAttribute('allowfullscreen', '');
			player.setAttribute('webkitallowfullscreen', ''); // legacy iOS Safari fullscreen
			player.referrerPolicy = 'strict-origin-when-cross-origin';
			player.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;display:block;';
			shell.appendChild(player);
			watchPlayerSignal(player);
		};

		// TikTok and Instagram players post a message to their parent as soon as they load. Hearing nothing from
		// our own frame means it did not load, whatever the cause: tracking protection, a content blocker, the
		// network. The page cannot name the cause, so the notice says "may". A late signal clears the notice.
		const watchPlayerSignal = (player) => {
			const key = providerFor(href)?.key;
			const isSignal = SIGNALS[key];
			if (!isSignal || !modal || modal.root !== root) return;
			const onSignal = (e) => {
				if (e.source !== player.contentWindow || !isSignal(e.data)) return;
				clearTimeout(modal.signalTimer);
				note.style.display = 'none';
			};
			window.addEventListener('message', onSignal, false);
			modal.onSignal = onSignal;
			modal.signalTimer = setTimeout(() => {
				note.textContent = `${providerLabel} didn't load. Your browser's tracking protection or a content blocker may be blocking it.`;
				note.style.display = 'block';
			}, SIGNAL_TIMEOUT_MS);
		};

		// Fallback shown IN the lightbox if we can't build a player (e.g. TikTok
		// oEmbed blocked in this browser). NOT an async `window.open` — iOS
		// popup-blocks a window.open outside the tap gesture, which reads as
		// "nothing happened". A real <a> the user taps IS a gesture → never blocked.
		const mountFallbackLink = () => {
			if (!modal || modal.root !== root) return;
			foot.remove(); // this card carries its own "Open on" link
			shell.textContent = '';
			// A card in the page's own palette, as tall as its words: no player is coming to fill the shell.
			shell.style.cssText = `position:relative;box-sizing:border-box;width:min(92vw,360px);display:grid;justify-items:center;gap:16px;padding:24px;border:1px solid ${house('border')};border-radius:12px;background:${house('bg')};color:${house('text-body')};font:400 16px/1.5 ${houseFont};text-align:center;`;
			const msg = document.createElement('div');
			msg.textContent = "Couldn't load the player here.";
			const a = document.createElement('a');
			a.href = href || '#';
			a.target = '_blank';
			a.rel = 'noreferrer noopener';
			a.textContent = 'Open on TikTok';
			a.insertAdjacentHTML('beforeend', icon(16, OPENS_A_TAB));
			a.style.cssText = `${HOUSE_BUTTON}background:${house('accent')};color:${house('on-accent')};`;
			shell.appendChild(msg);
			shell.appendChild(a);
		};

		if (direct) {
			mountPlayer(direct);
		} else {
			// TikTok: resolve the (short or canonical) link to its player src via oEmbed,
			// then swap in the iframe; on failure show the in-lightbox tap-through.
			resolveTikTokSrc(href).then((src) => {
				if (!modal || modal.root !== root) return;
				if (src) mountPlayer(src);
				else mountFallbackLink();
			});
		}
		return true;
	} catch (_e) {
		return false;
	}
}

/**
 * Can this host play a provider's embedded player? Not in the Feybon Studio desktop app: it is
 * served from `tauri://localhost`, so YouTube's player gets no web Referer and refuses to play
 * (error 153), and Vimeo's player opens frames of its own that the app's navigation lock sends to
 * the browser as stray tabs. There `play` declines, and the caller opens the video's page in a
 * tab, which the app hands to the default browser. Measured in the Linux app, 2026-12-12.
 *
 * This reads the app's marker itself rather than importing `isDesktop` from `lib/host.js`: the
 * import would put host.js in every route's eager bundle for one property read. A unit test holds
 * the two to the same answer.
 * @returns {boolean}
 */
export function playsEmbeddedVideo() {
	return typeof window === 'undefined' || !window.__TAURI_INTERNALS__;
}

/** The poster anchor under `el` when it belongs to the video plugin's own figure (not a plugin's drawing), else null. */
function ownPoster(el) {
	const a = el?.closest?.('a.video-poster[href]');
	if (!a) return null;
	return a.closest('figure.video-embed[data-feybon-media="video"]') && !a.closest('[data-feybon-plugin]') ? a : null;
}

/**
 * A tap the HOST caught, at viewport point (`clientX`, `clientY`), over a preview frame that
 * cannot receive it (see the header). If the point lands on a slide's `.video-poster`, play the
 * clip the way the in-frame guard would: in the parent lightbox, or, for a provider that cannot
 * embed, in a new tab — opened here, inside the tap, so a popup blocker lets it through.
 *
 * The frame may be CSS-scaled (and zoomed), so the point is mapped through `frameGeom` into the
 * frame's own layout coordinates before `elementFromPoint`. Returns true when the tap was a
 * poster tap and was handled, so the host can stop treating it as anything else.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} clientX
 * @param {number} clientY
 * @returns {boolean}
 */
export function tapVideoAt(frame, clientX, clientY) {
	try {
		// A frame the host has hidden (the load window, or parked behind a failed-render card) is
		// not what the reader tapped, whatever slide it still holds.
		if (!frame || frame.style.opacity === '0' || frame.style.pointerEvents === 'none') return false;
		const doc = frame.contentDocument;
		const g = frameGeom(frame);
		if (!doc || !g || !g.S) return false;
		const x = (clientX - g.fr.left) / g.S;
		const y = (clientY - g.fr.top) / g.S;
		// Only the video plugin's own figure, never one inside a plugin's drawing: that is hostile text, whatever classes it wears
		// (engineering/decisions/2026-10-16-media-plugins.md § 4.5, rule 3).
		const poster = ownPoster(doc.elementFromPoint(x, y));
		if (!poster) return false;
		const href = poster.getAttribute('href') || '';
		if (!/^https?:/i.test(href)) return false;
		if (!play(poster)) window.open(href, '_blank', 'noopener,noreferrer');
		return true;
	} catch (_e) {
		return false; // a torn-down or cross-origin frame has no poster to tap
	}
}

/**
 * Install the playback bridge on a preview iframe's window. Its link guard
 * (lib/core/frame-agents.mjs `linkGuardAgent`, the `data-agent="link"` tag) calls `window.__videoPlay(poster)` on a
 * `.video-poster` tap. Call after each srcdoc rewrite / load. Safe to call repeatedly.
 * @param {Window|null|undefined} win
 */
export function installVideoBridge(win) {
	if (win) win.__videoPlay = play;
}

/**
 * Mount the parent-hosted video overlay over a preview iframe. Thin wrapper over the
 * shared singleton so hosts with a single persistent frame (Playground, Drawing
 * Board) keep the { rebind, destroy } shape; `installVideoBridge` is the direct
 * entry for renderers that manage frames themselves (single-slide-render).
 * @param {object} o
 * @param {() => HTMLIFrameElement|null} o.getFrame  the live preview iframe
 * @returns {{ rebind: () => void, destroy: () => void }}
 */
export function createVideoOverlay({ getFrame }) {
	function rebind() {
		const frame = getFrame();
		installVideoBridge(frame?.contentWindow);
	}
	function destroy() {
		close();
		const frame = getFrame();
		const w = frame?.contentWindow;
		if (w && w.__videoPlay === play) { try { delete w.__videoPlay; } catch (_e) { w.__videoPlay = undefined; } }
	}
	return { rebind, destroy };
}
