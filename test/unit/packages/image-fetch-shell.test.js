/**
 * The sealed picture frame (lib/packages/image-fetch-shell.mjs): the Studio reads another site's picture through it, so
 * the Studio's own policy can stay closed to every other site (the owner's ruling on #3581, 2026-12-11).
 *
 * These pin the file the site serves: its policy runs exactly its one script, by hash, and loads nothing else; the
 * script refuses to act outside an opaque frame, refuses any sender but its parent on the site's own origin, answers
 * only that origin, fetches with no credentials and no referrer, and re-encodes what it read. What the browsers do with
 * it is the e2e's (docs/e2e/web-images.spec.ts).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const load = () => import('../../../lib/packages/image-fetch-shell.mjs');
const sha = (t) => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`;

test('the shell runs exactly its own script, pinned by hash', async () => {
	const { imageFetchShellHtml, FETCH_SCRIPT } = await load();
	const html = imageFetchShellHtml(sha);
	const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];
	assert.match(policy, /^default-src 'none'; /);
	assert.equal(policy.match(/script-src ([^;]*)/)[1], sha(FETCH_SCRIPT));
	// Every opening script tag, in any case and with any attributes: the shell carries exactly one.
	assert.equal((html.match(/<script\b/gi) || []).length, 1);
	assert.ok(html.includes(`<script>${FETCH_SCRIPT}</script>`), 'the hashed text is the text that runs');
	// The policy comes before the script, or the script would run under no policy at all.
	assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script>'));
});

test('its policy admits fetches and nothing else', async () => {
	const { fetchCsp } = await load();
	const p = fetchCsp("'sha256-x'");
	for (const d of ['img-src', 'style-src', 'font-src', 'media-src', 'frame-src', 'child-src', 'worker-src', 'object-src', 'manifest-src', 'form-action', 'base-uri']) assert.match(p, new RegExp(`${d} 'none'`), d);
	assert.match(p, /connect-src https:(;|$)/, 'a production shell names https only: http is mixed content on the site');
	assert.match(fetchCsp("'sha256-x'", { allowHttp: true }), /connect-src https: http:(;|$)/, 'only a local test build adds http');
	assert.doesNotMatch(p, /unsafe-|'self'|\*/);
});

test('the script guards its origin, its sender and its answers, and fetches without credentials', async () => {
	const { FETCH_SCRIPT } = await load();
	assert.match(FETCH_SCRIPT, /self\.origin !== 'null' \|\| window === parent\) return/, 'acts only in an opaque frame');
	assert.match(FETCH_SCRIPT, /e\.source !== parent \|\| e\.origin !== SITE\) return/, 'only the parent, from the site');
	assert.match(FETCH_SCRIPT, /parent\.postMessage\(msg, SITE,/, 'answers only the site');
	assert.match(FETCH_SCRIPT, /credentials: 'omit', referrerPolicy: 'no-referrer'/);
	assert.match(FETCH_SCRIPT, /origins\.indexOf\(u\.origin\) !== -1/, 'only an origin the page names');
	// One picture policy (the owner's call, 2026-12-12): the frame proves the bytes decode and posts them as they came,
	// so a web picture meets the importer and the export policy exactly as a dropped file does.
	assert.doesNotMatch(FETCH_SCRIPT, /toBlob|getContext|createElement\('canvas'\)/, 'never re-encodes');
	assert.match(FETCH_SCRIPT, /bitmap = await createImageBitmap/, 'proves the bytes decode');
});

test('the frame reads a picture’s size from its header, so it can refuse a bomb before decoding it', async () => {
	const { pictureSize, MAX_PICTURE_PIXELS, MAX_PICTURE_SIDE, FETCH_SCRIPT } = await load();
	const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
	const le16 = (n) => [n & 255, (n >> 8) & 255];
	const le24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
	const png = (w, h) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, 6, 0, 0, 0]);
	const gif = (w, h) => new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...le16(w), ...le16(h), 0, 0, 0]);
	// SOI, an APP0 segment to step over, then SOF0 (height before width).
	const jpeg = (w, h) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(14).fill(0), 0xff, 0xc0, 0, 17, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 3, 0, 0, 0, 0]);
	const webpX = (w, h) => new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1), 0, 0, 0, 0]);
	assert.deepEqual(pictureSize(png(1920, 1080)), { w: 1920, h: 1080, format: 'png' });
	assert.deepEqual(pictureSize(gif(320, 200)), { w: 320, h: 200, format: 'gif' });
	assert.deepEqual(pictureSize(jpeg(4032, 3024)), { w: 4032, h: 3024, format: 'jpeg' });
	assert.deepEqual(pictureSize(webpX(2000, 1500)), { w: 2000, h: 1500, format: 'webp' });
	// What the frame cannot measure it does not decode: an SVG, an AVIF, junk.
	assert.equal(pictureSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10"/>')), null);
	assert.equal(pictureSize(new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])), null);
	// The checker's bomb: 12000 x 12000 declared in a few hundred bytes of header is over both limits.
	const bomb = pictureSize(png(12000, 12000));
	assert.ok(bomb.w * bomb.h > MAX_PICTURE_PIXELS);
	assert.ok(MAX_PICTURE_SIDE < 12001 * 2);
	// And the script really checks it before it decodes.
	assert.ok(FETCH_SCRIPT.indexOf('size.w * size.h > MAX_PIXELS') > 0 && FETCH_SCRIPT.indexOf('size.w * size.h > MAX_PIXELS') < FETCH_SCRIPT.indexOf('createImageBitmap(new Blob'), 'the size check comes before the decode');
});

test('a GIF is refused before anything decodes it, from the bytes, whatever the site calls it', async () => {
	const { FETCH_SCRIPT, FETCH_FAILURES } = await load();
	assert.ok(FETCH_FAILURES.includes('gif'));
	const refuse = FETCH_SCRIPT.indexOf("if (size.format === 'gif') return fail('gif');");
	assert.ok(refuse > 0 && refuse < FETCH_SCRIPT.indexOf('createImageBitmap(new Blob'), 'the GIF refusal comes before the decode');
	// The type it answers with is the one the bytes name, never the response header.
	assert.match(FETCH_SCRIPT, /let mime = size\.format === 'png' \? 'image\/png' : size\.format === 'webp' \? 'image\/webp' : 'image\/jpeg';/);
});
