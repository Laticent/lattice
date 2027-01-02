// BASICS — the first six lessons: the things everyone needs on day one.
//
// Loaded on demand: the Studio bundle carries only `catalog.ts`; this file arrives through
// `import()` the first time someone opens a lesson. Each lesson runs on the deck the user has open.
// Steps and endings: ./steps.ts. Every line a lesson says lives in ./lines.ts, because each one has
// a recorded clip.

import { hasFinePointer } from '@/lib/use-breakpoint';
import { storyboard } from '../../../lib/vetrina/index.js';
import { aim, type LessonActions, type LessonBuild, type LessonCtx, SEL, tell as sayOnly, settle, TURN_MS, yourTurn } from './lesson-kit';
import { LESSON_LINES, SHARED_LINES } from './lines';
import { AT, composing, editorText, find, lesson, letThemType, named, needsSlide, on, openEditor, phone, showSlide, step, stopHere, tablet, tell } from './steps';

/** The slide "Write a slide" adds when it does the step for the user. */
const SAMPLE_SLIDE = '## Your next idea\n\n- One point per line\n- Keep each slide to one message';

/** How long someone who pressed into their text has to change something. */
const TYPING_MS = 20_000;

/** The palette "Change the palette" switches to: carbone when the deck is not already wearing it,
 *  because a graphite deck is unmistakably different from every light default. */
function contrastPalette(current: string, palettes: readonly string[]): string {
	if (current !== 'carbone' && palettes.includes('carbone')) return 'carbone';
	return palettes.find((p) => p !== current) ?? current;
}

const S = SHARED_LINES;
const N = LESSON_LINES['new-deck'];
const I = LESSON_LINES['import-deck'];
const W = LESSON_LINES['write-slide'];
const A = LESSON_LINES['add-slide'];
const T = LESSON_LINES['change-theme'];
const P = LESSON_LINES.present;
const E = LESSON_LINES['export-pdf'];

const presentDialog = (): boolean => document.querySelector('[role="dialog"][aria-label="Present"]') != null;
const deckName = (): string => document.querySelector(SEL.deckSwitcher)?.textContent ?? '';

const newDeck = lesson(async (ctx, env) => {
	const was = env.deckId();
	const made = () => !on(SEL.newDeck) && env.deckId() !== was;
	const who = await step(ctx, { say: N.press, target: SEL.deckSwitcher, perform: (a) => a.run('new-deck'), effect: () => on(SEL.newDeck) || made() });
	if (who === 'user') await step(ctx, { say: N.choose, target: SEL.newDeck, perform: (a) => a.press(SEL.newDeck), effect: made });
	await tell(ctx, { say: N.done, point: SEL.deckSwitcher });
});

/** What the import lesson brings in: nobody has a file at hand just to learn where Import is. */
const SAMPLE_NAME = 'A sample from a file';
const SAMPLE_DECK = `<!-- @meta{title} -->\n\n# ${SAMPLE_NAME}\n\n\`Imported\`\n\nThis deck came in through Import.\n\n---\n\n<!-- @meta{cards-grid, class=three} -->\n\n## It is an ordinary deck now.\n\n- Change it\n  - Press any word and type.\n- Add to it\n  - New slide puts one after this.\n- Delete it\n  - Use the trash beside its name.\n`;
const importRow = named('[role="menu"] [role="menuitem"]', 'Import deck');
const sampleRow = named('[role="menu"] [role="menuitem"]', SAMPLE_NAME);

/** Hand the sample to the Studio's own file input, so it goes through the real Import: same reader, same new deck. */
function importSample(): void {
	const input = document.querySelector<HTMLInputElement>('input[type="file"][data-testid="deck-import-input"]');
	if (!input) return;
	const files = new DataTransfer();
	files.items.add(new File([SAMPLE_DECK], 'sample.md', { type: 'text/markdown' }));
	input.files = files.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
}

