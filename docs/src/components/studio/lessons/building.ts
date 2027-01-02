// BUILDING — the slides people reach for after the first one: charts, tables, comparisons, images,
// and the speaker notes behind them.
//
// Loaded on demand, like every track (catalog.ts). The four "add a …" lessons share one shape:
// open the gallery, narrow it by typing, pick the card, then open the text it made. The lesson types
// into the gallery's own search box rather than asking the user to. Steps and endings: ./steps.ts;
// every line lives in ./lines.ts.

import { openGallery } from './basics';
import { type Aim, card, type LessonBuild, SEL, settle, tabNamed, yourTurn } from './lesson-kit';
import { LESSON_LINES } from './lines';
import { AT, composing, find, lesson, named, on, openEditor, phone, step, tablet, tell } from './steps';

type InsertLines = Record<'what' | 'press' | 'search' | 'pick' | 'edit', string> & { editCompose?: string };

const ACTIVE = `${SEL.editor} .cs-slide-active`;

/** "How do I add a <kind>?": open the gallery, type the kind, pick its card, say how to edit it. `part` is what the last
 *  line talks about in Compose. */
function insertLesson(L: InsertLines, query: string, component: string, part: Aim): LessonBuild {
	const pick = card(component);
	return lesson(async (ctx) => {
		await tell(ctx, { say: L.what });
		await openGallery(ctx, L);
		await find(ctx, SEL.pickerSearch);
		await tell(ctx, { say: L.search, point: SEL.pickerSearch, act: (a) => a.type(SEL.pickerSearch, query) });
		await step(ctx, { say: L.pick, target: pick, perform: (a) => a.press(pick), effect: () => !on(SEL.pickerSearch) });
		// The last line says how to edit what was added, in the mode the author writes in and with that text on screen:
		// Compose, the default, shows a table as a table and a picture as a picture (2026-11-10-compose-first.md).
		await openEditor(ctx);
		if (composing()) await find(ctx, part);
		if (composing() && L.editCompose) await tell(ctx, { say: L.editCompose, point: part });
		else if (composing()) await tell(ctx, { say: L.edit, point: part });
		else await tell(ctx, { say: L.edit, point: SEL.editor });
	});
}

const N = LESSON_LINES['speaker-notes'];
const NOTES_TAB = tabNamed('[aria-label="Slide settings sections"]', 'Asides');
const SETTINGS_ROW = named('[role="menuitem"]', 'Slide settings');

const speakerNotes = lesson(async (ctx) => {
	await tell(ctx, { say: N.what });
	if (!phone()) await tell(ctx, { say: N.stage });
	await tell(ctx, { say: N.share });
	const shown = () => NOTES_TAB() != null || on(SEL.notesField);
	// Already open (the panel offered this lesson): its button is a toggle, so asking for it now would close the panel.
	if (!shown()) {
		if (phone()) {
			await step(ctx, { say: N.deck, target: AT.deckSettings, perform: (a) => a.run('slide-settings'), effect: () => shown() || on(AT.slideScope) });
			if (!shown()) await step(ctx, { say: N.slide, target: AT.slideScope, perform: (a) => a.press(AT.slideScope), effect: shown });
		} else {
			await openEditor(ctx);
			const direct = await settle(ctx, () => on(SEL.slideSettings), 1500);
			if (!direct && !tablet()) await step(ctx, { say: N.craft, target: AT.craft, perform: (a) => a.press(AT.craft), effect: () => on(SEL.slideSettings) });
			if (direct || !tablet()) await step(ctx, { say: N.press, target: SEL.slideSettings, perform: (a) => a.run('slide-settings'), effect: shown });
			else {
				const who = await step(ctx, { say: N.more, target: AT.moreEditor, perform: (a) => a.run('slide-settings'), effect: () => shown() || SETTINGS_ROW() != null });
				if (who === 'user') await step(ctx, { say: N.choose, target: SETTINGS_ROW, perform: (a) => a.press(SETTINGS_ROW), effect: shown });
			}
		}
	}
	if (!on(SEL.notesField)) await step(ctx, { say: N.tab, target: NOTES_TAB, perform: (a) => a.press(NOTES_TAB), effect: () => on(SEL.notesField) });
	await find(ctx, SEL.notesField);
	// No `perform`: the words are theirs.
	await yourTurn(ctx, { say: N.write, target: SEL.notesField });
});

export const BUILDING = {
	'add-chart': insertLesson(LESSON_LINES['add-chart'], 'chart', 'bar', ACTIVE),
	'add-table': insertLesson(LESSON_LINES['add-table'], 'table', 'table', `${ACTIVE} td`),
	'add-comparison': insertLesson(LESSON_LINES['add-comparison'], 'compare', 'split-compare', ACTIVE),
	'add-image': insertLesson(LESSON_LINES['add-image'], 'image', 'image', [`${ACTIVE} .cs-img-btn`, `${ACTIVE} img`]),
	'speaker-notes': speakerNotes,
} as const satisfies Record<string, LessonBuild>;
