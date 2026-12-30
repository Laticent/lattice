import * as React from 'react';
import { useEverTrue } from '@/components/ui/keep-mounted';
import { chunkLoadMessage, isChunkLoadError } from '@/lib/chunk-load';
import { noteError as noteCrashError } from '@/lib/crash-sentinel';
import { notify } from '@/lib/notify';

const MAP_KEY = 'feybon-studio-map';

function remember(on: boolean): void {
	try {
		localStorage.setItem(MAP_KEY, on ? '1' : '0');
	} catch {}
}

/** An optional tool that could not load, or crashed, closes and says so in a notice: the Studio around it stays up. */
export function noteSurfaceFailure(err: Error, name: string): void {
	noteCrashError(err, `${name} boundary`);
	if (isChunkLoadError(err)) notify(`${name} couldn't open.`, { tone: 'error', description: chunkLoadMessage() });
	else notify(`${name} closed.`, { tone: 'error', description: 'It hit an unexpected error. Your work is safe, and you can open it again.' });
}

/**
 * The slide map: the thumbnail picker, in the slide strip in place of the pills (one picker at a time, at every width, so
 * the map never takes width beside the slide). Off by default and remembered; read after hydration so the server and the
 * client agree.
 */
export function useSlideMap() {
	const [on, setOn] = React.useState(false);
	// The map has mounted (its chunk loaded): until then the pills stay, so there is never a moment with no navigator.
	const [ready, setReady] = React.useState(false);
	const [failed, setFailed] = React.useState(false);
	// Once opened the map stays mounted and is only hidden: WebKit never gives back a preview frame that is destroyed, so
	// closing it must not tear its pool down (ui/keep-mounted.tsx).
	const ever = useEverTrue(on);
	React.useEffect(() => {
		try {
			if (localStorage.getItem(MAP_KEY) === '1') setOn(true);
		} catch {}
	}, []);
	const toggle = React.useCallback(() => {
		// A transition, like a docked pane: the map's first render is long, and React hands the page back between pieces.
		React.startTransition(() => {
			setFailed(false);
			setOn((was) => {
				remember(!was);
				return !was;
			});
		});
	}, []);
	const onReady = React.useCallback(() => setReady(true), []);
	// The map did not load, or crashed: it closes, says why, and is not remembered as open. Remembered, it reopened on every
	// load, so offline the Studio was a Reload page until the connection came back (#4724).
	const onFailed = React.useCallback((err: Error) => {
		setFailed(true);
		setReady(false);
		setOn(false);
		remember(false);
		noteSurfaceFailure(err, 'The slide map');
	}, []);
	return { on, showing: on && ready, mounted: ever && !failed, toggle, onReady, onFailed };
}
