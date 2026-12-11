// The page's side of the glyph subsetters (font-subset-worker.js, which says why they cannot run on the page).
//
// One worker, shared by the PDF, the editable office files and the Webpage player, started on first use and ended 10 s
// after the last job (docs/src/lib/worker-pool.js, the export pictures' machinery). There is NO main-thread fallback, on
// purpose: on the page the decoder is refused by the policy, so a fallback could only fail later and slower, and loading
// the decoder from the page would cost the page its policy (docs/scripts/csp.mjs counts every module a page can load).
// A broken worker fails each caller's job, and each caller already has a safe outcome for that: a PDF face's words go
// to the picture, an office face is left to the system font, and the player's faces ship whole.
import { createSharedPool, createWorkerPool } from '../../../lib/worker-pool.js';

/** One face, or one whole player's faces, takes well under this; a worker silent this long is gone (a phone kills workers under memory pressure without an error event). */
const SUBSET_DEADLINE_MS = 120_000;

const shared = createSharedPool(() =>
	createWorkerPool({
		spawn: () => new Worker(new URL('./font-subset-worker.js', import.meta.url), { type: 'module', name: 'lattice-font-subset' }),
		size: 1,
		deadlineMs: SUBSET_DEADLINE_MS,
		label: 'font subset',
		afterBreak: 'fonts it would have cut are left whole or drawn by the system',
	}),
);

const NO_WORKER = 'font subset: no worker to run it';

/**
 * A face subset to `text` (null keeps every character) and pinned to `axes`, as TrueType: lib/core/pdf-compose/font-subset.mjs
 * `createFontSubsetter`'s subsetter, run in the worker. The font's bytes are copied, not moved, so a caller may reuse them.
 * @param {Uint8Array} font
 * @param {string | null} text
 * @param {Record<string, number>} [axes]
 * @param {string[]} [features]
 * @returns {Promise<Uint8Array>}
 */
export async function subsetFace(font, text, axes = {}, features = []) {
	const out = await shared.use((p) => p.run(() => ({ message: { job: 'face', font, text, axes, features } })));
	if (!('value' in out)) throw new Error(NO_WORKER);
	// This face would not subset; the caller handles it alone, as it did when the subsetter ran on the page.
	if (out.value.failed) throw new Error(out.value.failed);
	return out.value.bytes;
}

/**
 * Every embedded face in an assembled player, subset to what the deck draws (lib/export/player-fonts.js
 * `subsetEmbeddedFonts`). Resolves with the page unchanged (`applied: false`) when the worker cannot run it.
 * @param {string} html
 * @param {{ text: string, emoji: string }} [fonts]
 * @returns {Promise<{ html: string, applied: boolean, saved: number }>}
 */
export async function subsetPlayerFonts(html, fonts) {
	const out = await shared.use((p) => p.run(() => ({ message: { job: 'player', html, fonts } })));
	if (!('value' in out) || out.value.failed) return { html, applied: false, saved: 0 };
	const { html: subset, applied, saved } = out.value;
	return { html: subset, applied, saved };
}