const importDeck = lesson(async (ctx) => {
	await tell(ctx, { say: I.what });
	const was = deckName();
	const opened = () => deckName() !== was;
	const who = await step(ctx, { say: I.press, target: SEL.deckSwitcher, perform: importSample, effect: () => importRow() != null || opened() });
	if (who === 'user') {
		// Pointed at, never pressed: pressing it opens the device's file chooser, with nothing in it to choose.
		await tell(ctx, { say: I.row, point: importRow, act: importSample });
		if (!(await settle(ctx, () => opened() && sampleRow() != null, 8000))) await stopHere(ctx, { say: S.stuck });
		// The menu is still open, with the new deck in it: pressing its name closes the menu on it.
		await step(ctx, { say: I.pick, target: sampleRow, perform: (a) => a.press(sampleRow), effect: () => importRow() == null });
	}
	await tell(ctx, { say: I.kinds });
	await tell(ctx, { say: I.exports });
	await tell(ctx, { say: I.done, point: SEL.deckSwitcher });
});

/** Words to press in the editor: the current slide's first line in Compose, its heading in Source. */
const WORDS = `${SEL.editor} .cs-slide-active :is(h1, h2, h3, p, li)`;
const sourceHeading = (): HTMLElement | null => named(`${SEL.editor} .cm-line`, '#')() ?? document.querySelector<HTMLElement>(`${SEL.editor} .cm-content`);

const writeSlide = lesson(async (ctx) => {
	await openEditor(ctx);
	// Compose, the default, teaches no markup; a writer who chose Source learns the Markdown (2026-11-10-compose-first.md).
	if (composing()) {
		await tell(ctx, { say: W.plainCompose, point: SEL.editor });
		await tell(ctx, { say: W.headingCompose, point: SEL.editor });
	} else {
		await tell(ctx, { say: W.plain, point: SEL.editor });
		await tell(ctx, { say: W.dashes, point: SEL.editor });
	}
	const before = editorText();
	const changed = () => editorText() !== before;
	// Their keys are this lesson: each press and key in the text counts as their turn until the slide has followed.
	const words = composing() ? WORDS : sourceHeading;
	await find(ctx, words);
	const typing = letThemType(ctx);
	// Point as the line goes up, as a turn does: `tell` reads its line first, and a quick reader would press before the cursor got there.
	await storyboard<LessonActions>('', [{ say: W.turn, point: aim(words) }])(ctx);
	await settle(ctx, typing.used, TURN_MS);
	if (!typing.used()) {
		typing.stop();
		await tell(ctx, { say: S.takeover, act: (a) => a.appendSlide(SAMPLE_SLIDE) });
		await showSlide(ctx);
		await tell(ctx, { say: W.made, circle: SEL.preview });
		return;
	}
	if (!(await settle(ctx, changed, TYPING_MS))) await stopHere(ctx, { say: W.idle });
	if (on(SEL.preview)) {
		await tell(ctx, { say: W.live, circle: SEL.preview });
		typing.stop();
		return;
	}
	// A phone shows the slide in the text's place: they may go on typing until they press Preview.
	await showSlide(ctx, [SEL.editor]);
	typing.stop();
	await tell(ctx, { say: W.live, circle: SEL.preview });
});

/** Open the slide gallery through New slide, which splits in place into Before | After. */
export async function openGallery(ctx: LessonCtx, L: { press: string }): Promise<void> {
	const open = () => on(SEL.pickerSearch);
	// A blank deck in Compose has a start grid where New slide would be.
	await settle(ctx, () => on(SEL.addSlide) || on(AT.browseAll) || on(AT.editThisSlide), 8000);
	if (on(AT.browseAll)) {
		await step(ctx, { say: S.browse, target: AT.browseAll, perform: (a) => a.press(AT.browseAll), effect: open });
		return;
	}
	// At the Read stop the strip offers Edit this slide where New slide would be.
	if (on(AT.editThisSlide)) await openEditor(ctx);
	await step(ctx, { say: L.press, target: SEL.addSlide, perform: (a) => a.run('insert'), effect: () => open() || on(SEL.addAfter) });
	if (!open()) await step(ctx, { say: S.after, target: SEL.addAfter, perform: (a) => a.press(SEL.addAfter), effect: open });
}

/** Blank, or the first card when a search has left Blank out. */
const ANY_CARD = [SEL.pickerBlank, `${AT.cards} [aria-label^="Insert "]`];

