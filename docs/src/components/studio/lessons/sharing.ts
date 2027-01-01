// SHARING — handing the finished deck to someone who does not use Feybon: the webpage player and
// PowerPoint.
//
// Loaded on demand, like every track (catalog.ts). Both lessons take the PDF lesson's shape (Share,
// then the format's row, then its options) and stop at the Download button: the file is the user's
// to make, so a lesson never downloads for them. Steps and endings: ./steps.ts; every line lives in
// ./lines.ts.

import { type LessonBuild, SEL, tell, yourTurn } from './lesson-kit';
import { LESSON_LINES } from './lines';
import { lesson, on, step } from './steps';

const H = LESSON_LINES['share-html'];
const P = LESSON_LINES['share-pptx'];

const shareHtml = lesson(async (ctx) => {
	await tell(ctx, { say: H.what });
	await step(ctx, { say: H.share, target: SEL.share, perform: (a) => a.run('share'), effect: () => on(SEL.shareHtml) });
	await step(ctx, { say: H.html, target: SEL.shareHtml, perform: (a) => a.press(SEL.shareHtml), effect: () => on(SEL.htmlDownload) });
	// No `perform`: downloading a file is the one step a lesson never takes for the user.
	await yourTurn(ctx, { say: H.download, target: SEL.htmlDownload });
	await tell(ctx, { say: H.next });
});

const sharePptx = lesson(async (ctx) => {
	await tell(ctx, { say: P.what });
	await step(ctx, { say: P.share, target: SEL.share, perform: (a) => a.run('share'), effect: () => on(SEL.sharePptx) });
	await step(ctx, { say: P.pptx, target: SEL.sharePptx, perform: (a) => a.press(SEL.sharePptx), effect: () => on(SEL.pptxDownload) });
	// No `perform`, as above.
	await yourTurn(ctx, { say: P.download, target: SEL.pptxDownload });
	await tell(ctx, { say: P.next });
});

export const SHARING = {
	'share-html': shareHtml,
	'share-pptx': sharePptx,
} as const satisfies Record<string, LessonBuild>;
