import * as React from 'react';

/**
 * The page map module (`./pane-pages`), loaded only once a deck may hold a pane slide (`wanted`, from
 * ./pane-probe `mayHavePaneSlides`), and null until then. It stays out of the eager bundle
 * (docs/route-budget.json). Never the lint core: pane-pages reads the split rule from its own small module
 * (lib/authoring/pane-split.mjs). Loading the core here put its 256 KB on the main thread at every panes deck's
 * boot, the welcome deck's included (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
 *
 * `retryKey`: a failed load (a network blip, a chunk a deploy rotated away) is tried again when it changes,
 * not left null for the rest of the session. The Studio passes the deck id; Present has none to pass.
 */
export function usePanePages(wanted: boolean, retryKey?: unknown): typeof import('./pane-pages') | null {
	const [mod, setMod] = React.useState<typeof import('./pane-pages') | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `retryKey` is a retry trigger, not a value the body reads.
	React.useEffect(() => {
		if (!wanted || mod) return;
		let live = true;
		import('./pane-pages').then((m) => { if (live) setMod(m); }).catch(() => {});
		return () => { live = false; };
	}, [wanted, mod, retryKey]);
	return mod;
}
