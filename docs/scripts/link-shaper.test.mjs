// The shaped link delivers every byte, in order, whatever is still queued when the server closes included. A relay that reorders or
// drops chunks corrupts TLS and shows up only as a page that never loads.
import net from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { shapeLink } from './link-shaper.mjs';

const open = [];
afterEach(() => {
	for (const close of open.splice(0)) close();
});

/** Send `chunks` from a server through the link; resolve with what arrived. */
async function download(chunks, link) {
	const server = net.createServer((s) => {
		s.setNoDelay(true);
		s.on('error', () => {});
		s.once('data', async () => {
			for (const c of chunks) {
				s.write(c);
				await new Promise((r) => setImmediate(r)); // separate reads, many inside one millisecond
			}
			s.end();
		});
	});
	await new Promise((r) => server.listen(0, 'localhost', r));
	const shaped = await shapeLink({ to: server.address().port, ...link });
	open.push(() => server.close(), shaped.close);
	const got = [];
	const client = net.connect(shaped.port, 'localhost', () => client.write('go'));
	client.on('data', (d) => got.push(d));
	await new Promise((resolve, reject) => client.on('end', resolve).on('error', reject));
	client.destroy();
	return Buffer.concat(got);
}

it('delivers many separate chunks in order', async () => {
	// 700 bytes at 1 MB/s is 0.7 ms each, so the delays carry fractions of a millisecond that a timer rounds.
	const chunks = Array.from({ length: 400 }, (_, i) => Buffer.alloc(700, String.fromCharCode(33 + (i % 90))));
	const bytes = await download(chunks, { rttMs: 21, bytesPerSec: 1e6 });
	expect(bytes.equals(Buffer.concat(chunks))).toBe(true);
});

it('delivers what the bandwidth still holds back when the server closes', async () => {
	const body = Buffer.alloc(100_000, 1);
	expect((await download([body], { rttMs: 40, bytesPerSec: 1e6 })).length).toBe(body.length);
});
