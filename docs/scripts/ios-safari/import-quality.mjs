/**
 * The import quality probe's Node half (PROBE=import-quality; the page half is import-quality-probe.js), shared by
 * run.mjs (Mobile Safari in the iOS Simulator) and probe.selftest.mjs (Playwright WebKit), so both judge alike.
 *
 * `inputs()` writes the two JPEGs the page imports, with lastra's own encoder so their quality is exact: a loose one
 * (q98) and a tight one (q60), of the same photo-like picture docs/e2e/web-images.spec.ts uses. `judge(result)` reads
 * each STORED copy's quality with lastra `jpegQuality` and holds it to the owner's picture policy (2026-12-12, #3581):
 * readable, at most min(its own, 90), and no bigger than the input. Apple's encoder writes its own tables, so "at most"
 * is the claim, not an exact number; the read values go in the step details for the card.
 *
 * lastra is imported from its TypeScript source: Node 22 strips the types, and its dist/ is a build artifact.
 */
import { encodeJpeg } from '../../src/lib/lastra/jpeg.ts';
import { jpegQuality } from '../../src/lib/lastra/read.ts';

const W = 640;
const H = 480;

function photoPixels() {
	const px = new Uint8Array(W * H * 4);
	for (let y = 0; y < H; y++)
		for (let x = 0; x < W; x++) {
			const i = (y * W + x) * 4;
			px[i] = (x * 0.4 + Math.sin(y / 9) * 40 + 80) & 255;
			px[i + 1] = (y * 0.45 + Math.cos(x / 13) * 30 + 60) & 255;
			px[i + 2] = ((x + y) * 0.2 + ((x * y) % 17) * 3) & 255;
			px[i + 3] = 255;
		}
	return px;
}

/** The two inputs, as the page wants them: [{ name, b64, q, bytes }]. */
export function inputs() {
	const px = photoPixels();
	return [
		{ name: 'Loose.jpg', q: 98 },
		{ name: 'Tight.jpg', q: 60 },
	].map(({ name, q }) => {
		const buf = Buffer.from(encodeJpeg(px, W, H, q));
		return { name, q, bytes: buf.length, b64: buf.toString('base64') };
	});
}

/** The page's result, with the policy steps added and `ok` set from all of them. Strips the bytes from the result. */
export function judge(result, ins) {
	const steps = [...(result.steps || [])];
	const check = (name, pass, detail) => steps.push({ name, pass: !!pass, detail: String(detail ?? '') });
	if (result.ok) {
		for (const input of ins) {
			const key = input.name.replace(/\.jpe?g$/i, '').toLowerCase();
			const got = result.stored?.[key];
			if (!got) {
				check(`${key}: stored`, false, 'no stored copy came back');
				continue;
			}
			const q = jpegQuality(new Uint8Array(Buffer.from(got.b64, 'base64')));
			const cap = Math.min(input.q, 90);
			check(`${key}: stored as a JPEG`, got.mime === 'image/jpeg', got.mime);
			check(`${key}: its quality reads`, q !== null, `input q${input.q}, stored q${q}`);
			check(`${key}: stored at quality ${cap} or less`, q !== null && q <= cap, `input q${input.q} ${input.bytes} B → stored q${q} ${got.bytes} B (${got.original ? 'original kept' : 're-saved'})`);
			check(`${key}: no bigger than it came`, got.bytes <= input.bytes, `${got.bytes} B ≤ ${input.bytes} B`);
			delete got.b64;
		}
	}
	const failed = steps.filter((s) => !s.pass);
	return { ...result, steps, ok: !!result.ok && failed.length === 0, error: result.error || failed.map((s) => s.name).join('; ') || undefined };
}
