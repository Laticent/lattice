import * as React from 'react';
import { useLatch } from './lazy-panel';

/**
 * Whether one overlay is open, held BESIDE the overlay instead of in the shell's state.
 *
 * WHY. `useState` in StudioShell re-renders the whole Studio (every tooltip, menu and button) for each open and close of
 * a sheet that covers it: about 45 ms of a tap on a slowed CPU, before the sheet's own work
 * (engineering/decisions/2026-12-27-studio-open-freezes.md). The shell keeps the gate, which never changes, and passes
 * `set` around as it did the state setter; only `<Gate>` listens. The overlay's props are the ones of the shell's last
 * render, which is current: anything else that changes still renders the shell.
 *
 * Only for an overlay that changes nothing else on screen. A docked panel moves the layout, so the shell must render.
 */
export type OpenGate = {
	get(): boolean;
	set(next: boolean | ((was: boolean) => boolean)): void;
	subscribe(listener: () => void): () => void;
};

export function createOpenGate(): OpenGate {
	let open = false;
	const listeners = new Set<() => void>();
	return {
		get: () => open,
		set(next) {
			const to = typeof next === 'function' ? next(open) : next;
			if (to === open) return;
			open = to;
			for (const l of [...listeners]) l();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}

export function useOpenGate(): OpenGate {
	return React.useState(createOpenGate)[0];
}

const closed = () => false;

/** Renders the overlay from its first open on (`useLatch`), so its state and its close animation survive the close. */
export function Gate({ of, children }: { of: OpenGate; children: (open: boolean) => React.ReactNode }) {
	const open = useGateOpen(of);
	return useLatch(open) ? children(open) : null;
}

/** Whether the gate is open, for the one small part that draws it. */
export function useGateOpen(gate: OpenGate): boolean {
	return React.useSyncExternalStore(gate.subscribe, gate.get, closed);
}

/** Renders for either state of the gate, without the latch: for a part that has something to show while shut. */
export function GateOpen({ of, children }: { of: OpenGate; children: (open: boolean) => React.ReactNode }) {
	return children(useGateOpen(of));
}

/** Runs `onChange` with the gate's state after each open and close, without rendering the caller. */
export function useGateChange(gate: OpenGate, onChange: (open: boolean) => void): void {
	const latest = React.useRef(onChange);
	latest.current = onChange;
	React.useEffect(() => gate.subscribe(() => latest.current(gate.get())), [gate]);
}

/** Calls `onShut` once every gate is shut: at mount if they already are. After the commit, not from the setter, so a tap that closes one overlay and opens another is seen whole. */
export function WhenShut({ gates, onShut }: { gates: readonly OpenGate[]; onShut: () => void }): null {
	const subscribe = React.useCallback((listener: () => void) => {
		const stops = gates.map((g) => g.subscribe(listener));
		return () => { for (const stop of stops) stop(); };
	}, [gates]);
	const open = React.useSyncExternalStore(subscribe, () => gates.some((g) => g.get()), closed);
	const latest = React.useRef(onShut);
	latest.current = onShut;
	React.useEffect(() => {
		if (!open) latest.current();
	}, [open]);
	return null;
}
