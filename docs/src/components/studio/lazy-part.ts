import * as React from 'react';
import { isChunkLoadError } from '@/lib/chunk-load';
import { notify } from '@/lib/notify';
import { saveToastIsUp } from './download-pending.js';

// React.lazy for a part that no ErrorBoundary of its own holds. When such a part does not load, React takes the whole
// Studio down. Alone at the desk that is right: the page then opens a version that is whole (PartMissing.tsx). In front of an
// audience, in a live session, during an export or a backup it is not: a missing part must not end the talk. So while one of
// these holds, or an exported file still waits for its "Save" press, the part stays on its placeholder and is asked for again,
// and everything else keeps working. After that it fails as before. WebKit remembers a failed file until the page goes, so
// there the asking finds nothing new, and the notice says what brings the part back.

const RETRY_MS = 10_000;
type Reason = 'presenting' | 'live' | 'export' | 'backup';
const reasons = new Set<Reason>();
const left = new Set<() => void>();
const mustStayUp = () => reasons.size > 0 || saveToastIsUp();

/** While any reason holds, a missing part does not take the Studio down. */
export function keepStudioUp(why: Reason, on: boolean): void {
	if (on) reasons.add(why);
	else reasons.delete(why);
	if (reasons.size) return;
	for (const go of left) go();
	left.clear();
}

/** `keepStudioUp` for as long as all of `when` is true and the component is there. */
export function useKeepStudioUp(why: Reason, ...when: boolean[]): void {
	const on = when.every(Boolean);
	React.useEffect(() => {
		if (!on) return;
		keepStudioUp(why, true);
		return () => keepStudioUp(why, false);
	}, [why, on]);
}

/** `load()`, asked again every 10 s while the Studio has to stay up. */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
	let told = false;
	for (;;) {
		try {
			return await load();
		} catch (err) {
			if (!mustStayUp() || !isChunkLoadError(err)) throw err;
			// Once, and never over the slides of a talk.
			if (!told && !reasons.has('presenting')) {
				told = true;
				notify("Part of Feybon didn't load.", { description: 'It keeps trying. If nothing comes, reload the page when you are done.' });
			}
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
export function lazyPart<C extends React.ComponentType<any>>(load: () => Promise<{ default: C }>): C {
	let failed = false;
	const ask = () =>
		React.lazy(() =>
			loadPart(load).catch((err) => {
				failed = true;
				throw err;
			}),
		);
	let part = ask();
	// React.lazy keeps a failure for the life of the page. One from an earlier session, whose part was off the screen by then,
	// must not end the next one: while the Studio has to stay up, a failed part is asked for anew.
	return function Part(props: React.ComponentProps<C>) {
		if (failed && mustStayUp()) {
			failed = false;
			part = ask();
		}
		return React.createElement(part as React.ElementType, props);
	} as unknown as C;
}
