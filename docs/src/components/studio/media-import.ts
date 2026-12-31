// Turning a picked file into something the media store keeps. Decision note:
// engineering/decisions/2026-10-12-library-media-assets.md §3.
//
// The PLAN functions are pure and unit-tested. `importImage` is the browser half (decode,
// canvas, encode) and is exercised against a real browser, not jsdom — jsdom has no image
// decoder, so a test there would only confirm a stub (HARD RULE #23).

import { cleanAsync, jpegQuality, readImage } from '@laticent/lastra';
import { type FileMeta, readFileMeta } from './media-exif';
import { isIsoVideo, MAX_MEDIA_FILE_BYTES, type MediaKind, mediaNameFromFile, type NewMedia, sniffImageMime, sniffVideoMime, uniqueName } from './media-store';

/** The long edge a stored photo is capped to. A slide shows at most ~1920 px wide, so pixels
 *  past this cost storage quota and buy nothing a viewer can see. */
export const MAX_IMAGE_EDGE = 2560;
/** The highest quality a JPEG is saved at, on the libjpeg scale (the owner's picture policy, 2026-12-12). A JPEG is
 *  re-encoded at its OWN quality when that is lower: saving above the source adds bytes and no detail. */
export const JPEG_QUALITY_CAP = 90;
/** The quality a JPEG is written at: the source JPEG's own quality (lastra `jpegQuality`), never above the cap; the cap
 *  when the source is not a JPEG or its quality cannot be read. */
export function jpegTargetQuality(sourceQuality: number | null): number {
	return Math.min(sourceQuality ?? JPEG_QUALITY_CAP, JPEG_QUALITY_CAP);
}
/** The Library refuses a GIF (the owner's picture policy, 2026-12-12): animation does not survive an export, and a
 *  still GIF is better kept as a PNG. Said to the person as is. */
export function gifRefusal(name: string): string {
	return `${name} is a GIF, which the Library doesn't take. Save it as a PNG, or as an MP4 video if it moves.`;
}
/** Lossy WebP: visually the same as the JPEG above at slide size, at roughly two thirds of the bytes. */
const WEBP_QUALITY = 0.82;

/** What the person asked a photo to be stored as (the Add-photos dialog). Left out, the importer applies its
 *  automatic policy (`planImage`), which is what the chat's photo intake still uses.
 *   - `original`: the file's own pixels and type, no resize, only metadata (location, camera, caption) cut out.
 *     A type the Library cannot store (HEIC, AVIF) becomes JPEG; a see-through AVIF becomes WebP, or PNG where the browser
 *     cannot write WebP (`seeThrough`).
 *   - `jpeg`: lossy, capped to `MAX_IMAGE_EDGE`. Transparency is lost (painted white).
 *   - `webp`: lossy, the same cap. Transparency is kept.
 *   - `png`: lossless, capped to `MAX_IMAGE_EDGE`. A PNG already under the cap is kept as it is, never made bigger. */
export type PhotoFormat = 'original' | 'jpeg' | 'webp' | 'png';
export const PHOTO_FORMATS: PhotoFormat[] = ['original', 'jpeg', 'webp', 'png'];

let webpOk: boolean | undefined;
/** Can this browser WRITE WebP? Safari before 17 answers a WebP request with a PNG; the probe reads what it wrote. */
export function webpSupported(): boolean {
	if (webpOk === undefined) {
		try {
			webpOk = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
		} catch {
			webpOk = false;
		}
	}
	return webpOk;
}

/** What the native picker is asked for. `image/*` opens Photo Library / Take Photo / Files
 *  on Android and iOS; the extensions cover HEIC where the OS reports no MIME type. */
export const MEDIA_ACCEPT = 'image/*,.heic,.heif';
/** The Library's picker also takes video (the Videos tab). The chat's own picker adds `video/*` itself. */
export const LIBRARY_MEDIA_ACCEPT = `${MEDIA_ACCEPT},video/*,.mp4,.mov,.webm,.m4v`;

const EXT_MIME: Record<string, string> = {
	mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
	jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
	svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
};

