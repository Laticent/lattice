// The worker the Studio's deck index lives in (deck-search-host.ts explains why). It answers each message in turn.
import { createDeckSearchHost, type DeckSearchRequest, idbDeckSearchStore } from './deck-search-host';

const host = createDeckSearchHost(idbDeckSearchStore());

self.onmessage = (e: MessageEvent<DeckSearchRequest>) => {
	host.handle(e.data).then(
		(reply) => self.postMessage(reply),
		// Every request gets its answer, so the page never waits on one that failed.
		() => {
			const m = e.data;
			self.postMessage(m.type === 'search' ? { type: 'hits', seq: m.seq, hits: [] } : m.type === 'open' ? { type: 'opened', stamps: [], restored: false } : { type: 'synced', moved: 0 });
		},
	);
};
