import * as React from 'react';
import { BEFORE_SWAP_MS } from '@/lib/chunk-load';
import { ChunkLoadFallback } from '../ErrorBoundary.tsx';
import { deckVaultSettled, onSourceWriteError, shellWritesHeld } from './studio-store';

// When the browser last refused a save. An unsaved deck is saved once more as the Studio goes down (use-local-save.ts), so only a
// refusal from that moment on is about that save. An older refusal for another deck is not named here.
let refusedAt = Number.NEGATIVE_INFINITY;
onSourceWriteError(() => {
	refusedAt = Date.now();
});

type Recovery = { __feybonPartFailed?: (words: string) => boolean };

function onNetwork(changed: () => void) {
	window.addEventListener('online', changed);
	window.addEventListener('offline', changed);
	return () => {
		window.removeEventListener('online', changed);
		window.removeEventListener('offline', changed);
	};
}

/**
 * Part of the Studio did not load and the whole Studio is down. Once the last save is in the vault, the page looks for a
 * version that is whole and opens it by itself (lib/stale-deploy-recovery.js); this says so meanwhile. A save that failed or
 * is slow is named, and then the page does not leave; nor does it during a restore, which reloads it at its end. The plain card,
 * whose one action is Reload, comes when nothing looks: the browser keeps no storage, or ten minutes went by.
 */
export function PartMissing({ error }: { error: Error }) {
	const [state, setState] = React.useState<'looking' | 'slow' | 'refused' | 'restoring' | 'stopped'>('looking');
	const online = React.useSyncExternalStore(onNetwork, () => navigator.onLine);
	React.useEffect(() => {
		const root = document.documentElement;
		const wentDown = Date.now() - 1000;
		let gone = false;
		const watch = new MutationObserver(() => {
			if (root.getAttribute('data-start-wait') === 'stopped') setState('stopped');
		});
		watch.observe(root, { attributes: true, attributeFilter: ['data-start-wait'] });
		const slow = setTimeout(() => setState('slow'), BEFORE_SWAP_MS);
		void deckVaultSettled()
			.catch(() => {
				refusedAt = Date.now();
			})
			.then(() => {
				clearTimeout(slow);
				if (gone) return;
				if (refusedAt > wentDown) setState('refused');
				else if (shellWritesHeld()) setState('restoring');
				else setState((window as Recovery).__feybonPartFailed?.(String(error?.message ?? error)) ? 'looking' : 'stopped');
			});
		return () => {
			gone = true;
			clearTimeout(slow);
			watch.disconnect();
		};
	}, [error]);
	if (state === 'refused') return <ChunkLoadFallback error={error} title="Your last changes could not be saved." text="Part of Feybon didn't load, and the browser refused the last save. Reload opens the last version that was saved." />;
	if (state === 'slow') return <ChunkLoadFallback error={error} title="Feybon is still saving your last changes." text="Part of it didn't load. It gets a complete copy when the save is done. If you reload now, you may lose those changes." />;
	if (state === 'restoring') return <ChunkLoadFallback error={error} title="Feybon is restoring your backup." text="It reloads by itself when that is done. Please wait." />;
	if (state === 'stopped') return <ChunkLoadFallback error={error} />;
	if (!online) return <ChunkLoadFallback error={error} title="You're offline." text="Feybon loads again by itself when the connection is back." />;
	return <ChunkLoadFallback error={error} title="Part of Feybon didn't load, so it's getting a complete copy." text="This can take a minute. Your saved decks are safe." />;
}