/** The MIME type to trust: the browser's, else one inferred from the extension (iOS and some
 *  Android pickers hand back HEIC with an empty `type`). */
export function mimeOf(file: { name: string; type: string }): string {
	if (file.type) return file.type.toLowerCase();
	const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
	return EXT_MIME[ext] ?? '';
}

/** Is this file one the Library takes: a photo, a video, or neither (null)? */
export function classifyMedia(file: { name: string; type: string }): MediaKind | null {
	const mime = mimeOf(file);
	if (mime.startsWith('image/')) return 'image';
	if (mime.startsWith('video/')) return 'video';
	return null;
}

export type ImagePlan = {
	/** Re-encode through a canvas? Strips ALL embedded metadata (EXIF, GPS) and bakes the
	 *  rotation into the pixels. */
	reencode: boolean;
	width: number;
	height: number;
	/** Encoded type when `reencode`; otherwise the file's own. */
	mime: string;
	/** True when the stored pixels differ from the camera's (resized or re-encoded). */
	downscaled: boolean;
};

/** Types a camera or editor writes with location in them, always re-encoded to JPEG. `image/jpg` and
 *  `image/pjpeg` are the spellings some pickers report; leaving them out kept GPS in every export. */
const JPEG_LIKE = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/heic', 'image/heif', 'image/avif']);
/** Types stored exactly as given (PNG and WebP only when under the cap). Anything else is re-encoded to
 *  PNG, so the Library only ever holds a type a backup can carry and every browser can draw. */
const KEEP_AS_IS = new Set(['image/png', 'image/webp']);
/** A vector's raster size: crisp at slide size, never past the cap. */
const SVG_TARGET_EDGE = 2048;

/**
 * Decide what to do with a decoded image. Policy:
 *   - JPEG-like and HEIC/HEIF are re-encoded to JPEG, capped to MAX_IMAGE_EDGE, at the source's own
 *     quality and never above JPEG_QUALITY_CAP (`importImage`). A JPEG at its own size then keeps
 *     its cleaned original instead when that is smaller: the cleaner keeps only the rotation, so a
 *     phone's GPS goes either way.
 *   - PNG and WebP are re-encoded only when over the cap (they are screenshots and logos;
 *     a lossy pass would hurt, and they rarely carry location). They stay in their format,
 *     so transparency survives.
 *   - AVIF is re-encoded to JPEG like the rest: its metadata sits in a container a byte scrub does not
 *     parse here, and a canvas re-encode removes it. A see-through AVIF becomes WebP instead (`seeThrough`): a photo takes
 *     about an eighth of a PNG's bytes, a flat logo a quarter to a half. A browser that cannot write WebP answers with a PNG.
 *   - PNG and WebP that are kept are stored with their pixels untouched and their metadata blocks
 *     (EXIF, XMP, text, comments) cut out by the image library's cleaners (`@laticent/lastra` `cleanAsync`, which yields to the page), so animation and transparency survive and
 *     location does not.
 *   - GIF is refused by `importImage` before it decodes (`gifRefusal`); planned here as PNG, like any type not kept.
 *   - EVERYTHING ELSE (BMP, TIFF, ICO, an unknown `image/*`) is re-encoded to PNG, so a type the
 *     Library does not store never reaches a backup that would have to drop it.
 *   - SVG is rasterized to PNG by `importImage`, never stored: an SVG opened as a document (a
 *     right-click "Open image in new tab" on a `blob:` URL) runs its script on the site's origin.
 * `width`/`height` are the DISPLAY size: the decoder has already applied EXIF rotation. `clear`: `seeThrough` said so.
 */
export function planImage(mime: string, width: number, height: number, clear = false): ImagePlan {
	const long = Math.max(width, height);
	const scale = long > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / long : 1;
	const w = Math.max(1, Math.round(width * scale));
	const h = Math.max(1, Math.round(height * scale));
	if (JPEG_LIKE.has(mime)) return { reencode: true, width: w, height: h, mime: clear ? 'image/webp' : 'image/jpeg', downscaled: true };
	if ((mime === 'image/png' || mime === 'image/webp') && scale < 1) return { reencode: true, width: w, height: h, mime, downscaled: true };
	if (KEEP_AS_IS.has(mime)) return { reencode: false, width, height, mime, downscaled: false };
	return { reencode: true, width: w, height: h, mime: 'image/png', downscaled: true };
}

