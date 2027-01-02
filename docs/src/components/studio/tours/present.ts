// ⑤ Present — the stage. Angle: open it for real and walk the controls in the order a presenter meets
// them: move, jump, set the room, practice, put it on the right screen, then what the room sees.
// Nothing here changes the deck; leaving Present puts the visitor back on the slide they were on.
//
// Present is a full-screen overlay portalled to <body>. Its arrows share their names with the preview's behind it, so
// every control is looked up inside it. Every screen has the same controls, a phone's without their words; only the
// way to move (keys or a finger) and Stage (not under 768 px) differ. Every line is a member of PRESENT_LINES.

import { PRESENT_LINES as L } from './lines';
import { reach, type TourBuild, type TourScreen, type TourStep, toWalkthrough, visible } from './tour-kit';

const EXIT = '[aria-label="Exit present"]';
const overlay = (): HTMLElement | null => document.querySelector<HTMLElement>(EXIT)?.closest<HTMLElement>('[role="dialog"]') ?? null;
const inside = (sel: string) => (): HTMLElement | null => [...(overlay()?.querySelectorAll<HTMLElement>(sel) ?? [])].find((e) => e.getBoundingClientRect().width > 0) ?? null;
const NEXT = inside('[aria-label="Next slide"]');
const REHEARSE = (): HTMLElement | null => [...(overlay()?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => b.textContent?.trim() === 'Rehearse') ?? null;
const FULLSCREEN = inside('[aria-label="Fullscreen"]');
const STAGE = inside('[aria-label="Stage"]');
const PRESENT = visible('[data-demo="present"]');

export function presentSteps({ screen, touch }: TourScreen): TourStep[] {
	return [
		...reach(PRESENT, 'Present', {
			say: L.intro,
			click: true,
			at: 'begin',
			act: (a) => {
				a.setMenu(false);
				a.setPresent(true);
			},
			until: () => NEXT() !== null,
			settle: 900,
		}),
		{ say: touch ? L.moveTouch : L.move, point: NEXT, click: true, at: 'arrows', act: (a) => a.press(NEXT), settle: 900 },
		// Put the deck back on the slide it opened on, so leaving Present does not leave the Studio a slide ahead.
		{ instant: true, act: (a) => a.press(inside('[aria-label="Previous slide"]')), settle: 300 },
		{ say: touch ? L.slidesTouch : L.slides, point: inside('[aria-label="Slides"]'), settle: 700 },
		{ say: L.venue, point: inside('[aria-label^="Venue"]'), settle: 700 },
		{ say: screen === 'phone' ? L.rehearsePhone : L.rehearse, point: REHEARSE, settle: 700 },
		// Stage needs 768 px, so the narrowest tablets leave it out of the line as a phone does.
		{ say: touch ? L.screenTablet : L.screen, point: FULLSCREEN, when: () => STAGE() !== null, settle: 700 },
		{ say: L.screenPhone, point: FULLSCREEN, when: () => STAGE() === null, settle: 700 },
		{ say: L.captions, point: inside('[aria-label="Captions"]'), settle: 700 },
		{ say: L.guide, point: inside('[aria-label^="Progress rail"]'), settle: 700 },
		{ say: touch ? L.exitTouch : L.exit, point: inside(EXIT), click: true, at: touch ? 'X' : 'Escape', act: (a) => a.setPresent(false), until: () => overlay() === null, settle: 700 },
		{ say: L.close, settle: 700 },
	];
}

export const present: TourBuild = (on) => toWalkthrough(presentSteps(on));
