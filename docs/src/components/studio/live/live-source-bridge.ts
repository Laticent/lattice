/**
 * The Studio's side of a live session's text: where a co-editor's change lands (`setSource`) and what the Studio holds
 * this moment (`currentSource`). During a practice run (a tour's practice deck) the shared text is kept aside in
 * `practice.real`, not shown.
 *
 * Both refs move AT ONCE, ahead of the render the state change schedules. The controller's Y → Studio mirror compares a
 * change with `currentSource()` to decide whether the Studio needs it; read from a ref that moved only at render, a
 * co-editor's change and its undo inside one render left the Studio holding the change for good (#3896).
 */
export function liveSourceBridge<P extends { real: string }>(o: {
	practice: { current: P | null };
	setPractice: (update: (p: P | null) => P | null) => void;
	source: { current: string };
	setSourceRemote: (text: string) => void;
}): { setSource: (next: string) => void; currentSource: () => string } {
	return {
		setSource(next) {
			const p = o.practice.current;
			if (!p) {
				o.setSourceRemote(next);
				return;
			}
			o.practice.current = { ...p, real: next };
			o.setPractice((q) => (q ? { ...q, real: next } : q));
		},
		currentSource: () => o.practice.current?.real ?? o.source.current,
	};
}
