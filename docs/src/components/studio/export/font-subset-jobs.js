// The two subsetting jobs the font-subset worker runs (font-subset-worker.js says why they run there, and nowhere on a page
// with the site's policy). A module of their own so test/integration/export/player-host-parity.test.js can run the very same
// jobs in its policy-free page and hold the Studio's bytes to the CLI's.
let face = null;
let player = null;
let colorReady = null;

async function wasmBytes(url, name) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
	return new Uint8Array(await res.arrayBuffer());
}

export function faceSubsetter() {
	face ||= (async () => {
		const [{ createFontSubsetter }, { default: url }] = await Promise.all([import('../../../../../lib/core/pdf-compose/font-subset.mjs'), import('harfbuzzjs/dist/harfbuzz-subset.wasm?url')]);
		return createFontSubsetter(await wasmBytes(url, 'harfbuzz-subset.wasm'));
	})();
	face.catch(() => { face = null; });
	return face;
}

function playerFonts() {
	player ||= (async () => {
		const [mod, { default: url }] = await Promise.all([import('@/playground/player-fonts.generated.js'), import('harfbuzzjs/dist/harfbuzz-subset.wasm?url')]);
		mod.setSubsetWasm(await wasmBytes(url, 'harfbuzz-subset.wasm'));
		return mod;
	})();
	player.catch(() => { player = null; });
	return player;
}

export async function subsetPlayer(html, fonts) {
	const mod = await playerFonts();
	// The color build (lib/fonts/hb/README.md) cuts the emoji font: fetched only when the page carries that font and the
	// policy cuts it. Without it the emoji slices ship whole (the cut is skipped per face), never blank.
	if (fonts?.emoji === 'exact' && /Noto Color Emoji/.test(html)) {
		colorReady ||= (async () => {
			const { default: url } = await import('../../../../../lib/fonts/hb/hb-subset-color.wasm?url');
			mod.setColorWasm(await wasmBytes(url, 'hb-subset-color.wasm'));
		})();
		try {
			await colorReady;
		} catch {
			colorReady = null;
		}
	}
	return mod.subsetEmbeddedFonts(html, fonts);
}