/** Thrown for a file the importer cannot use; the message is shown to the person as is. */
export class MediaImportError extends Error {}

async function decode(file: File): Promise<ImageBitmap> {
	try {
		// 'from-image' applies the EXIF Orientation, so a portrait phone photo is upright.
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		const heic = /heic|heif/.test(mimeOf(file));
		throw new MediaImportError(
			heic
				? `This browser can't read ${file.name} (HEIC). Export it as JPEG, or add it from Safari.`
				: `${file.name} couldn't be read. It may be a type this browser can't open, or too large for it to decode.`,
		);
	}
}

/**
 * Does this picture show what is behind it anywhere? Read from the pixels: the file's header says only that it may, and a photo saved with an unused
 * alpha plane has nothing to keep. Only an AVIF is asked: a camera's JPEG or HEIC never is (`CAMERA_PHOTO`), and PNG and WebP keep their
 * own format. A strip at a time, so a large photo's pixels are never held twice; WebKit redraws the whole photo for each strip, so not a thin one.
 */
function seeThrough(mime: string, bitmap: ImageBitmap): boolean {
	if (mime !== 'image/avif') return false;
	const strip = document.createElement('canvas');
	strip.width = bitmap.width;
	strip.height = Math.min(1024, bitmap.height);
	const g = strip.getContext('2d', { willReadFrequently: true });
	if (!g) return false;
	for (let y = 0; y < bitmap.height; y += strip.height) {
		const rows = Math.min(strip.height, bitmap.height - y);
		g.clearRect(0, 0, strip.width, strip.height);
		g.drawImage(bitmap, 0, -y);
		const { data } = g.getImageData(0, 0, strip.width, rows);
		for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true; // a lossy file rounds a solid pixel down by a level or two
	}
	return false;
}

async function intrinsicSize(file: File): Promise<{ width: number; height: number }> {
	// SVG has no pixel size to decode reliably in every browser; read the root's viewBox/size,
	// falling back to a square so the card still lays out.
	const text = await file.text();
	const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
	if (vb) return { width: Math.round(+vb[1]) || 1, height: Math.round(+vb[2]) || 1 };
	const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(text);
	const h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(text);
	return { width: Math.round(+(w?.[1] ?? 1)) || 1, height: Math.round(+(h?.[1] ?? 1)) || 1 };
}

function encodeCanvas(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((b) => (b ? resolve(b) : reject(new MediaImportError('The browser could not encode that image.'))), mime, quality);
	});
}

/**
 * A JPEG whose OWN quality, read back from its quantization table (lastra `jpegQuality`), is at most `target` on the
 * libjpeg scale. A browser's 0 to 1 setting is not that scale everywhere: Safari encodes through ImageIO, and an iPad
 * simulator wrote tables that read q96 for 0.9 (harness run 49165753972 on #4153). So the setting is measured, not
 * trusted: one encode at `target`, and only when it reads higher, a binary search down for the highest setting that
 * reads at or under it (7 steps, the setting to within 0.01). Chromium and Firefox read back exact (q1 to q100), so
 * they encode once. `encode` takes the 0 to 1 setting; `read` gives the quality, or null when it cannot be read, which
 * counts as at the target (the old behavior) rather than failing the import.
 */
export async function encodeAtMostQuality(encode: (setting: number) => Promise<Blob>, target: number, read: (b: Blob) => Promise<number | null>): Promise<Blob> {
	const first = await encode(target / 100);
	const got = await read(first);
	if (got === null || got <= target) return first;
	let lo = 0.01;
	let hi = target / 100;
	let best: Blob | null = null;
	for (let i = 0; i < 7; i++) {
		const mid = (lo + hi) / 2;
		const b = await encode(mid);
		const q = await read(b);
		if (q !== null && q <= target) {
			best = b;
			lo = mid;
		} else hi = mid;
	}
	return best ?? encode(lo);
}

