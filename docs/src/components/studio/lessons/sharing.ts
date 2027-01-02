// SHARING — handing the finished deck to someone who does not use Feybon: the webpage player and
// PowerPoint.
//
// Loaded on demand, like every track (catalog.ts). Both lessons take the PDF lesson's shape (Share,
// then the format's row, then its options) and stop at the Download button: the file is the user's
// to make, so a lesson never downloads for them. Steps and endings: ./steps.ts; every line lives in
// ./lines.ts.

import { type LessonBuild, SEL, yourTurn } from './lesson-kit';
import { LESSON_LINES } from './lines';
import { element, find, lesson, on, step, tell } from './steps';

const H = LESSON_LINES['share-html'];
const P = LESSON_LINES['share-pptx'];

const EDITABLE = '[role="switch"][aria-label="Editable text"]';

const STRIP = '[role="switch"][aria-label="Strip speaker notes"]';

/** The part of the Share panel that scrolls: a finger that scrolls it to see the control is not taking over. Its title bar, with
 *  the way back, is outside. */
const scrolls = (inside: string) => (): HTMLElement | null => {
	for (let el = element(inside)?.parentElement; el; el = el.parentElement) if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
	return null;
};
const OPTIONS = scrolls(STRIP);

const shareHtml = lesson(async (ctx) => {
	await tell(ctx, { say: H.what });
	await step(ctx, { say: H.share, target: SEL.share, perform: (a) => a.run('share'), effect: () => on(SEL.shareHtml) });
	await step(ctx, { say: H.html, target: SEL.shareHtml, perform: (a) => a.press(SEL.shareHtml), effect: () => on(SEL.htmlDownload) });
	// No `perform`: downloading a file is the one step a lesson never takes for the user.
	await find(ctx, STRIP);
	await tell(ctx, { say: H.strip, point: STRIP, allow: [STRIP, OPTIONS] });
	await find(ctx, SEL.htmlDownload);
	await yourTurn(ctx, { say: H.download, target: SEL.htmlDownload, allow: [STRIP, OPTIONS] });
	await tell(ctx, { say: H.next });
});

const sharePptx = lesson(async (ctx) => {
	await tell(ctx, { say: P.what });
	await step(ctx, { say: P.share, target: SEL.share, perform: (a) => a.run('share'), effect: () => on(SEL.sharePptx) });
	await step(ctx, { say: P.pptx, target: SEL.sharePptx, perform: (a) => a.press(SEL.sharePptx), effect: () => on(SEL.pptxDownload) });
	await find(ctx, EDITABLE);
	await tell(ctx, { say: P.editable, point: EDITABLE, allow: [EDITABLE] });
	// No `perform`, as above. Scrolled to first: on a phone the button is below the switch.
	await find(ctx, SEL.pptxDownload);
	await yourTurn(ctx, { say: P.download, target: SEL.pptxDownload, allow: [EDITABLE] });
});

export const SHARING = {
	'share-html': shareHtml,
	'share-pptx': sharePptx,
} as const satisfies Record<string, LessonBuild>;
