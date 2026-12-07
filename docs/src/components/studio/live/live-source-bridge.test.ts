import { describe, expect, it } from 'vitest';
import { liveSourceBridge } from './live-source-bridge';

type Practice = { real: string; slide: number };

/**
 * The shell as React runs it: `setPractice` queues an update, applied at render. The ref is writer-owned: no render
 * copies state into it. `render({ skipQueued: true })` is a render without the queued update, as a sync-lane render
 * runs ahead of it.
 */
function shell(practice: Practice | null, source = 'shown') {
	let state = practice;
	const queued: Array<(p: Practice | null) => Practice | null> = [];
	const remote: string[] = [];
	const practiceRef = { current: state };
	const sourceRef = { current: source };
	const bridge = liveSourceBridge<Practice>({
		practice: practiceRef,
		setPractice: (u) => queued.push(u),
		source: sourceRef,
		setSourceRemote: (t) => {
			remote.push(t);
			sourceRef.current = t;
		},
	});
	const render = (o: { skipQueued?: boolean } = {}) => {
		if (!o.skipQueued) for (const u of queued.splice(0)) state = u(state);
		return state;
	};

	return { bridge, render, remote };
}

describe('liveSourceBridge', () => {
	it('outside a practice run, a change goes to the Studio and currentSource reads it at once', () => {
		const { bridge, remote } = shell(null);
		bridge.setSource('next');
		expect(remote).toEqual(['next']);
		expect(bridge.currentSource()).toBe('next');
	});

	it('in a practice run, the kept-aside text moves at once, before the render, and the practice deck is untouched', () => {
		const { bridge, render, remote } = shell({ real: 'kept', slide: 2 });
		bridge.setSource('change');
		// Read before React renders: this is what the controller's mirror compares the next change with.
		expect(bridge.currentSource(), 'currentSource lagged the change until the next render').toBe('change');
		expect(remote, 'a practice run does not show the shared text').toEqual([]);
		expect(render()).toEqual({ real: 'change', slide: 2 });
	});

	it("a co-editor's change and its undo inside one render leave the kept-aside text on the undo", () => {
		const { bridge, render } = shell({ real: 'kept', slide: 0 });
		// The mirror sets the Studio only when a change differs from what it holds now.
		const mirror = (next: string) => {
			if (next !== bridge.currentSource()) bridge.setSource(next);
		};
		mirror('kept + blip');
		mirror('kept');
		expect(render()?.real, 'the kept-aside text was left holding the undone change').toBe('kept');
	});

	it('a render that runs without the queued update keeps the newer kept-aside text', () => {
		const { bridge, render } = shell({ real: 'kept', slide: 0 });
		bridge.setSource('change');
		render({ skipQueued: true });
		expect(bridge.currentSource(), 'a render ahead of the queued update rolled the kept-aside text back').toBe('change');
		expect(render()?.real).toBe('change');
	});

});
