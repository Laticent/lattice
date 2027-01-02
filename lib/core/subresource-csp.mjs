/**
 * lib/core/subresource-csp.mjs
 *
 * THE ONE remote-subresource policy, shared by every Feybon document that renders a deck it
 * did not write (HARD RULE #1). Two callers today, in two trees:
 *
 *   · `docs/src/playground/preview-csp.js` — the docs-site preview frames (#1753).
 *   · `feybon.js` — the CLI's LIVE HTML exports: the `.html` deliverable, the
 *     `--fluid` viewer, and the `.html` sidecar written beside a pdf/pptx/png.
 *
 * They were one hand-kept copy away from disagreeing, and a policy that differs between the
 * surface an author previews on and the file their reader opens is the exact divergence the
 * preview record exists to remove.
 *
 * ── What it is for ────────────────────────────────────────────────────────────
 * A deck can make its host document fetch an arbitrary external URL on OPEN, with no
 * interaction — a tracking beacon leaking the viewer's IP and User-Agent and confirming they
 * opened it. Measured through FULLY-SANITIZED slide HTML: a markdown `![](https://…)`, an
 * inline `style="background-image:url(…)"`, a raw `<img>` and a Mermaid node label all fire
 * the identical request. Not a sanitizer hole — `sanitize-slide-html.mjs` keeps inline `style`
 * deliberately, because the engine emits `url()` for backgrounds and logo masks, and a
 * resource load is not script execution. HARD RULE #22's threat model is script → key theft;
 * this is a different harm with its own record.
 *
 * ── The policy is deliberately narrow, and the omissions are the design ───────
 * There is NO `default-src`, so script, style and worker loading are exactly as unrestricted
 * as they were — this cannot break Mermaid, KaTeX or the runtime by starving a directive
 * nobody enumerated. What is listed is only what a DECK can aim at a remote host:
 *   · img-src    — the beacon proper: markdown images, raw <img>, `url()` in an inline style.
 *   · media-src  — <video>/<audio> survive sanitization (only script/iframe/object/embed are
 *                  forbidden), so they are the same vector with a different tag.
 *   · font-src   — a deck's front-matter `style:` can carry `@font-face { src: url(…) }`.
 *   · connect-src — the document's own origin only, and `blob:` on a live page (see the policy below).
 *   · object-src, base-uri, form-action — closed; nothing in a rendered deck
 *     needs them, and each is an exfiltration route on its own.
 * `data:` and `blob:` stay open throughout: both are same-document payloads that reach no
 * network, and the Studio's image handling depends on them.
 *
 * ── It works on `file://`, which is the part worth measuring rather than assuming ──
 * A CLI export is opened from disk, where `'self'` is an opaque origin and the obvious fear is
 * that it blocks the deck's own local assets. Measured in Chromium on a real export carrying
 * one local image, one remote image and KaTeX math:
 *
 *   | policy                        | remote img | local ./x.png | KaTeX faces |
 *   |-------------------------------|-----------:|--------------:|------------:|
 *   | none                          |          1 |         loads |          20 |
 *   | this one                      |      **0** |     **loads** |      **20** |
 *
 * KaTeX matters because its stylesheet is loaded from a DIFFERENT directory than the deck and
 * pulls its own faces relative to itself; both still resolve, and `.katex` renders at an
 * identical width. No `file:` source token is needed.
 *
 * MEASURED IN ALL THREE ENGINE FAMILIES — Blink, Gecko and WebKit — because `file://` origin
 * rules are engine-specific and a Chromium-only measurement would not carry. WebKit is the
 * strict one and therefore the one that matters: it enforces `img-src` AND `font-src` on a
 * same-document `file://` load, and under this policy it still renders the deck's own image and
 * lays the math out in the real KaTeX faces. Gecko enforces neither on `file://` subresources,
 * so its run confirms the remote fetch is refused and nothing about the cost.
 * Pinned by `docs/e2e/export-subresource-engines.spec.ts` on the `gecko` and `webkit-tablet`
 * projects. Still UNVERIFIED on Safari ITSELF (HARD RULE #23) — Playwright's WebKit is a WebKit
 * build, not the shipping browser.
 *
 * See engineering/decisions/2026-09-01-preview-remote-subresource-posture.md and
 * 2026-09-01-export-remote-subresource-posture.md.
 */

// Same-document sources only. Neither reaches the network.
const SELF_SOURCES = "'self' data: blob:";

