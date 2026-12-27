// A phone's network link in front of a local server: every byte in either direction arrives half a round trip late, and downloads
// share one bandwidth cap. It relays TCP, so it slows the TLS handshake and EVERY client of the server alike, the service worker
// included; DevTools' throttling (Network.emulateNetworkConditions) is set per target and misses the worker.
import net from 'node:net';

/** @returns {Promise<{ port: number, bytes: () => number, quietFor: () => number, close: () => void }>} a local port that relays to
 *  localhost:`to` over the shaped link; `bytes` is what clients downloaded so far, `quietFor` the ms since the last of it */
export async function shapeLink({ to, rttMs, bytesPerSec }) {
	const sockets = new Set();
	let downloaded = 0;
	let lastByteAt = performance.now();
	let busyUntil = 0; // when the shared downlink finishes what it has already accepted
	const relay = (from, dest, transmitMs, onDelivered) => {
		// One queue per direction, drained by one timer: a timer per chunk rounds each delay on its own and can deliver two
		// chunks out of order, which corrupts the TLS stream. `null` is the end of the stream.
		const queue = [];
		let scheduled = false;
		const schedule = () => {
			if (scheduled || !queue.length) return;
			scheduled = true;
			setTimeout(drain, Math.ceil(queue[0].due - performance.now()));
		};
		const drain = () => {
			scheduled = false;
			while (queue.length && queue[0].due <= performance.now()) {
				const { chunk } = queue.shift();
				if (chunk) {
					dest.write(chunk);
					onDelivered(chunk.length);
				}
				else dest.end();
			}
			schedule();
		};
		const push = (chunk, due) => {
			queue.push({ chunk, due });
			if (!scheduled) drain(); // due already (no latency, idle link): sent at once, else the timer is set
		};
		from.on('data', (chunk) => {
			const now = performance.now();
			const sent = transmitMs(chunk.length, now);
			push(chunk, sent + rttMs / 2);
			// Stop reading while more than a round trip of data is queued, so the server feels the link's back-pressure.
			if (sent - now > rttMs) {
				from.pause();
				setTimeout(() => from.resume(), sent - now - rttMs);
			}
		});
		from.on('end', () => push(null, Math.max(performance.now(), queue.at(-1)?.due ?? 0) + rttMs / 2));
		dest.on('close', () => from.destroy());
		from.on('error', () => from.destroy());
	};
	const server = net.createServer({ noDelay: true, allowHalfOpen: true }, (client) => {
		const upstream = net.connect({ port: to, host: 'localhost', noDelay: true, allowHalfOpen: true });
		for (const s of [client, upstream]) {
			sockets.add(s);
			s.on('close', () => sockets.delete(s));
		}
		relay(client, upstream, (_, now) => now, () => (lastByteAt = performance.now()));
		relay(
			upstream,
			client,
			(bytes, now) => (busyUntil = Math.max(busyUntil, now) + (bytes / bytesPerSec) * 1000),
			(bytes) => {
				downloaded += bytes;
				lastByteAt = performance.now();
			},
		);
	});
	await new Promise((resolve) => server.listen(0, 'localhost', resolve));
	return {
		port: server.address().port,
		bytes: () => downloaded,
		quietFor: () => performance.now() - lastByteAt,
		close() {
			server.close();
			for (const s of sockets) s.destroy();
		},
	};
}
