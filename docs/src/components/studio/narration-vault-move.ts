// The boot move of narration audio into the storage vault, and its move-back (vault slice 2b). Apart from
// narration-vault.ts so the seam that voice-model.js loads on the library pages never reaches the Studio's media
// graph; only deck-vault-move.ts `settleStorage` loads this. As built: engineering/decisions/2026-11-30-vault-slice-2b-as-built.md.

import { type NarrationSeam, narrationSeam } from '@/playground/narration-vault';
import { withMediaLock } from './media-vault';

/** A localStorage count of moves started and never finished, cleared when one ends (media-vault-move.ts's rule). */
export const NARRATION_ATTEMPT_KEY = 'lattice-narration-move-attempt';
/** How many clips the last move-back on this device left in the vault: 0 once every one is back. */
export const NARRATION_MOVE_BACK_LEFT_KEY = 'lattice-narration-move-back-left';

const ls = {
	get: (k: string) => {
		try {
			return localStorage.getItem(k);
		} catch {
			return null;
		}
	},
	set: (k: string, v: string | null) => {
		try {
			if (v === null) localStorage.removeItem(k);
			else localStorage.setItem(k, v);
		} catch {
			/* no localStorage: no crash-loop guard, and nothing else changes */
		}
	},
};

export type NarrationSettleReport =
	| { direction: 'vault'; stopped?: 'no-vault' | 'gave-up'; moved: number; failed: number }
	| { direction: 'rows'; stopped?: 'no-vault'; movedBack: number; failed: number; dropped: number };

/**
 * What boot runs, after photos and decks (deck-vault-move.ts `settleStorage`): the move into the vault, or, on the way
 * back, the move-back. Under the media move's lock, so two tabs' moves never overlap. Clear narration audio and Delete
 * everything do NOT take that lock: a clear racing the move ends with the clip removed or a cache miss, never a row
 * naming a missing file (the swap rereads both rows; the checker walked every interleaving). The move takes no backup of its own: the workspace backup carries no narration (it is
 * regenerable), so a backup would hold nothing this move touches. Its guard is the read-back: no clip leaves `clips`
 * until the vault hands back the same bytes.
 */
export function settleNarrationStorage(seam: NarrationSeam = narrationSeam): Promise<NarrationSettleReport> {
	return withMediaLock('exclusive', async () => {
		const store = await import('@/playground/narration-store.js');
		if (seam.direction() === 'rows') {
			const r = await store.moveClipsOutOfVault(seam);
			ls.set(NARRATION_MOVE_BACK_LEFT_KEY, String(r.failed));
			if (r.failed) console.warn(`Lattice: ${r.failed} narration clip(s) could not move back out of the storage vault yet; they still play, and the next start tries again.`);
			return { direction: 'rows', ...r };
		}
		if (!(await store.clipsToMove())) return { direction: 'vault', moved: 0, failed: 0 };
		// The crash guard lives with the photo move; loaded here, so the read-aloud path that opens this seam never pulls it.
		const { forgiveAttemptOnLeave, MAX_DEAD_ATTEMPTS } = await import('./media-vault-move');
		const dead = Number(ls.get(NARRATION_ATTEMPT_KEY)) || 0;
		if (dead >= MAX_DEAD_ATTEMPTS) return { direction: 'vault', stopped: 'gave-up', moved: 0, failed: 0 };
		const stopForgiving = forgiveAttemptOnLeave(NARRATION_ATTEMPT_KEY, dead);
		ls.set(NARRATION_ATTEMPT_KEY, String(dead + 1));
		try {
			const r = await store.moveClipsIntoVault(seam);
			ls.set(NARRATION_ATTEMPT_KEY, null);
			return { direction: 'vault', ...r };
		} finally {
			stopForgiving();
		}
	});
}
