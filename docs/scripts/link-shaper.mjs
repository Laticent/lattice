// A phone's network link in front of a local server: every byte in either direction arrives half a round trip late, and downloads
// share one bandwidth cap. It relays TCP, so it slows the TLS handshake and EVERY client of the server alike, the service worker
// included; DevTools' throttling (Network.emulateNetworkConditions) is set per target and misses the worker.
import net from 'node:net';

/** @returns {Promise<{ port: number, close: () => void }>} a local port that relays to `to` over the shaped link */
export async function shapeLink({ to, rttMs, bytesPerSec }) {
	const sockets = new Set();
	let busyUntil = 0; // when the shared downlink finishes what it has already accepted
	const relay = (from, dest, transmitMs) => {
		from.on('data', (chunk) => {
			const now = performance.now();
			const sent = transmitMs(chunk.length, now);
			// Stop reading while more than a round trip of data is queued, so the server feels the link's back-pressure.
			if (sent - now > rttMs) {
				from.pause();
				setTimeout(() => from.resume(), sent - now - rttMs);
			}
			setTimeout(() => dest.writable && dest.write(chunk), sent - now + rttMs / 2);
		});
		from.on('close', () => setTimeout(() => dest.destroy(), rttMs));
		from.on('error', () => from.destroy());
	};
	const server = net.createServer({ noDelay: true }, (client) => {
		const upstream = net.connect({ port: to, host: 'localhost', noDelay: true });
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
