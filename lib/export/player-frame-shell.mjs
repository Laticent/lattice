/**
 * lib/export/player-frame-shell.mjs — how the Studio opens an assembled player in a frame on a page with a strict policy.
 *
 * The Studio's Webpage export prunes the player's CSS and fonts against a laid-out copy of the player itself, in a
 * same-origin frame (docs/src/components/studio/player-prune-browser.ts; the kernel is lib/export/player-prune.js, shared
 * with the CLI). The player is ONE document with one inline script built per deck (player-core.mjs `assemblePlayer`), and
 * the probes must see the DOM that script makes, as the CLI's do. Written as `srcdoc`, the frame inherits the page's
 * policy (docs/scripts/csp.mjs), which admits only the hashes of the page's own scripts: the player's script was refused,
 * and the prune measured a player that never ran. A `data:` or `blob:` document inherits the same way.
 *
 * So the frame loads THIS shell from the site, beside the runtime, and the page writes the player into it with
 * `document.open()` + `write()` + `close()`. A document loaded from a URL starts with no policy but its own, and the
 * shell's own policy is kept across `document.open()`, so the player runs under two: the shell's and the one the player
 * carries (player-seal.mjs `playerCsp`, which pins its script by hash and loads nothing from the network). The shell's is
 * the looser of the two in every directive the player uses and closes the rest, so what runs is exactly what the
 * exported file allows itself, and nothing the page's policy would refuse for it. Measured 2026-12-11 in Chromium,
 * WebKit and Gecko: the hashed script runs, an unhashed one is refused, a srcdoc of the same document runs nothing.
 *
 * Unlike the code sandbox's shell (lib/packages/sandbox-shell.mjs) the frame keeps the site's origin, because the prune
 * reads its document from the page; and the shell has NO script. Only a page on the site's origin can write into it
 * (any other origin is refused its document by the browser), so framing it elsewhere gets an empty page. The guard is
 * therefore the WRITER's: `playerPolicyOk` refuses a document that does not carry the player's own strict policy,
 * because the shell's `script-src` alone admits any inline script.
 */

/** The shell's file name, beside `lattice-runtime.js` in the versioned asset directory. */
export const PLAYER_FRAME_FILE = 'lattice-player-frame.html';

/**
 * The shell's own policy: loose only where the player's own policy is the narrower one (`script-src`, `style-src`,
 * `img-src`, `font-src`, `media-src`), closed everywhere else. It names no network source at all: the player's pictures,
 * fonts and audio are `data:` or `blob:`, and a prune runs offline, as the CLI's does.
 */
export const PLAYER_FRAME_CSP = [
	"default-src 'none'",
	"script-src 'unsafe-inline'",
	"style-src 'unsafe-inline'",
	'img-src data: blob:',
	'font-src data:',
	'media-src data: blob:',
	"connect-src 'none'",
	"frame-src 'none'",
	"child-src 'none'",
	"worker-src 'none'",
	"object-src 'none'",
	"manifest-src 'none'",
	"form-action 'none'",
	"base-uri 'none'",
].join('; ');

/** The text of `lattice-player-frame.html`, staged by docs/scripts/sync-playground-assets.mjs. */
export function playerFrameShellHtml() {
	return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PLAYER_FRAME_CSP}"><meta name="robots" content="noindex"></head><body></body></html>\n`;
}

const POLICY_META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/i;
const HEAD_PREFIX = /^\s*<!doctype html>\s*<html\b[^<>]*>\s*<head>\s*(?:<meta\b[^<>]*>\s*)*$/i;
const HASH_SOURCE = /^'sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}'$/;

/**
 * Does `html` carry the player's own strict policy, ahead of any script? The shell admits any inline script, so a
 * document written into it is only as strict as its own policy: that policy must open the head, ahead of everything
 * but other meta tags (a policy applies only as a child of <head>, and only to what the parser meets after it), deny by default, and admit scripts by hash alone, with no
 * `script-src-elem` / `script-src-attr` to override that. A character reference (`&`) is refused outright: the browser
 * decodes it before it reads the policy, and the player writes none (player-seal.mjs `escapeAttr` leaves `'` alone).
 * @param {string} html
 * @returns {boolean}
 */
export function playerPolicyOk(html) {
	if (typeof html !== 'string') return false;
	const m = POLICY_META.exec(html);
	if (!m) return false;
	// The browser applies a policy meta only as a child of <head>. A tag the parser reads as text (in a comment, a
	// <title>, a <template>) or meets in <body> is not a policy at all, so the one this reads must open the document:
	// nothing before it but the doctype, <html>, <head> and other <meta> tags, as player-seal.mjs writes it.
	if (!HEAD_PREFIX.test(html.slice(0, m.index))) return false;
	const policy = m[1];
	if (policy.includes('&')) return false;
	const directives = new Map();
	for (const part of policy.split(';')) {
		const [name, ...sources] = part.trim().split(/\s+/);
		if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
	}
	if (directives.has('script-src-elem') || directives.has('script-src-attr')) return false;
	const def = directives.get('default-src');
	if (def?.length !== 1 || def[0] !== "'none'") return false;
	const scripts = directives.get('script-src');
	return !!scripts?.length && scripts.every((s) => HASH_SOURCE.test(s));
}