const readQuality = async (b: Blob) => jpegQuality(new Uint8Array(await b.arrayBuffer()));

/** `jpegQ` is the JPEG quality on the libjpeg scale (`jpegTargetQuality`), held there by `encodeAtMostQuality`; a PNG or WebP ignores it. */
function toBlob(canvas: HTMLCanvasElement, mime: string, jpegQ: number = JPEG_QUALITY_CAP): Promise<Blob> {
	if (mime === 'image/jpeg') return encodeAtMostQuality((q) => encodeCanvas(canvas, mime, q), jpegQ, readQuality);
	return encodeCanvas(canvas, mime, mime === 'image/webp' ? WEBP_QUALITY : undefined);
}

/** A JPEG's re-encode against its own cleaned bytes: the smaller is kept, so a photo already saved tight is never made
 *  bigger, and one saved loose shrinks. Only at the photo's own size, and only for a photo stored upright: a turned one
 *  takes the re-encode, which bakes the turn into the pixels, so the chat never sends a model a photo that is upright
 *  only by its EXIF tag, and no engine can draw the kept file a different way round from the size the record holds. */
async function smallerOfJpeg(bytes: Uint8Array, reencoded: Blob): Promise<Blob | null> {
	if ((readImage(bytes)?.orientation ?? 1) !== 1) return null;
	const cleaned = await cleanAsync('image/jpeg', bytes);
	return cleaned && cleaned.length <= reencoded.size ? new Blob([cleaned as BlobPart], { type: 'image/jpeg' }) : null;
}

/** The source's own JPEG quality, read from its quantization table; null for any other type. */
async function sourceJpegQuality(file: File, mime: string): Promise<{ q: number | null; bytes: Uint8Array | null }> {
	if (mime !== 'image/jpeg' && mime !== 'image/jpg' && mime !== 'image/pjpeg') return { q: null, bytes: null };
	const bytes = new Uint8Array(await file.arrayBuffer());
	return { q: jpegQuality(bytes), bytes };
}

/**
 * Draw an SVG to a PNG through an `<img>`, which never runs a script or loads another resource, and keep
 * only the pixels. The stored file is then a picture and nothing else.
 */
async function rasterizeSvg(file: File): Promise<{ blob: Blob; width: number; height: number }> {
	const url = URL.createObjectURL(file);
	try {
		const img = new Image();
		img.src = url;
		try {
			await img.decode();
		} catch {
			throw new MediaImportError(`${file.name} isn't an SVG this browser can draw.`);
		}
		let w = img.naturalWidth;
		let h = img.naturalHeight;
		// An SVG with no size of its own reports 0 in some engines: read its viewBox, else assume a square.
		if (!w || !h) ({ width: w, height: h } = await intrinsicSize(file));
		const k = SVG_TARGET_EDGE / Math.max(w, h);
		const width = Math.max(1, Math.min(MAX_IMAGE_EDGE, Math.round(w * k)));
		const height = Math.max(1, Math.min(MAX_IMAGE_EDGE, Math.round(h * k)));
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new MediaImportError('The browser could not prepare that image.');
		ctx.drawImage(img, 0, 0, width, height);
		return { blob: await toBlob(canvas, 'image/png'), width, height };
	} finally {
		URL.revokeObjectURL(url);
	}
}

/** What the file says about itself, read BEFORE anything scrubs or re-encodes it, as fields of a new record.
 *  A JPEG keeps its metadata in the first segments, so a slice is enough; PNG and WebP can put theirs after the
 *  picture data, so those are read whole (the importer reads a kept PNG or WebP whole to scrub it anyway). A
 *  file this cannot read gives nothing, and the import goes on. */
