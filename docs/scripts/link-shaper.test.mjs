// The shaped link delivers every byte, in order, no earlier than the link allows. A relay that reorders chunks corrupts TLS and
// shows up only as a page that never loads.
import net from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { shapeLink } from './link-shaper.mjs';

const open = [];
afterEach(() => {
	for (const close of open.splice(0)) close();
});

/** Send `chunks` from a server through the link; resolve with what arrived and how long it took. */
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
	const t0 = performance.now();
	const got = [];
	const client = net.connect(shaped.port, 'localhost', () => client.write('go'));
	client.on('data', (d) => got.push(d));
	await new Promise((resolve, reject) => client.on('end', resolve).on('error', reject));
	client.destroy();
	return { bytes: Buffer.concat(got), ms: performance.now() - t0 };
}

it('delivers many small chunks complete and in order', async () => {
	const chunks = Array.from({ length: 3000 }, (_, i) => Buffer.from(`${i};`));
	const { bytes } = await download(chunks, { rttMs: 20, bytesPerSec: 50e6 });
	expect(bytes.equals(Buffer.concat(chunks))).toBe(true);
});

it('takes at least a round trip plus the time the bandwidth needs', async () => {
	const body = Buffer.alloc(100_000, 1);
	const { bytes, ms } = await download([body], { rttMs: 40, bytesPerSec: 1e6 });
	expect(bytes.length).toBe(body.length);
	expect(ms).toBeGreaterThanOrEqual(40 + 100 - 2); // 2 ms: timers and performance.now() round apart
});
