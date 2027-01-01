// ② Welcome — the first-run tour, spoken. Angle: a three-minute master class in the surfaces
// that matter, in the order a newcomer needs them: write → see → arrange → style → move around →
// share. It touches nothing the visitor owns (no new deck, no typing): it walks the deck that is
// already open, so ending it early costs nothing and finishing it changes nothing.
//
// Every line is a member of TOUR_LINES (lines.ts), because the voice is recorded ahead of time.
// The voice leans toward whatever the cursor points at (Vetrina's `setPan`), so the editor speaks
// from the left and the Share button from the right without any script here saying so.

import { loadSettings } from '../studio-store';
import { TOUR_LINES as L } from './lines';
import { close, menuRow, openMenu, panel, panelTitle, reach, SEL, type TourBuild, type TourScreen, type TourStep, toWalkthrough, visible } from './tour-kit';

/** The slide strip, or the slide map that replaces it beside a slide. */
const rail = (): HTMLElement | null => document.querySelector<HTMLElement>(SEL.rail) ?? document.querySelector<HTMLElement>('[data-map-rail]');
/** The one "New slide" door on screen (the strip's, or the editor's while the preview is collapsed). */
const addSlide = visible('[aria-label="New slide"]');
/** The on-screen button of a writing mode (the phone bar and the header share the accessible name). */
const modeButton = (name: string) => visible(`[aria-label="${name}"]`);
const composeToggle = modeButton('Compose — rich editor');
const sourceToggle = modeButton('Markdown source');
/** True unless the visitor chose Source. Tours leave the mode alone, so the script follows it: Compose is the default
 *  and gets the Compose wording; a visitor who chose Source hears the Markdown wording it always had. Read from the
 *  stored setting, not the DOM: on a phone the editor is not mounted yet when the tour is built. */
const inCompose = (): boolean => loadSettings().editMode === 'compose';
const fixAll = visible('[aria-label="Fix all issues"]');
/** The nth slide button in the strip (1-based), so the tour can show that a click jumps there. */
const railSlide = (n: number) => (): HTMLElement | null => document.querySelector<HTMLElement>(`${SEL.rail} button:nth-child(${n})`);
const reshape = visible('[aria-label="Reshape slide"]');
/** The Read · Write · Craft control as one thing: the group that holds the Write button. */
const posture = (): HTMLElement | null => document.querySelector<HTMLElement>('[aria-label="Write — editor + preview"]')?.parentElement ?? null;

const shows = (find: () => HTMLElement | null) => () => find() !== null;
/** The layout's name on a slide's divider in Compose, which opens the same choices Reshape does. */
const layoutName = visible('[aria-label^="Layout: "]');
/** The deck's palette; its panel when the visitor left another of its tabs open. */
const palette = (title: string) => (): HTMLElement | null => visible('[aria-label="Choose deck palette"]')() ?? panelTitle(title)();
/** The line about the deck's look: press the door to its settings, then ring the palette in them. */
const look = (door: () => HTMLElement | null, title: string): TourStep[] => [{ ...panel(L.theme, door, 'Deck', title), gesture: undefined, circle: palette(title) }, close];
const jump: TourStep[] = [
	// Show the jump the line promised, then put the deck back on the slide the visitor had.
	{ point: railSlide(3), click: true, act: (a) => a.gotoSlide(2), settle: 1400 },
	{ point: railSlide(1), click: true, act: (a) => a.gotoSlide(0), settle: 700 },
];

/** The beats, exposed so a test can check every spoken line against TOUR_LINES. */
export function welcomeSteps({ screen }: TourScreen, compose: boolean = inCompose()): TourStep[] {
	const write = compose ? L.writeCompose : L.write;
	// The OTHER mode, so the beat always introduces the one the visitor is not in.
	const other: TourStep = compose ? { say: L.source, point: sourceToggle, settle: 700 } : { say: L.compose, point: composeToggle, settle: 700 };
	const strip: TourStep[] = [{ say: L.rail, point: rail, at: 'strip', settle: 500 }, ...jump, { say: L.add, point: addSlide, settle: 700 }];
	const ends: TourStep[] = [
		...reach(visible('[data-demo="present"]'), 'Present', { say: L.present, at: 'Present', settle: 700 }),
		...reach(visible('[data-demo="share"]'), 'Share', { say: L.share, at: 'Share', settle: 500 }),
		{ say: L.close, settle: 600 },
	];

	if (screen === 'phone') {
		return [
			{ say: L.hello, settle: 500 },
			// One pane at a time: say where you write and what is there, then flip to where it appears.
			{ say: write, point: SEL.paneEdit, click: true, act: (a) => a.setMobilePane('edit'), settle: 400 },
			{ say: L.layout, point: layoutName, when: shows(layoutName), settle: 700 },
			other,
			{ say: L.preview, point: SEL.panePreview, click: true, act: (a) => a.setMobilePane('preview'), circle: SEL.preview, settle: 500 },
			...strip,
			...look(visible('[aria-label="Slide & deck"]'), 'Settings'),
			openMenu,
			{ say: L.search, point: menuRow('Search'), at: 'Search', settle: 700 },
			close,
			...ends,
		];
	}
	const craft = visible('[aria-label="Craft — every panel"]');
	return [
		{ say: L.hello, settle: 500 },
		{ say: write, point: SEL.editor, circle: SEL.editor, settle: 700 },
		{ say: L.preview, point: SEL.preview, circle: SEL.preview, settle: 700 },
		...strip,
		// The editor's toolbar folds Reshape and Fix all away in a narrow window or on an upright tablet.
		{ say: L.reshape, point: reshape, when: shows(reshape), settle: 700 },
		{ say: L.layout, point: layoutName, when: () => reshape() === null && layoutName() !== null, settle: 700 },
		other,
		{ say: L.fixAll, point: fixAll, when: shows(fixAll), settle: 700 },
		{ say: L.posture, point: posture, settle: 700 },
		// Craft, just named, is where the deck's settings are: go there, show them, and come back.
		{ point: craft, click: true, act: (a) => a.setPosture('craft'), settle: 600 },
		...(screen === 'desktop' ? look(visible('[aria-label="Deck scope"]'), 'Deck settings') : [openMenu, ...look(menuRow('Slide & deck'), 'Deck settings')]),
		{ instant: true, act: (a) => a.setPosture('write'), settle: 400 },
		{ say: L.search, point: visible('[data-demo="search"]'), at: 'Search', settle: 700 },
		...ends,
	];
}

export const welcome: TourBuild = (on) => toWalkthrough(welcomeSteps(on));
