// A live-edit panel's session (Pentimento §4; Filo's edit session, engineering/decisions/2026-10-27-filo-undo-history.md
// §2.1). The link panel and the slide editor popup apply each change as it is made. Done or a tap outside keeps them;
// Escape takes back exactly what the panel wrote, as one step Undo can bring back.

import * as React from 'react';

/** What the shell hands a panel: keep its writes, or take them back. `cancel` is false when nothing was taken back
 *  (another write touched the same text, so the panel's changes stay). */
export interface PanelEditSession {
	done(): void;
	cancel(): boolean;
}

/** How Compose opens one: null outside a session (a Live session, or no history yet). */
export type BeginPanelSession = (label: string) => PanelEditSession | null;

function handle(s: PanelEditSession | null): PanelEditSession {
	let over = false;
	return {
		done() {
			if (over) return;
			over = true;
			s?.done();
		},
		cancel() {
			if (over) return false;
			over = true;
			return s?.cancel() ?? false;
		},
	};
}

/**
 * Open a session for the panel's lifetime. It opens once the panel has mounted (a panel writes only on input, later),
 * and `done` runs when the panel unmounts, so a panel that closes any other way keeps its changes. After `cancel` the
 * session is over and `done` does nothing. A remount in the same task (React's StrictMode check) keeps the session.
 */
export function usePanelSession(begin: BeginPanelSession | undefined, label: string): PanelEditSession {
	const ref = React.useRef<PanelEditSession | null>(null);
	const alive = React.useRef(false);
	const args = React.useRef({ begin, label });
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per panel; `args` is read, not watched.
	React.useEffect(() => {
		alive.current = true;
		if (!ref.current) ref.current = handle(args.current.begin?.(args.current.label) ?? null);
		return () => {
			alive.current = false;
			queueMicrotask(() => {
				if (!alive.current) ref.current?.done();
			});
		};
	}, []);
	const [api] = React.useState<PanelEditSession>(() => ({
		done: () => ref.current?.done(),
		cancel: () => ref.current?.cancel() ?? false,
	}));
	return api;
}
