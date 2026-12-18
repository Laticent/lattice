// Presence across the tabs of one browser, for Drive sync (S6c): the tab that syncs polls at the pace of the tab the
// person is looking at. One tab syncs (the `lattice-drive-sync` Web Lock, drive-sync.ts), and it may be the one the person
// hid or left alone. Every other visible tab says so over a BroadcastChannel, every 30 s and when used, so the engine
// counts as visible, and as used, while any tab of this browser is. Loaded only with the Drive flag on (deck-shelf-io.ts,
// drive-sync.ts), and dependency-free, so a tab that never syncs pays a few hundred bytes for it.

const CHANNEL = 'lattice-drive-presence';
const BEAT_MS = 30_000;
/** A visible tab not heard from for this long is taken as gone (closed, or frozen by the browser). */
const PEER_TTL_MS = 45_000;
/** A tab says it was used at most this often. */
const USED_EVERY_MS = 5_000;

type Leader = { onPeer(used: boolean, appeared: boolean): void };
let channel: BroadcastChannel | null = null;
let leader: Leader | null = null;
let peerSeenAt = Number.NEGATIVE_INFINITY;
let usedSaidAt = Number.NEGATIVE_INFINITY;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** This tab, or another tab of this browser, is visible: the sync engine's `visible`. */
export function anyVisible(): boolean {
	return !hidden() || Date.now() - peerSeenAt < PEER_TTL_MS;
}

/** The tab that syncs listens (null when it stops). */
export function setLeader(l: Leader | null): void {
	leader = l;
	if (!l) peerSeenAt = Number.NEGATIVE_INFINITY;
}

function say(visible: boolean, used: boolean): void {
	if (!channel || leader) return; // the tab that syncs needs no message from itself
	if (used) {
		if (Date.now() - usedSaidAt < USED_EVERY_MS) return;
		usedSaidAt = Date.now();
	}
	channel.postMessage({ visible, used });
}

/** Start saying where this tab stands, and hearing the others. Idempotent. */
export function wirePresence(): void {
	if (channel || typeof BroadcastChannel === 'undefined' || typeof document === 'undefined') return;
	channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = (e: MessageEvent<{ visible?: boolean; used?: boolean }>) => {
		if (!leader) return;
		const was = anyVisible();
		peerSeenAt = e.data?.visible ? Date.now() : Number.NEGATIVE_INFINITY;
		leader.onPeer(e.data?.used === true, !was && anyVisible());
	};
	setInterval(() => {
		if (!hidden()) say(true, false);
	}, BEAT_MS);
	document.addEventListener('visibilitychange', () => say(!hidden(), false));
	for (const ev of ['keydown', 'pointerdown'] as const) addEventListener(ev, () => say(true, true), { passive: true, capture: true });
	say(!hidden(), false);
}
