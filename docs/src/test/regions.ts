import { type ByRoleOptions, waitFor, type waitForOptions, within } from '@testing-library/react';

// Scoped waits for whole-Studio tests (engineering/decisions/2026-12-06-studio-unit-tests-under-load.md, #3843).
//
// `screen.findByRole` re-runs its query on every DOM mutation until it matches, and each run works out the role, and
// for every match the accessible name and visibility, of every element on the page. While the Studio renders, that
// polling cost more CPU than the render itself (profiled on `studio.findings-fix`: 5.9 s against 2.1 s), and under
// load it pushed a wait past Testing Library's 3 s budget. A wait scoped to the container the control lives in reads
// a few dozen nodes instead of a thousand.
//
// So wait in two steps: first for the CONTAINER, by a selector the product already renders (a cheap attribute or id
// lookup, no roles, no styles), then `within(container).findByRole(...)` for the control. The control query is the
// same query it was page-wide, so its role, name and visibility checks stay as strong; only the haystack shrinks.
// Each finder throws unless exactly one container matches, so a selector that drifts fails loudly. A wait that carries
// an explicit budget for a cold `React.lazy` load passes the same budget to the container finder (the `wait` argument):
// the container is what the load delays.

/** The Studio's fixed regions, by the selector the product renders for each. */
export const REGION = {
	/** The top bar: the deck switcher, Theme, Present, Share, More controls. */
	topBar: '[data-studio-root] > header',
	/** The left rail of panel toggles (Coach, Chat, Library, Deck scope …). */
	panels: 'nav[aria-label="Studio panels"]',
	/** The editor pane: Deck source and its toolbar. */
	editor: '#studio-pane-editor',
	/** The preview pane: the live preview, the slide navigator, New slide. */
	preview: '#studio-pane-preview',
	/** The Library pane: saved themes, components and decks. */
	library: '#studio-library',
	/** The assistant pane: the Coach card, Mastro's chat, the reader-view review. */
	assistant: '#studio-assistant',
	/** The settings dock: its header (search, reset, layout toggles), section tabs and sections. */
	settings: '[data-settings-dock]',
	/** The page's main landmark. A full-page view (Foundry, Read) fills it alone. */
	main: '#main-content',
} as const;

function only(selector: string): HTMLElement {
	const hits = document.querySelectorAll<HTMLElement>(selector);
	if (hits.length !== 1) throw new Error(`expected one element for ${selector}, found ${hits.length}`);
	return hits[0];
}

/** Wait for one Studio region (a `REGION` selector, or any selector that names one element), and return it. */
export function findRegion(selector: string, wait?: waitForOptions): Promise<HTMLElement> {
	return waitFor(() => only(selector), wait);
}

/** Wait for one settings section by its name (`General`, `Look`, `Chrome`, `Developer` …), and return it. */
export function findSection(name: string, wait?: waitForOptions): Promise<HTMLElement> {
	return findRegion(`[data-settings-section="${name}"]`, wait);
}

type PopupRole = 'menu' | 'listbox' | 'dialog';

/**
 * Wait for the one open popup with this role (a menu, a select's listbox, a dialog) and return it. A popup may portal
 * to `<body>` or render inside the Studio (Present, New slide), so the cheap signal is the explicit `role` attribute
 * every one of them carries. Each element that has it is then judged by Testing Library itself, inside its own
 * parent, with the same name and visibility rules `screen.getByRole(role, options)` applies. A popup that took its
 * role from its tag alone (a native `<dialog>`) never matches, so the wait fails rather than passing on the wrong
 * element.
 */
export function findPopup(role: PopupRole, options?: ByRoleOptions, wait?: waitForOptions): Promise<HTMLElement> {
	return waitFor(() => {
		const hits = Array.from(document.querySelectorAll<HTMLElement>(`[role="${role}"]`)).filter(
			(el) => el.parentElement !== null && within(el.parentElement).queryAllByRole(role, options).includes(el),
		);
		if (hits.length !== 1) throw new Error(`expected one open ${role}${options?.name ? ` named ${String(options.name)}` : ''}, found ${hits.length}`);
		return hits[0];
	}, wait);
}
