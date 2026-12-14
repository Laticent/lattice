// THE DOOR'S FRONT STEP: the one piece of the code-package door the Studio loads at startup.
//
// Most decks use no code package, and most Libraries hold none, so the door itself (door.ts, its
// state and its notice's status) loads on the first code package the Library holds, and the part
// that runs packages (door-run.ts) on the first render that meets one. Until then a render is
// exactly `PG.render` (docs/route-budget.json holds the Studio's first load to its bytes).

import type { Renderer } from './door';

type Door = typeof import('./door');

import { getWaits, setWaits } from './shared';

export { CODE_APPROVALS_KEY, getWaits, PREVIEW_PAINTED, setWaits, type Waits } from './shared';

let door: Door | null = null;
let loading: Promise<Door> | null = null;
const load = () => {
	loading ??= import('./door').then(
		(m) => {
			door = m;
			// Fetch the running half now too: the service worker caches a chunk only once it has been
			// fetched, so a browser that holds a code package keeps the whole door for offline use.
			import('./door-run').catch(() => {});
			return m;
		},
		(e) => {
			// A failed load (offline, a deploy that renamed the chunk) is tried again on the next call.
			loading = null;
			throw e;
		},
	);
	return loading;
};

/**
 * The Library's code packages (door.ts `setCodePackages`). An empty list loads nothing, unless a
 * load is already under way: then it must still reach the door, whose sequence number is what lets
 * the LATEST list win. Returning early there let an earlier, non-empty list land after it, so a
 * package the Library had just removed stayed live with no notice (the checker, PR #2411).
 */
export async function setCodePackages(list: { name: string; code: string; facts?: unknown }[]): Promise<void> {
	if (!list.length && !door && !loading) return;
	await (await load()).setCodePackages(list);
}

/**
 * The Library's zip plugins (door.ts `setPlugins`), under the same rule as `setCodePackages`: an empty
 * list loads nothing unless a load is under way, so the latest list always wins.
 */
export async function setPlugins(list: { name: string; fence: string; code: string; placeholder?: { placement?: string; aspect?: string; size?: string }; returns?: unknown; css?: string }[]): Promise<void> {
	if (!list.length && !door && !loading) return;
	try {
		await (await load()).setPlugins(list);
	} catch (e) {
		// The door did not load (offline, a renamed chunk): no plugin can draw on this page, so no wait may stand in for one.
		setWaits(null);
		throw e;
	}
}

/** door.ts `codePackagesStamp`: empty until the door has loaded, as it is with no package. */
export function codePackagesStamp(): string {
	return door ? door.codePackagesStamp() : '';
}

/** door.ts `renderWithCodePackages`; before the door loads, the engine's render without the door's flags. */
export async function renderWithCodePackages<R extends { html: string }>(PG: Renderer, source: string, theme: string, opts: Record<string, unknown> | undefined): Promise<R> {
	if (door) return door.renderWithCodePackages<R>(PG, source, theme, opts);
	let engineOpts = opts;
	// A preview carries a door flag (`codeStatus` or `codeApproval`); an export carries neither.
	const preview = !!opts && ('codeStatus' in opts || 'codeApproval' in opts);
	if (preview) {
		const { codeStatus: _status, codeApproval: _approval, ...rest } = opts;
		engineOpts = rest;
	}
	// A listed plugin's block shows its wait (wait.ts), not its fence source, before the door holds the plugins: in a
	// preview only, so an export taken before the door loads never prints a wait.
	const waits = getWaits();
	return PG.render(waits && preview ? waits.withWaits(source) : source, theme, engineOpts) as R;
}
