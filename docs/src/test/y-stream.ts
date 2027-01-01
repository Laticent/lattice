import * as Y from 'yjs';
import type { Stream } from '@/lib/tavola/types';

/** `doc` as a session's document: the bytes the Studio sends, with no check for what never arrived. */
export function yStream(doc: Y.Doc): Stream {
	return {
		encodeAll: () => Y.encodeStateAsUpdate(doc),
		applyRemote: (u) => Y.applyUpdate(doc, u, 'remote'),
		onLocal(cb) {
			const h = (u: Uint8Array, origin: unknown) => {
				if (origin !== 'remote') cb(u);
			};
			doc.on('update', h);
			return () => doc.off('update', h);
		},
	};
}
