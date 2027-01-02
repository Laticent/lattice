// An in-memory network: every Transport joined to the same room (and secret) on one network
// can reach the others. Delivery is queued, not synchronous, so tests see the same ordering
// hazards a real network has; `settle()` drains the queue. Used by Tavola's tests and by any
// app that wants a session without a network (a demo, a tour).

import type { PeerId, Transport } from './types.js';

type Peer = {
	id: PeerId;
	key: string;
	onMessage: (data: Uint8Array, from: PeerId) => void;
	onOffer: (bytes: number, from: PeerId) => boolean;
	onJoin: (id: PeerId) => void;
	onLeave: (id: PeerId) => void;
	onTrack: (track: MediaStreamTrack, stream: MediaStream, from: PeerId) => void;
	gone: boolean;
};

export type MemoryNetwork = {
	/** `id` reuses a peer id whose owner is gone — what a link holder can do on a real transport,
	 *  where ids are self-declared (the squat tests). */
	join(room: string, secret: string, id?: PeerId): Transport;
	/** Run every queued delivery, including ones queued while draining. */
	settle(): Promise<void>;
	/** Deliveries still queued. */
	pending(): number;
	move(): void;
	release(): void;
	/** Drop a peer as if its network vanished (no goodbye), for host-away tests. */
	drop(id: PeerId): void;
	/** Break the direct link between two peers (each sees the other leave) until `heal`. */
	cut(a: PeerId, b: PeerId): void;
	/** Restore a cut link: each sees the other join again, under the SAME ids (a network blip). */
	heal(a: PeerId, b: PeerId): void;
	/** Tell `to` alone that `peer` joined or left, with no matching event on the other side — what a
	 *  real transport does when it replaces a link (Trystero's "peer replaced" fires a join only). */
	announce(to: PeerId, peer: PeerId, kind: 'join' | 'leave'): void;
};

/** What a bad line does to one message: lose it without a word, give it up and say so, deliver it twice, after others, or
 *  hold it until `release` (`move` says that the held ones are getting through). */
export type Fault = 'lost' | 'failed' | 'twice' | 'late' | 'held';

/** `fault` decides for each message what goes wrong with it, if anything. */
export function createMemoryNetwork(fault: (data: Uint8Array, from: PeerId, to: PeerId) => Fault | undefined = () => undefined): MemoryNetwork {
	const peers: Peer[] = [];
	const cuts = new Set<string>();
	const pair = (a: PeerId, b: PeerId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
	const linked = (a: Peer, b: Peer) => !cuts.has(pair(a.id, b.id));
	const queue: Array<() => void> = [];
	const held: Array<{ go: () => void; moved?: () => void }> = [];
	let n = 0;
	const later = (fn: () => void) => queue.push(fn);

	const depart = (p: Peer) => {
		if (p.gone) return;
		p.gone = true;
		for (const q of peers) if (q !== p && !q.gone && q.key === p.key) later(() => q.onLeave(p.id));
	};

	return {
		join(room, secret, reuse) {
			if (reuse !== undefined && peers.some((q) => q.id === reuse && !q.gone)) throw new Error(`memory: ${reuse} is still connected`);
			const id = reuse ?? `peer${++n}`;
			const key = `${room}\u0000${secret}`;
			const me: Peer = { id, key, onMessage: () => {}, onOffer: () => true, onJoin: () => {}, onLeave: () => {}, onTrack: () => {}, gone: false };
			// Peers see each other once both have registered handlers, so announce on the next tick.
			later(() => {
				for (const q of peers) {
					if (q === me || q.gone || q.key !== key || !linked(q, me)) continue;
					q.onJoin(me.id);
					me.onJoin(q.id);
				}
			});
			peers.push(me);
			return {
				selfId: id,
				send(data, to, moved) {
					if (me.gone) return;
					const target = peers.find((q) => q.id === to && !q.gone && q.key === key);
					if (!target || !linked(me, target)) return;
					if (!target.onOffer(data.length, me.id)) return Promise.resolve(false);
					const copy = data.slice();
					const wrong = fault(copy, me.id, to);
					if (wrong === 'failed') return Promise.resolve(false);
					const deliver = () => {
						if (!target.gone && !me.gone) target.onMessage(copy, me.id);
					};
					if (wrong === 'held')
						return new Promise((done) => {
							held.push({
								go: () => {
									later(deliver);
									done(true);
								},
								...(moved ? { moved } : {}),
							});
						});
					if (wrong === 'late') later(() => later(() => later(deliver)));
					else if (wrong !== 'lost') later(deliver);
					if (wrong === 'twice') later(deliver);
					return Promise.resolve(true);
				},
				onMessage(cb) {
					me.onMessage = cb;
				},
				onOffer(cb) {
					me.onOffer = cb;
				},
				// Media: the track object itself is handed over (tests pass stand-ins), with the same
				// queued delivery as data.
				addTrack(track, stream, to) {
					const target = peers.find((q) => q.id === to && !q.gone && q.key === key);
					if (!target || !linked(me, target) || me.gone) return;
					later(() => {
						if (!target.gone && !me.gone) target.onTrack(track, stream, me.id);
					});
				},
				removeTrack() {},
				onTrack(cb) {
					me.onTrack = cb;
				},
				onPeerJoin(cb) {
					me.onJoin = cb;
				},
				onPeerLeave(cb) {
					me.onLeave = cb;
				},
				leave() {
					depart(me);
				},
			};
		},
		async settle() {
			// Drain, then give the platform a few turns: signing and verifying a hello are WebCrypto
			// promises that resolve off the microtask queue, and they queue more deliveries when done.
			for (let idle = 0, guard = 0; idle < 3 && guard < 100_000; guard++) {
				if (queue.length > 0) {
					idle = 0;
					const fn = queue.shift();
					fn?.();
					if (guard % 64 === 0) await Promise.resolve();
				} else {
					idle++;
					await new Promise((r) => setTimeout(r, 2));
				}
			}
		},
		pending: () => queue.length,
		move() {
			for (const h of held) h.moved?.();
		},
		release() {
			for (const h of held.splice(0)) h.go();
		},
		drop(id) {
			const p = peers.find((q) => q.id === id && !q.gone);
			if (p) depart(p);
		},
		cut(a, b) {
			const pa = peers.find((q) => q.id === a && !q.gone);
			const pb = peers.find((q) => q.id === b && !q.gone);
			if (!pa || !pb || cuts.has(pair(a, b))) return;
			cuts.add(pair(a, b));
			later(() => {
				pa.onLeave(b);
				pb.onLeave(a);
			});
		},
		announce(to, peer, kind) {
			const p = peers.find((q) => q.id === to && !q.gone);
			if (p) later(() => (kind === 'join' ? p.onJoin(peer) : p.onLeave(peer)));
		},
		heal(a, b) {
			const pa = peers.find((q) => q.id === a && !q.gone);
			const pb = peers.find((q) => q.id === b && !q.gone);
			if (!pa || !pb || !cuts.delete(pair(a, b))) return;
			later(() => {
				if (pa.gone || pb.gone) return;
				pa.onJoin(b);
				pb.onJoin(a);
			});
		},
	};
}
