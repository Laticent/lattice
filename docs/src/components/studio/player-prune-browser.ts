// The Studio's PAGE for the self-contained player's CSS + font prune, and its glyph subsetter.
//
// The prune orchestration (which probes run, the computed-style gate, the identical-file font
// merge, the guarded re-wrap) is ONE kernel shared with the CLI: `prunePlayerHtml` in
// lib/export/player-prune.js, bundled to player-prune.generated.js (HARD RULE #1). Until
// 2026-10-16 this file carried a hand-written twin of it; now it supplies only what a browser
// host must: an offscreen, laid-out, same-origin iframe holding the assembled player, where the
// kernel's probes run in-process against the frame's document
// (engineering/decisions/2026-10-16-player-as-library-audit.md §11).
//
// ON A PAGE WITH A POLICY the frame loads the player frame shell and the player is written into it
// (lib/export/player-frame-shell.mjs): a srcdoc frame inherits the page's policy, which refuses the
// player's per-deck script, and the probes must see the DOM that script makes, as the CLI's do.
//
// It also hands `assemblePlayer` the same `subsetEmbeddedFonts` the CLI uses, so a Studio export
// glyph-subsets its fonts like a CLI export does (before, every kept face shipped whole). That one
// runs in the font-subset worker (export/font-subset-worker.js), not here: its woff2 codec builds
// functions from strings, which the page's policy refuses.
//
// The prune bundle (css-tree) is heavy, so this module loads on demand, only when the author
// exports a webpage, never on the initial Studio load.
import { engineBase, sameOriginAsset } from '@/lib/engine-base';
import { writeSrcdoc } from '@/lib/srcdoc-write.js';
import { prunePlayerHtml } from '@/playground/player-prune.generated.js';
import { PLAYER_FRAME_FILE, playerPolicyOk } from '../../../../lib/export/player-frame-shell.mjs';
import { subsetPlayerFonts } from './export/font-subset-pool.js';

export type PruneResult = {
	html: string;
	applied: boolean;
	gateFailed?: boolean;
	saved?: number;
	keptRules?: number;
	totalRules?: number;
	fontApplied?: boolean;
	fontSaved?: number;
	fontsKept?: number;
	fontsTotal?: number;
	fontsMerged?: number;
};

type Probe = (arg: unknown, doc?: Document) => unknown;

/**
 * Does the page carry a policy its srcdoc frames would inherit? The same test as sandbox-shell.mjs `pageHasPolicy`,
 * written here rather than imported: importing it split that module out of the draw host's chunk into one of its own,
 * which the Studio's offline warm-up does not fetch, and the reading view failed offline (studio-warm-offline.spec.ts).
 */
const pageHasPolicy = (doc: Document) => !!doc.querySelector('meta[http-equiv="Content-Security-Policy" i]');

/** How long the frame may take to open; on a stall the export ships the full player rather than prune against less. */
const OPEN_MS = 15000;

/** Settle `true` when `ready` fires, `false` after `ms`. */
function within(ms: number, ready: (done: () => void) => void): Promise<boolean> {
	return new Promise<boolean>((res) => {
		const t = window.setTimeout(() => res(false), ms);
		ready(() => {
			window.clearTimeout(t);
			res(true);
		});
	});
}

/**
 * Open `html` in `frame`, appended to `host`, laid out with its own script run. Resolves false when it did not open in
 * time, or when the page has a policy and the document is not one the shell may take (`playerPolicyOk`).
 */
async function openPlayerFrame(frame: HTMLIFrameElement, html: string, host: HTMLElement): Promise<boolean> {
	// No policy on the page (a dev server, a test page): srcdoc inherits nothing, and needs no network.
	if (!pageHasPolicy(document)) return within(OPEN_MS, (done) => {
		frame.addEventListener('load', done, { once: true });
		writeSrcdoc(frame, html, host);
	});
	const base = engineBase();
	const shell = base ? sameOriginAsset(base, PLAYER_FRAME_FILE) : null;
	if (!shell || !playerPolicyOk(html)) return false;
	const deadline = Date.now() + OPEN_MS;
	const shellLoaded = await within(OPEN_MS, (done) => {
		frame.addEventListener('load', done, { once: true });
		frame.src = shell.href;
		host.appendChild(frame);
	});
	const doc = frame.contentDocument;
	if (!shellLoaded || !doc) return false;
	// `document.open()` drops every listener the document had, and the frame fires no second `load` for a written
	// document (measured in all three engines), so readiness is the written document's own `readyState`, listened for
	// after the open.
	return within(Math.max(0, deadline - Date.now()), (done) => {
		doc.open();
		doc.addEventListener('readystatechange', () => {
			if (doc.readyState === 'complete') done();
		});
		doc.write(html);
		doc.close();
		if (doc.readyState === 'complete') done();
	});
}

/**
 * Prune the assembled player HTML against an offscreen render of itself. Returns the pruned
 * HTML (or the original, `applied:false`, when there is nothing to prune, the gate fails or a
 * dependency is missing). Never throws on a frozen artifact.
 */
export async function prunePlayerInBrowser(playerHtml: string): Promise<PruneResult> {
	return prunePlayerHtml(playerHtml, async (html: string) => {
		// Laid out (not display:none, or fonts never load), at real dimensions so Present lays
		// out, invisible and inert.
		const host = document.createElement('div');
		host.dataset.playerPrune = 'scratch';
		host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1280px;height:720px;overflow:hidden;opacity:0;pointer-events:none;';
		const frame = document.createElement('iframe');
		frame.setAttribute('aria-hidden', 'true');
		frame.style.cssText = 'width:1280px;height:720px;border:0;';
		// The frame joins the page only once its `srcdoc` is set (`writeSrcdoc`), the order in which Firefox gives a srcdoc
		// document the page's service worker (engineering/decisions/2026-11-12-gecko-srcdoc-rewrite-controller.md §4).
		document.body.appendChild(host);
		// On a pathological stall, FAIL SAFE (ship the full player) rather than prune against an
		// under-rendered frame, as the CLI aborts on a load timeout. srcdoc parses its DOM
		// synchronously, so this only guards a stuck subresource load, e.g. the base64 fonts.
		const loaded = await openPlayerFrame(frame, html, host);
		const doc = frame.contentDocument;
		if (!loaded || !doc) {
			host.remove();
			return null;
		}
		return {
			run: async (probe: Probe, arg: unknown) => probe(arg, doc),
			close: () => host.remove(),
		};
	}) as Promise<PruneResult>;
}

/**
 * The `subsetFonts` capability for `assemblePlayer`: the CLI's own subsetter, run in the
 * font-subset worker. Any trouble there ships the fonts whole, as the CLI does when
 * `subset-font` is not installed.
 */
export function subsetFontsInBrowser(html: string, fonts?: { text: string; emoji: string }): Promise<{ html: string; applied: boolean; saved: number }> {
	return subsetPlayerFonts(html, fonts);
}
