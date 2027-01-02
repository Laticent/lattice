// ④ Craft — the full workshop: every panel, opened one by one by pressing its real button. A panel is shown for
// exactly as long as its line. On a desktop every pane shares one slot, so each press replaces the last; on a tablet
// and a phone a panel is a sheet over the page, so each one closes before the next. The layout reset closes everything
// first and the restore puts the visitor's panels back, so a tour that opens ten panels leaves none behind.
//
// The same panels on every screen, in the order their doors make sense. Every line is a member of CRAFT_LINES.

import { CRAFT_LINES as L } from './lines';
import { close, menuRow, openMenu, panel, type TourBuild, type TourScreen, type TourStep, toWalkthrough, visible } from './tour-kit';

const named = (label: string) => visible(`[aria-label="${label}"]`);
const COACH = named('Toggle Coach');
const CHAT = named('Toggle Chat');
const SCOPE_SLIDE = named('Slide scope');
/** A panel behind the ☰ menu: open the menu, then press its row. */
const fromMenu = (say: string, row: string, at: string, title = row): TourStep[] => [openMenu, panel(say, menuRow(row), at, title), close];

export function craftSteps({ screen }: TourScreen): TourStep[] {
	const history = fromMenu(L.history, 'Version history', 'Version');
	const setup = fromMenu(L.setup, 'Settings', 'Settings');
	const end: TourStep = { say: L.close, settle: 700 };
	if (screen === 'desktop') {
		return [
			{ say: L.intro, point: COACH, settle: 700 },
			panel(L.coach, COACH, 'Coach', 'Coach'),
			panel(L.chat, CHAT, 'Chat', 'Chat'),
			panel(L.live, named('Toggle Live'), 'Live', 'Live'),
			panel(L.library, named('Open Library'), 'Library', 'Library'),
			panel(L.views, named('Toggle Reader views'), 'Views', 'Reader views'),
			// Settings share the same one slot (2026-11-15-one-side-pane.md): pressing Slide replaces Views.
			panel(L.slide, named('Slide settings'), 'Slide', 'Slide settings'),
			panel(L.deck, named('Deck scope'), 'Deck', 'Deck settings'),
			close,
			// Its own button is in the editor's toolbar, which folds it away in a narrow window. The menu always has it.
			...history,
			...setup,
			end,
		];
	}
	const phone = screen === 'phone';
	return [
		{ say: phone ? L.introPhone : L.introTablet, point: phone ? COACH : visible('[data-demo="menu"]'), settle: 700 },
		...(phone ? [panel(L.coach, COACH, 'Coach', 'Coach'), close, panel(L.chat, CHAT, 'Chat', 'Chat'), close] : [...fromMenu(L.coach, 'Coach', 'Coach'), ...fromMenu(L.chat, 'Chat', 'Chat')]),
		...fromMenu(L.live, 'Live', 'Live'),
		...fromMenu(L.library, 'Library', 'Library'),
		...fromMenu(L.views, 'Reader views', 'Views'),
		// One panel with two tabs: it opens on Deck, and Slide is the tab beside it.
		...(phone ? [panel(L.deck, named('Slide & deck'), 'Deck', 'Settings')] : [openMenu, panel(L.deck, menuRow('Slide & deck'), 'Deck', 'Deck settings')]),
		{ say: L.slide, point: SCOPE_SLIDE, click: true, at: 'Slide', act: (a) => a.press(SCOPE_SLIDE), settle: 700 },
		close,
		...history,
		...setup,
		end,
	];
}

export const craft: TourBuild = (on) => toWalkthrough(craftSteps(on));
