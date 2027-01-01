// ③ Read — the quiet view. Angle: what Read is FOR (looking, not editing), shown by doing the two
// things it offers: jump around the strip, and turn the deck into an article. It changes nothing the
// visitor owns, and the layout reset/restore puts them back in the stop they started in.
//
// The same beats on every screen: Read has the same strip, menu and buttons on a phone. Every line is a member of READ_LINES.

import { READ_LINES as L } from './lines';
import { buttonLabeled, close, menuRow, openMenu, q, reach, SEL, type TourBuild, type TourStep, toWalkthrough, visible } from './tour-kit';

const strip = (): HTMLElement | null => document.querySelector<HTMLElement>(SEL.rail) ?? document.querySelector<HTMLElement>('[aria-label^="Slide 1"]')?.parentElement ?? null;
/** The article itself: its bar is there first, over a line that says it is being built. */
const ARTICLE_TEXT = '.st-read-article';
const ARTICLE = visible('[aria-label="Read as an article"]');
const BACK = buttonLabeled('Back to the deck');

export function readSteps(): TourStep[] {
	return [
		{ say: L.intro, settle: 700 },
		{ say: L.strip, point: strip, settle: 500 },
		// Show the jump the line promised, then put the deck back on the slide the visitor had.
		{ point: q('[aria-label^="Slide 3"]'), click: true, act: (a) => a.press('[aria-label^="Slide 3"]'), settle: 1500 },
		{ point: q('[aria-label^="Slide 1"]'), click: true, act: (a) => a.press('[aria-label^="Slide 1"]'), settle: 700 },
		openMenu,
		{ say: L.theme, point: menuRow('Dark'), settle: 700 },
		close,
		{ say: L.article, point: ARTICLE, click: true, at: 'article', act: (a) => a.press(ARTICLE), until: () => document.querySelector(ARTICLE_TEXT) !== null, settle: 1600 },
		{ say: L.back, point: BACK, click: true, at: 'Back', act: (a) => a.press(BACK), until: () => ARTICLE() !== null, settle: 900 },
		{ say: L.edit, point: visible('[aria-label="Edit this slide"]'), settle: 700 },
		...reach(visible('[data-demo="present"]'), 'Present', { say: L.actions, at: 'Present', settle: 700 }),
		{ say: L.close, settle: 700 },
	];
}

export const read: TourBuild = () => toWalkthrough(readSteps());