/**
 * The policy string, without the `<meta>` wrapper.
 *
 * @param {object} [opts]
 * @param {Iterable<string>} [opts.assetUrls] the plugin stylesheets this document links (lib/plugins/plugin-assets.mjs),
 *   when one comes from a remote origin — that ORIGIN is allowed for fonts, since a sheet's faces are relative to the
 *   sheet (KaTeX's are). Derived rather than hard-coded: these URLs are call-site parameters, so a surface pointing at a
 *   different mirror must not silently lose its glyphs. A relative or `file://` path needs nothing here — `'self'`
 *   already covers it, measured above.
 * @param {Iterable<string>} [opts.webOrigins] web origins the READER chose to load images and
 *   media from ("load them?", trio follow-up 11). Only these join `img-src` and `media-src`;
 *   anything not shaped exactly like an origin is dropped. Fonts, connections and the rest
 *   stay closed: the choice is about pictures.
 * @param {Array<{origin: string}>} [opts.blocked] the render's refused web references
 *   (`blockWebImages(...).blocked`). A host with a refused subdomain gets no wildcard; see
 *   `webSources`.
 * @param {Iterable<string>} [opts.fontOrigins] the host's OWN origin(s), named because a `srcdoc` frame's `'self'` is not the
 *   site's origin in Firefox: they join `font-src`, `img-src` and `media-src` (the site's own faces and its own pictures).
 * @param {boolean} [opts.livePage] the page reads picture files itself: it may fetch its `blob:` pictures, and the site by name
 * @returns {string}
 */
