// The glyph subsetters, off the page (font-subset-pool.js is the page's side).
//
// WHY A WORKER. HarfBuzz's subsetter needs a WOFF2 decoder, and both decoders the exports use (woff2-encoder for the
// PDF and the editable office files, wawoff2 inside `subset-font` for the Webpage player) are Emscripten builds whose
// bindings make functions from strings (`Function(...)`). The Studio page carries a strict policy with no 'unsafe-eval'
// (docs/scripts/csp.mjs), so on the page that decode is refused: the PDF quietly drew its text as pictures, the
// PowerPoint export hung at "Embedding fonts…", and the Webpage player shipped every face whole. A worker loaded from
// the site's own URL starts with no policy of its own (a <meta> policy reaches only its document; a blob: worker would
// inherit it), so the same code runs here unchanged. Measured 2026-11-17 in Chromium, WebKit and Gecko
// (followups.d/3277-p1-csp-remaining-pages.md, EVAL).
//
// Two jobs, each loading only its own code:
//   `face`   — one face, subset to the characters and the weight asked for (lib/core/pdf-compose/font-subset.mjs): the
//              composed PDF and Calco's editable office files.
//   `player` — every embedded face in an assembled Webpage player (lib/export/player-fonts.js `subsetEmbeddedFonts`),
//              the CLI's own subsetter, bundled to player-fonts.generated.js.
import { faceSubsetter, subsetPlayer } from './font-subset-jobs.js';

self.onmessage = async (e) => {
	const { id, job } = e.data;
	try {
		if (job === 'face') {
			const { font, text, axes, features } = e.data;
			const bytes = await (await faceSubsetter())(font, text, axes, features);
			self.postMessage({ id, bytes }, [bytes.buffer]);
		} else if (job === 'player') {
			const out = await subsetPlayer(e.data.html, e.data.fonts);
			self.postMessage({ id, html: out.html, applied: out.applied, saved: out.saved });
		} else {
			throw new Error(`font-subset worker: unknown job ${job}`);
		}
	} catch (err) {
		// `failed`, not `error`: one face that will not subset is that job's failure, not the worker's. An `error` breaks
		// the whole pool (worker-pool.js), and every later face in the export would lose its subset with it.
		self.postMessage({ id, failed: String(err?.message || err) });
	}
};