export async function fileMetaFields(file: File, mime: string): Promise<Pick<NewMedia, 'credit' | 'taken' | 'fileCaption' | 'hadLocation'>> {
	let meta: FileMeta = {};
	try {
		const buf = JPEG_LIKE.has(mime) ? await file.slice(0, 2 * 1_048_576).arrayBuffer() : mime === 'image/png' || mime === 'image/webp' ? await file.arrayBuffer() : null;
		if (buf) meta = readFileMeta(new Uint8Array(buf));
	} catch {
		meta = {};
	}
	return {
		...(meta.credit ? { credit: meta.credit } : {}),
		...(meta.taken ? { taken: meta.taken } : {}),
		...(meta.caption ? { fileCaption: meta.caption } : {}),
		...(meta.hadLocation ? { hadLocation: true as const } : {}),
	};
}

type Encoded = { blob: Blob; mime: string; width: number; height: number; original: boolean };

/** The type a picture is re-encoded to when `format` was asked for. */
function typeFor(format: PhotoFormat, mime: string, bitmap: ImageBitmap): string {
	if (format === 'webp') return 'image/webp';
	if (format === 'png' || (format === 'original' && mime === 'image/png')) return 'image/png';
	if (format === 'original' && seeThrough(mime, bitmap)) return webpSupported() ? 'image/webp' : 'image/png';
	return 'image/jpeg';
}

/** One photo, as one chosen format. Shared by the import and by the size measurement, so the sizes the
 *  dialog shows are the bytes the import writes. */
async function encodeAs(file: File, bitmap: ImageBitmap, mime: string, format: PhotoFormat): Promise<Encoded> {
	const keepable = mime === 'image/jpeg' || KEEP_AS_IS.has(mime);
	if (mime === 'image/gif') throw new MediaImportError(gifRefusal(file.name));
	const long = Math.max(bitmap.width, bitmap.height);
	// A file is kept as it is (metadata cut) when the person asked for the original, or when it is already the
	// lossless type they asked for and under the cap, since re-encoding it could only grow it.
	const keep = (format === 'original' && keepable) || (long <= MAX_IMAGE_EDGE && ((format === 'png' && mime === 'image/png') || (format === 'webp' && mime === 'image/webp')));
	if (keep) {
		// Async: a 50 MB photo cleaned in one go holds the page for most of a second.
		const cleaned = await cleanAsync(mime, new Uint8Array(await file.arrayBuffer()));
		if (cleaned) return { blob: new Blob([cleaned as BlobPart], { type: mime }), mime, width: bitmap.width, height: bitmap.height, original: true };
	}
	// Re-encode. `original` that could not be kept (HEIC, AVIF, an unreadable file) keeps the closest type.
	const target = typeFor(format, mime, bitmap);
	if (target === 'image/webp' && !webpSupported()) throw new MediaImportError('This browser cannot save WebP. Choose JPEG or PNG.');
	const scale = long > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / long : 1;
	const width = Math.max(1, Math.round(bitmap.width * scale));
	const height = Math.max(1, Math.round(bitmap.height * scale));
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new MediaImportError('The browser could not prepare that image.');
	if (target === 'image/jpeg') {
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, width, height);
	}
	ctx.drawImage(bitmap, 0, 0, width, height);
	const src = target === 'image/jpeg' ? await sourceJpegQuality(file, mime) : { q: null, bytes: null };
	const blob = await toBlob(canvas, target, jpegTargetQuality(src.q));
	if (src.bytes && scale === 1) {
		const kept = await smallerOfJpeg(src.bytes, blob);
		if (kept) return { blob: kept, mime: 'image/jpeg', width, height, original: true };
	}
	return { blob, mime: blob.type || target, width, height, original: false };
}

/** Bytes read to sniff a picture's type: an AVIF names its brand among the compatible brands after the first 16. */
const SNIFF_BYTES = 64;

/** The type the bytes say a file is, as the importer reads it. */
async function sniffedMime(file: File): Promise<string> {
	return sniffImageMime(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())) ?? mimeOf(file);
}

/** A camera photo: lossy, and never see-through. Re-saved as PNG it keeps every compression artifact exactly and gains
 *  nothing, at several times the bytes (the owner's iPhone, 2026-12-14: a 2.6 MB JPEG measured 7.1 MB as PNG). AVIF and
 *  WebP stay out: either can carry transparency, which PNG keeps. */