const addSlide = lesson(async (ctx, env) => {
	const blank = env.blank();
	await openGallery(ctx, A);
	// The search box and every card are theirs to use: these two lines name them.
	const allow = [SEL.pickerSearch, AT.cards];
	const picked = () => !on(SEL.pickerSearch);
	await tell(ctx, { say: A.cards, point: SEL.pickerSearch, allow });
	if (!picked()) await step(ctx, { say: A.pick, target: ANY_CARD, allow, perform: (a) => a.press(ANY_CARD), effect: picked });
	await showSlide(ctx);
	if (blank) await tell(ctx, { say: A.first, circle: SEL.preview });
	else await tell(ctx, { say: A.placed, circle: SEL.preview });
});

const deckRow = named('[role="menuitem"]', 'Slide & deck');
const palettePicker = '[aria-label="Choose deck palette"]';
const paletteRow = (name: string) => `[role="option"][data-value="${name}"]`;

const changeTheme = lesson(async (ctx, env) => {
	const open = () => on(palettePicker);
	await needsSlide(ctx, env);
	await tell(ctx, { say: T.what });
	if (!open()) {
		if (tablet()) {
			await step(ctx, { say: T.menu, target: AT.menu, perform: (a) => a.menu(true), effect: () => deckRow() != null });
			await step(ctx, { say: T.row, target: deckRow, perform: (a) => a.press(deckRow), effect: open });
		} else {
			const button = phone() ? AT.deckSettings : AT.deckScope;
			if (!on(button)) await step(ctx, { say: T.craft, target: AT.craft, perform: (a) => a.press(AT.craft), effect: () => on(button) });
			await step(ctx, { say: T.deck, target: button, perform: (a) => a.press(button), effect: open });
		}
	}
	await step(ctx, { say: T.open, target: palettePicker, perform: (a) => a.press(palettePicker), effect: () => document.querySelector(paletteRow(env.palette)) != null });
	// Not the one it shows already: the deck's own, or the Studio's when the deck is on Auto.
	const own = document.querySelector('[role="option"][aria-selected="true"]')?.getAttribute('data-value') ?? '';
	const next = paletteRow(contrastPalette(env.palettes.includes(own) ? own : env.palette, env.palettes));
	await step(ctx, { say: T.pick, target: next, perform: (a) => a.press(next), effect: () => document.querySelector(next) == null });
	if (on(AT.sheetBack)) await step(ctx, { say: T.back, target: AT.sheetBack, perform: (a) => a.press(AT.sheetBack), effect: () => !on(AT.sheetBack) });
	await showSlide(ctx);
	await tell(ctx, { say: T.done, circle: SEL.preview });
	await tell(ctx, { say: T.studio });
});

const present = lesson(async (ctx, env) => {
	await needsSlide(ctx, env);
	await step(ctx, { say: P.press, target: SEL.present, perform: (a) => a.run('present'), effect: presentDialog });
	// Present fills a phone on its side too, so this line never asks for the phone to be turned.
	if (hasFinePointer()) await sayOnly(ctx, { say: P.keys });
	else await sayOnly(ctx, { say: P.swipe });
});

const exportPdf = lesson(async (ctx) => {
	await step(ctx, { say: E.share, target: SEL.share, perform: (a) => a.run('share'), effect: () => on(SEL.sharePdf) });
	await step(ctx, { say: E.pdf, target: SEL.sharePdf, perform: (a) => a.press(SEL.sharePdf), effect: () => on(SEL.pdfDownload) });
	// No `perform`: downloading a file is the one step a lesson never takes for the user.
	await find(ctx, SEL.pdfDownload);
	await yourTurn(ctx, { say: E.download, target: SEL.pdfDownload });
	await tell(ctx, { say: E.next });
});

export const BASICS = {
	'new-deck': newDeck,
	'import-deck': importDeck,
	'write-slide': writeSlide,
	'add-slide': addSlide,
	'change-theme': changeTheme,
	present,
	'export-pdf': exportPdf,
} as const satisfies Record<string, LessonBuild>;
