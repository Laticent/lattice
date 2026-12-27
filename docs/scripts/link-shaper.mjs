// A phone's network link in front of a local server: every byte in either direction arrives half a round trip late, and downloads
// share one bandwidth cap. It relays TCP, so it slows the TLS handshake and EVERY client of the server alike, the service worker
// included; DevTools' throttling (Network.emulateNetworkConditions) is set per target and misses the worker.
import net from 'node:net';

/** @returns {Promise<{ port: number, close: () => void }>} a local port that relays to `to` over the shaped link */
export async function shapeLink({ to, rttMs, bytesPerSec }) {
	const sockets = new Set();
	let busyUntil = 0; // when the shared downlink finishes what it has already accepted
	const relay = (from, dest, transmitMs) => {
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
				if (chunk) dest.write(chunk);
				else dest.end();
			}
			schedule();
		};
		const push = (chunk, due) => {
			queue.push({ chunk, due });
			schedule();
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
		relay(client, upstream, (_, now) => now);
		relay(upstream, client, (bytes, now) => (busyUntil = Math.max(busyUntil, now) + (bytes / bytesPerSec) * 1000));
	});
	await new Promise((resolve) => server.listen(0, 'localhost', resolve));
	return {
		port: server.address().port,
		close() {
			server.close();
			for (const s of sockets) s.destroy();
		},
	};
}