const CAMERA_PHOTO = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/heic', 'image/heif']);

/** True when EVERY picked file is a camera photo, so PNG would only make it bigger (the format dialog then offers PNG
 *  disabled, with the reason). One PNG, screenshot or see-through file in the batch keeps PNG on offer. Reads each file's
 *  first bytes only. */
export async function pngGainsNothing(files: File[]): Promise<boolean> {
	if (!files.length) return false;
	for (const f of files) if (!CAMERA_PHOTO.has(await sniffedMime(f))) return false;
	return true;
}

export type FormatSizes = {
	/** The files' size as picked. */
	pickedBytes: number;
	/** Bytes this choice would store for ALL the files; null when the browser cannot write it. */
	bytes: Record<PhotoFormat, number | null>;
	/** Files the numbers were MEASURED on, out of the batch. Past that the rest are scaled by size. */
	sampled: number;
	of: number;
	/** Photos the browser cannot decode or an SVG (always stored as PNG): left out of the measurement. */
	skipped: number;
};

/** How big the picked files would be in each format, MEASURED by running the import's own encoder on the
 *  files (up to `SAMPLE`; a larger batch is scaled by file size). `isCanceled` stops it early when the dialog closes. */
export async function measureFormats(files: File[], isCanceled: () => boolean = () => false): Promise<FormatSizes> {
	const SAMPLE = 4;
	const pickedBytes = files.reduce((n, f) => n + f.size, 0);
	const bytes: Record<PhotoFormat, number | null> = { original: 0, jpeg: 0, webp: webpSupported() ? 0 : null, png: 0 };
	let sampleBytes = 0;
	let sampled = 0;
	let skipped = 0;
	for (const file of files) {
		if (sampled >= SAMPLE || isCanceled()) break;
		let bitmap: ImageBitmap | undefined;
		try {
			const mime = await sniffedMime(file);
			if (mime === 'image/svg+xml' || mime === 'image/gif') {
				skipped++;
				continue;
			}
			bitmap = await decode(file);
			for (const f of PHOTO_FORMATS) {
				if (bytes[f] === null) continue;
				bytes[f] = (bytes[f] as number) + (await encodeAs(file, bitmap, mime, f)).blob.size;
			}
			sampleBytes += file.size;
			sampled++;
		} catch {
			skipped++;
		} finally {
			bitmap?.close();
		}
	}
	// A batch bigger than the sample is scaled by how much of its size was measured.
	const k = sampleBytes > 0 ? pickedBytes / sampleBytes : 1;
	for (const f of PHOTO_FORMATS) if (bytes[f] !== null) bytes[f] = Math.round((bytes[f] as number) * k);
	return { pickedBytes, bytes, sampled, of: files.length, skipped };
}

/** Decode, plan, and (when the plan says so) re-encode. Returns a record ready for
 *  `saveMedia`, minus the name — the caller resolves a clash before it saves. */