// A web origin exactly as `new URL(…).origin` writes it, and nothing else: a value with a
// space, a `;` or a quote would add a source or a whole directive to the policy.
// An underscore is legal in a host name the URL parser accepts (`my_host.example`), and CSP
// source expressions allow it; dropping it would leave "Load them" saying loaded while blocked.
const ORIGIN = /^https?:\/\/(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;

/**
 * The allowed web origins that are well-formed, deduplicated, as a policy suffix (` a b`) —
 * each with its own SUBDOMAINS (`https://*.a.com`) unless this render refused one of them.
 *
 * CSP checks every REDIRECT hop against the list, and image hosts routinely answer from a CDN
 * subdomain: `https://picsum.photos/…` 302s to `https://fastly.picsum.photos/…`. With only the
 * exact origin listed, the reader tapped "Load", the strip said "Showing images from
 * picsum.photos", and the browser refused the second hop — an empty panel that looked like a
 * broken image. The redirect target cannot be learned in advance: the Location of a
 * cross-origin redirect is readable only with CORS, which most image hosts do not send.
 *
 * Subdomains, and nothing wider, because the site the reader allowed is the one that owns
 * them: it names no new party. A redirect to an UNRELATED domain (a short link to a file host,
 * a sibling like `source.unsplash.com` -> `images.unsplash.com`) is still refused, since
 * widening to a "registrable domain" needs the public-suffix list — without it
 * `*.github.io` would admit every other user's site. An IP literal or a single-label host has
 * no subdomains to add.
 *
 * `blocked` IS LOAD-BEARING. The markup rewrite (`blockWebImages`) matches the EXACT origin, but
 * three spellings it cannot rewrite — an escaped `url()`, an `image-set()` string, a Mermaid
 * `img:` — are refused only by this policy. A wildcard would let such a reference to
 * `beacon.a.com` load while the strip still counted it as blocked. So a host whose subdomain
 * this render REFUSED keeps its exact origin only: the author's own markup can never ride the
 * widening, and only where an allowed server redirects is widened.
 */
function subdomainSource(o) {
	const m = /^(https?):\/\/([^/:[\]]+)(:\d+)?$/.exec(o);
	if (!m || !m[2].includes('.') || /^[\d.]+$/.test(m[2])) return null;
	return { source: `${m[1]}://*.${m[2]}${m[3] || ''}`, host: m[2] };
}

// HOST ONLY, deliberately: scheme and port are not compared. CSP lets an `http:` source match
// an `https:` URL, so `http://*.a.com` admits `https://beacon.a.com`, and a refused reference on
// any scheme or port below the host must withhold the wildcard. Over-withholding costs a
// redirect; under-withholding is the hole this guard exists to close.
function refusedBelow(sub, blocked) {
	for (const b of blocked || []) {
		const m = /^[a-z][a-z0-9+.-]*:\/\/([^/:[\]]+)/i.exec(String(b?.origin ?? b ?? ''));
		if (m && m[1].toLowerCase().endsWith(`.${sub.host}`)) return true;
	}
	return false;
}

function webSources(webOrigins, blocked) {
	const ok = [...new Set([...(webOrigins || [])].map(String))].filter((o) => ORIGIN.test(o));
	const out = [];
	for (const o of ok) {
		out.push(o);
		const sub = subdomainSource(o);
		if (sub && !refusedBelow(sub, blocked)) out.push(sub.source);
	}
	return out.length ? ` ${[...new Set(out)].join(' ')}` : '';
}

/**
 * The web half of the policy as a string, for a host that PATCHES a live document: the policy
 * sits in `<head>` and a patch never rewrites it, so a patch must be refused whenever this
 * changes — an edit that adds a refused subdomain reference has to take its wildcard away.
 *
 * @param {Iterable<string>} webOrigins  as `subresourceCspPolicy`
 * @param {Array<{origin: string}>} [blocked]  this render's `blockWebImages(...).blocked`
 * @returns {string}
 */
export function webPolicySig(webOrigins, blocked = []) {
	return webSources(webOrigins, blocked);
}

/** A nonce this module will put in a policy: base64 or base64url, at least 16 characters. */
const NONCE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;

/**
 * THE OPT-IN SCRIPT POLICY (studio-byok-key-lifecycle §4, follow-up 3048-p5). With a
 * `scriptNonce`, the policy gains
 *
 *     script-src 'nonce-<n>' 'strict-dynamic' <origins>
 *
 * which refuses every INLINE EVENT HANDLER (`onerror=`, `ontoggle=`…), every `javascript:` URL
 * and every `<script>` the PARSER meets without the nonce, whatever the sanitizer let through.
 * The document's own scripts carry the nonce; `'strict-dynamic'` then trusts whatever they insert
 * (the runtime adds dagre, plugin data and drawn libraries with `createElement('script')`), so no
 * library URL has to be listed. A script the parser meets in slide markup cannot know the nonce:
 * it is random per page load. It is NOT hidden from the page: browsers hide `nonce` from CSS and
 * `getAttribute` only under a policy sent as an HTTP header, and this one is a `<meta>` (measured in
 * Chromium, Gecko and WebKit). So author CSS that can reach an allowed image host could leak it a
 * character at a time; the nonce then helps a LATER injection in the same page load, not this one.
 * Recorded in the lifecycle note §4.
 * NO HOST SOURCES BESIDE IT. They used to ride along "as a fallback for a browser without
 * `'strict-dynamic'`", and there is no such browser among the ones this site runs on (Chrome 52,
 * Firefox 52 and Safari 15.4 all honor it; the site already needs `light-dark()`, Safari 17.5). So
 * every supported engine dropped them, and Gecko said so on every preview render: "Ignoring
 * 'https://feybon.com' within script-src: 'strict-dynamic' specified" (owner report, 2026-12-14).
 * Removing a source only narrows the policy: in a browser that ignored `'strict-dynamic'` the
 * runtime's inserted scripts would now be refused, which fails closed.
 * `'unsafe-eval'` IS allowed: function-plot's library compiles with `new Function`, and the runtime
 * loads it into this frame when the draw host's sandbox is down. It lets an already-running script
 * call eval; it does not let markup run, which is what this policy is for. Never `'unsafe-inline'`.
 * Without a nonce the policy has no `script-src` at all, as before: every other caller is unchanged.
 */
function scriptSources(scriptNonce) {
	if (!scriptNonce || !NONCE.test(String(scriptNonce))) return [];
	return [`script-src 'nonce-${scriptNonce}' 'strict-dynamic' 'unsafe-eval'`];
}

export function subresourceCspPolicy({ assetUrls = [], webOrigins = [], blocked = [], fontOrigins = [], livePage = false, scriptNonce = '' } = {}) {
	const web = webSources(webOrigins, blocked);
	// The host's OWN origin, named: a `srcdoc` frame's `'self'` is not the site's origin in Firefox, which blocked every
	// self-hosted face (text, emoji, Feybon Icons) in the Studio's preview. Only an exact origin passes (`ORIGIN`).
	const origins = new Set([...(fontOrigins || [])].map(String).filter((o) => ORIGIN.test(o)));
	for (const assetUrl of assetUrls || []) {
		try {
			// Only an http(s) URL contributes an origin. A relative/same-origin path is already
			// covered by 'self', and a malformed value must not throw a document away.
			const u = new URL(String(assetUrl), 'https://placeholder.invalid');
			if (/^https?:$/.test(u.protocol) && u.hostname !== 'placeholder.invalid') origins.add(u.origin);
		} catch { /* not a URL — 'self' still covers a relative path */ }
	}
	const fontOrigin = [...origins].map((o) => ` ${o}`).join('');
	// The host's own origin for pictures too, for the same Firefox reason: its `'self'` in a `srcdoc` frame did not cover the
	// site, so every picture the site serves (the `sample:` photos) drew nothing in the Studio's preview, and a `bleed` slide had
	// no photo to read its ink from (#3132). The host's OWN origin only: KaTeX's mirror is a font host, never a picture host.
	const own = [...new Set([...(fontOrigins || [])].map(String).filter((o) => ORIGIN.test(o)))].map((o) => ` ${o}`).join('');
	return [
		`img-src ${SELF_SOURCES}${own}${web}`,
		`media-src ${SELF_SOURCES}${own}${web}`,
		`font-src 'self' data:${fontOrigin}`,
		// A live page may READ what it may already SHOW of its own: the site's files, by name for the Firefox reason above, and its
		// `blob:` pictures. An SVG's exact shape is in its text, and every browser rounds it another way (#4887). No other site.
		`connect-src 'self'${livePage ? `${own} blob:` : ''}`,
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		...scriptSources(scriptNonce),
	].join('; ');
}

/**
 * The `<meta http-equiv="Content-Security-Policy">` tag. Emit it FIRST in `<head>`, before any
 * content: a CSP meta governs only what the parser has not already reached, so a link above it
 * is already in flight.
 *
 * @param {object} [opts] see `subresourceCspPolicy`
 * @returns {string}
 */
export function subresourceCspMeta(opts) {
	return `<meta http-equiv="Content-Security-Policy" content="${subresourceCspPolicy(opts)}">`;
}

export default subresourceCspMeta;
