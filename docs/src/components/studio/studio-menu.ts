// The Studio's ☰ menu: ONE list at every width (engineering/decisions/2026-12-12-studio-settings-ia.md §4).
//
// Two components draw it: the tablet and desktop dropdown in StudioShell.tsx, and the phone drawer
// (StudioDrawer.tsx), which loads lazily. Before this module each wrote its own rows, and they drifted:
// the desktop menu had Settings but no Library, the drawer had Library but no Settings, and a theme
// change had four homes. Now both ask this function which rows to show, in which groups, under which
// names, and each only decides how a row looks and what it calls.
//
// Rows run most-used first within each group (owner, 2026-12-13; estimated, as the Studio collects no usage
// data). Settings is the FOOTER, with a one-tap light / dark toggle beside it: pinned below the phone drawer's
// scroll, the last row on wider screens. The theme is chosen in Settings › Appearance, its one home.
//
// The one rule for which rows show: a row hides while the same control is in plain sight. Present and
// Share are inline in the tablet and desktop header (the dropdown hides them by CSS width, so the
// pre-paint skeleton can match); the search field is inline everywhere but the phone; the Craft rail
// and the phone's bottom bar already carry Coach, Chat and Slide & deck, so only the tablet needs Tools.

export type StudioMenuWidth = 'mobile' | 'tablet' | 'desktop';

export type StudioMenuRowId =
	| 'present'
	| 'share'
	| 'search'
	| 'fix-all'
	| 'find'
	| 'coach'
	| 'chat'
	| 'inspector'
	| 'library'
	| 'lenses'
	| 'history'
	| 'live'
	| 'mode'
	| 'show-me'
	| 'shortcuts'
	| 'feedback'
	| 'settings';

export type StudioMenuGroupId = 'here' | 'tools' | 'deck' | 'help' | 'footer';

export interface StudioMenuGroup {
	id: StudioMenuGroupId;
	/** The heading over the group. `here` (twins of inline controls) and `footer` have none. */
	label?: string;
	rows: StudioMenuRowId[];
}

/** Every row's one name. An entry point owes its panel's own title (#1211), so these match the panels. */
export const STUDIO_MENU_LABEL: Record<StudioMenuRowId, string> = {
	present: 'Present',
	share: 'Share…',
	search: 'Search / commands',
	'fix-all': 'Fix all issues',
	find: 'Find and replace',
	coach: 'Coach',
	chat: 'Chat',
	inspector: 'Slide & deck',
	library: 'Library',
	lenses: 'Reader views',
	history: 'Version history',
	live: 'Live',
	mode: 'Light / dark',
	'show-me': 'Show me',
	shortcuts: 'Keyboard shortcuts',
	feedback: 'Send feedback',
	settings: 'Settings',
};

export interface StudioMenuContext {
	width: StudioMenuWidth;
	/** Guided tours are offered (the tours flag) and none is playing. */
	tours: boolean;
	/** Phone only: the editor pane is showing, so its two in-place tools join the list. */
	editPane?: boolean;
	/** Phone only: a find bar can open from here. */
	find?: boolean;
}

export function studioMenu(ctx: StudioMenuContext): StudioMenuGroup[] {
	const phone = ctx.width === 'mobile';
	const here: StudioMenuRowId[] = phone
		? ['search', ...(ctx.editPane ? (['fix-all'] as const) : []), ...(ctx.editPane && ctx.find ? (['find'] as const) : [])]
		: ['present', 'share'];
	const groups: StudioMenuGroup[] = [{ id: 'here', rows: here }];
	if (ctx.width === 'tablet') groups.push({ id: 'tools', label: 'Tools', rows: ['inspector', 'chat', 'coach'] });
	groups.push(
		{ id: 'deck', label: 'Deck', rows: ['library', 'history', 'lenses', 'live'] },
		// No keyboard on a phone, so no shortcut list there (the Settings window hides it too).
		{ id: 'help', label: 'Help', rows: [...(ctx.tours ? (['show-me'] as const) : []), ...(phone ? [] : (['shortcuts'] as const)), 'feedback'] },
		// Drawn as one row: Settings, and the light / dark toggle at its end.
		{ id: 'footer', rows: ['settings', 'mode'] },
	);
	return groups;
}