export async function importImage(file: File, scope: string, format?: PhotoFormat): Promise<NewMedia> {
	// Refused before anything decodes it: a restore reads at most this much per photo, so a photo the
	// Library took above it would be one a backup could never bring back.
	if (file.size > MAX_MEDIA_FILE_BYTES) throw new MediaImportError(`${file.name} is ${Math.round(file.size / 1_048_576)} MB; a photo may be at most ${Math.floor(MAX_MEDIA_FILE_BYTES / 1_048_576)} MB.`);
	// The bytes decide what a file is, not its extension: a JPEG named `.png` carries the phone's GPS and
	// would otherwise skip the re-encode that removes it.
	const sniffed = sniffImageMime(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
	const mime = sniffed ?? mimeOf(file);
	if (mime === 'image/gif') throw new MediaImportError(gifRefusal(file.name));
	if (mime === 'image/svg+xml') {
		const { blob, width, height } = await rasterizeSvg(file);
		return { kind: 'image', name: mediaNameFromFile(file.name, 'image'), scope, blob, mime: blob.type || 'image/png', bytes: blob.size, width, height, sourceName: file.name, original: false };
	}
	const fromFile = await fileMetaFields(file, mime);
	const bitmap = await decode(file);
	try {
		if (format) {
			const e = await encodeAs(file, bitmap, mime, format);
			if (e.blob.size > MAX_MEDIA_FILE_BYTES) throw new MediaImportError(`${file.name} is still ${Math.round(e.blob.size / 1_048_576)} MB after it was converted; a photo may be at most ${Math.floor(MAX_MEDIA_FILE_BYTES / 1_048_576)} MB.`);
			return { kind: 'image', name: mediaNameFromFile(file.name, 'image'), scope, blob: e.blob, mime: e.mime, bytes: e.blob.size, width: e.width, height: e.height, sourceName: file.name, original: e.original, ...fromFile };
		}
		const plan = planImage(mime, bitmap.width, bitmap.height, seeThrough(mime, bitmap));
		const cleaned = !plan.reencode ? await cleanAsync(mime, new Uint8Array(await file.arrayBuffer())) : null;
		if (!plan.reencode && cleaned) {
			return { kind: 'image', name: mediaNameFromFile(file.name, 'image'), scope, blob: new Blob([cleaned as BlobPart], { type: mime }), mime, bytes: cleaned.length, width: plan.width, height: plan.height, sourceName: file.name, original: true, ...fromFile };
		}
		// A kept type the scrubber could not parse falls through to a canvas
		// re-encode, capped like any other photo and stored as PNG: never stored with a block nobody could read.
		const out = plan.reencode ? plan : planImage('image/x-unreadable', bitmap.width, bitmap.height);
		const canvas = document.createElement('canvas');
		canvas.width = out.width;
		canvas.height = out.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new MediaImportError('The browser could not prepare that image.');
		// JPEG has no alpha: paint white first so a transparent source does not turn black.
		if (out.mime === 'image/jpeg') {
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, out.width, out.height);
		}
		ctx.drawImage(bitmap, 0, 0, out.width, out.height);
		// A JPEG source is written at its own quality, never above the cap; then, at its own size, its cleaned bytes are
		// kept instead when they are smaller (the picture policy: the chat, a web import, and the dialog's JPEG choice).
		const src = out.mime === 'image/jpeg' ? await sourceJpegQuality(file, mime) : { q: null, bytes: null };
		const blob = await toBlob(canvas, out.mime, jpegTargetQuality(src.q));
		if (src.bytes && !(out.width < bitmap.width || out.height < bitmap.height)) {
			const kept = await smallerOfJpeg(src.bytes, blob);
			if (kept) return { kind: 'image', name: mediaNameFromFile(file.name, 'image'), scope, blob: kept, mime: 'image/jpeg', bytes: kept.size, width: bitmap.width, height: bitmap.height, sourceName: file.name, original: true, ...fromFile };
		}
		if (blob.size > MAX_MEDIA_FILE_BYTES) throw new MediaImportError(`${file.name} is still ${Math.round(blob.size / 1_048_576)} MB after it was converted; a photo may be at most ${Math.floor(MAX_MEDIA_FILE_BYTES / 1_048_576)} MB.`);
		// The type the browser actually wrote: an engine without a WebP encoder answers a WebP request with a PNG.
		return { kind: 'image', name: mediaNameFromFile(file.name, 'image'), scope, blob, mime: blob.type || out.mime, bytes: blob.size, width: out.width, height: out.height, sourceName: file.name, original: false, ...fromFile };
	} finally {
		bitmap.close();
	}
}

// ── Video ───────────────────────────────────────────────────────────────────

const once = (el: HTMLVideoElement, ok: string, ms: number): Promise<void> =>
	new Promise((resolve, reject) => {
		const t = setTimeout(() => reject(new Error('timeout')), ms);
		el.addEventListener(ok, () => { clearTimeout(t); resolve(); }, { once: true });
		el.addEventListener('error', () => { clearTimeout(t); reject(new Error('decode')); }, { once: true });
	});

/** A video's length, size and a small poster, read by playing the first frame in a detached element. Rejects
 *  when this browser cannot decode the file. The element is released either way. */
