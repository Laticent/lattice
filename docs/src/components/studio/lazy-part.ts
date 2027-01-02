import * as React from 'react';
import { isChunkLoadError } from '@/lib/chunk-load';

// React.lazy for a part that no ErrorBoundary of its own holds. When such a part does not load, React takes the whole
// Studio down. Alone at the desk that is right: the page then opens a version that is whole (PartMissing.tsx). In front of an
// audience, in a live session or during an export it is not: a missing part must not end the talk. So while one of these
// holds, the part stays on its placeholder and is asked for again, and everything else keeps working. After that it fails as
// before. WebKit remembers a failed file until the page goes, so there the asking finds nothing new.

const RETRY_MS = 10_000;
const reasons = new Set<string>();
const left = new Set<() => void>();

/** While any reason holds (presenting, a live session, an export), a missing part does not take the Studio down. */
export function keepStudioUp(why: 'presenting' | 'live' | 'export', on: boolean): void {
	if (on) reasons.add(why);
	else reasons.delete(why);
	if (reasons.size) return;
	for (const go of left) go();
	left.clear();
}

/** `keepStudioUp` for as long as `on` is true and the component is there. */
export function useKeepStudioUp(why: Parameters<typeof keepStudioUp>[0], on: boolean): void {
	React.useEffect(() => {
		if (!on) return;
		keepStudioUp(why, true);
		return () => keepStudioUp(why, false);
	}, [why, on]);
}

/** `load()`, asked again every 10 s while the Studio has to stay up. */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
	for (;;) {
		try {
			return await load();
		} catch (err) {
			if (!reasons.size || !isChunkLoadError(err)) throw err;
			await new Promise<void>((resolve) => {
				const timer = setTimeout(go, RETRY_MS);
				function go() {
					clearTimeout(timer);
					left.delete(go);
					resolve();
				}
				left.add(go);
			});
		}
	}
}

// biome-ignore lint/suspicious/noExplicitAny: React.lazy's own bound.
export const lazyPart = <C extends React.ComponentType<any>>(load: () => Promise<{ default: C }>): React.LazyExoticComponent<C> => React.lazy(() => loadPart(load));