export async function probeVideo(blob: Blob): Promise<{ durationMs: number; width: number; height: number; poster: string }> {
	const el = document.createElement('video');
	el.muted = true;
	el.playsInline = true;
	el.preload = 'metadata';
	const url = URL.createObjectURL(blob);
	try {
		// An object URL is `blob:<origin>/<uuid>`, so it holds letters, digits and `-_.:/[]` (an IPv6 origin has brackets) and nothing else. Saying so
		// keeps the element's `src` to that shape: no markup character can ride in.
		if (!/^blob:[\w.:/[\]-]+$/.test(url)) throw new Error('not an object URL');
		el.setAttribute('src', url);
		await once(el, 'loadedmetadata', 10_000);
		// A recording some browsers write has no length in its header (`Infinity`); seeking far past the
		// end makes the browser find it.
		if (!Number.isFinite(el.duration)) {
			el.currentTime = 1e101;
			await once(el, 'durationchange', 5_000).catch(() => {});
			await new Promise((r) => setTimeout(r, 0));
		}
		if (!Number.isFinite(el.duration) || el.duration <= 0) throw new Error('length');
		el.currentTime = Math.min(0.1, el.duration / 2);
		await once(el, 'seeked', 5_000).catch(() => {});
		const w = 160;
		const canvas = document.createElement('canvas');
		canvas.width = w;
		// Height capped: an extreme aspect ratio must not make a large poster.
		canvas.height = Math.min(240, Math.max(1, Math.round((w * (el.videoHeight || 90)) / (el.videoWidth || 160))));
		canvas.getContext('2d')?.drawImage(el, 0, 0, canvas.width, canvas.height);
		return { durationMs: Math.round(el.duration * 1000), width: el.videoWidth || 0, height: el.videoHeight || 0, poster: canvas.toDataURL('image/jpeg', 0.7) };
	} finally {
		el.removeAttribute('src');
		el.load();
		URL.revokeObjectURL(url);
	}
}

/** Read a video into a record ready for `saveMedia`. Stored without re-encoding, but an MP4 or QuickTime clip has its
 *  metadata boxes (a phone's location, make and model) overwritten first (`video-scrub.ts`), as a photo does; a WebM
 *  carries none to remove. Refused when over the Library's size cap, when the bytes are not a video type the Library
 *  stores, when its structure cannot be read to be cleaned, or when this browser cannot play it. */
export async function importVideo(file: File, scope: string): Promise<NewMedia> {
	if (file.size > MAX_MEDIA_FILE_BYTES) throw new MediaImportError(`${file.name} is ${Math.round(file.size / 1_048_576)} MB; a video may be at most ${Math.floor(MAX_MEDIA_FILE_BYTES / 1_048_576)} MB.`);
	const mime = sniffVideoMime(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
	if (!mime) throw new MediaImportError(`${file.name} isn't an MP4, MOV or WebM video.`);
	// Cleaned BEFORE it is probed or stored: nothing downstream ever holds the clip with its location in it.
	let source: Blob = file;
	if (isIsoVideo(mime)) {
		// Loaded when a clip is added, not at start: the scrubber is only ever needed here, so it stays out of the Studio's startup bundle.
		const cleaned = await import('./video-scrub').then((m) => m.scrubVideoBlob(file)).catch(() => null);
		if (!cleaned) throw new MediaImportError(`${file.name} couldn't be checked for location data, so it was not added. Export it again from your camera app and try again.`);
		source = cleaned;
	}
	let probed: Awaited<ReturnType<typeof probeVideo>>;
	try {
		probed = await probeVideo(source);
	} catch {
		throw new MediaImportError(`${file.name} couldn't be read as a video. It may be a format this browser can't play.`);
	}
	return { kind: 'video', name: mediaNameFromFile(file.name, 'video'), scope, blob: new Blob([source], { type: mime }), mime, bytes: source.size, width: probed.width, height: probed.height, sourceName: file.name, original: true, durationMs: probed.durationMs, poster: probed.poster };
}

export { uniqueName };
