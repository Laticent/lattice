// POLISH — checking and changing a deck that already has its words: Coach, Fix all, a slide's
// layout, and light or dark.
//
// Loaded on demand, like every track (catalog.ts). These run on whatever deck is open, so a lesson
// with nothing to work on (no fixable issue, a slide with one look) says so and ends unfinished.
// Steps and endings: ./steps.ts; every line lives in ./lines.ts.

import { type LessonActions, type LessonBuild, letThem, SEL, settle, visible } from './lesson-kit';
import { LESSON_LINES, SHARED_LINES as S } from './lines';
import { AT, composing, element, find, lesson, named, needsSlide, on, openEditor, phone, showSlide, step, stopHere, tablet, tell } from './steps';

const C = LESSON_LINES.coach;
const F = LESSON_LINES['fix-all'];
const R = LESSON_LINES.reshape;
const M = LESSON_LINES['light-dark'];

const coachRow = named('[role="menuitem"]', 'Coach');

/** The list of what to fix, in the same panel as the scores. Absent when there is nothing. */
const FINDINGS = '[data-demo="coach-findings"]';

const coach = lesson(async (ctx, env) => {
	await needsSlide(ctx, env);
	await tell(ctx, { say: C.what });
	const open = () => on(SEL.coachRead);
	// Coach's button is a toggle: asking someone to press it while Coach is open would close it.
	if (!open() && !on(SEL.coach)) {
		if (tablet()) {
			const who = await step(ctx, { say: C.menu, target: AT.menu, perform: (a) => a.run('coach'), effect: () => open() || coachRow() != null });
			if (who === 'user') await step(ctx, { say: C.choose, target: coachRow, perform: (a) => a.press(coachRow), effect: open });
		} else await step(ctx, { say: C.craft, target: AT.craft, perform: (a) => a.press(AT.craft), effect: () => on(SEL.coach) });
	}
	if (!open()) await step(ctx, { say: C.press, target: SEL.coach, perform: (a) => a.run('coach'), effect: open });
	await tell(ctx, { say: C.list, point: SEL.coachRead, circle: SEL.coachRead });
	// The list is below the scores, out of sight: go to it for the line about fixing.
	if (await settle(ctx, () => on(FINDINGS), 2000)) await find(ctx, FINDINGS);
	await tell(ctx, { say: C.next, point: FINDINGS });
});

const fixRow = named('[role="menuitem"], [role="dialog"] button', 'Fix all issues');

const UNDO = 'button[aria-label^="Undo"]';

/** The Studio's root, once it has checked the deck's text. */
const CHECKED = '[data-assessed-chars]';

/** A slide with one mistake Fix all can repair, for a deck with none: each card's title and text share a line. */
const TO_FIX = '<!-- @meta{cards-grid} -->\n\n## Three bets\n\n- **Speed.** Ship every week\n- **Trust.** Keep each promise\n- **Reach.** Open two markets';

const fixAll = lesson(async (ctx, env) => {
	// The command is in the action list only while there is something to fix, which the Studio knows once it has checked the
	// deck. On a slow phone that is after the lesson starts, and "nothing needs fixing" before then is false.
	const fixed = () => !env.can('fix-all');
	await tell(ctx, { say: F.what });
	if (!(await settle(ctx, () => !fixed() || element(CHECKED) != null, 20_000))) await stopHere(ctx, { say: S.stuck });
	const nothing = fixed();
	if (nothing) {
		await tell(ctx, { say: F.nothing, act: (a) => a.appendSlide(TO_FIX) });
		if (!(await settle(ctx, () => !fixed(), 20_000))) await stopHere(ctx, { say: S.stuck });
	}
	await openEditor(ctx);
	if (on(SEL.fixAll)) await step(ctx, { say: F.press, target: SEL.fixAll, perform: (a) => a.run('fix-all'), effect: fixed });
	else {
		const open = { perform: (a: LessonActions) => a.run('fix-all'), effect: () => fixed() || fixRow() != null };
		const who = phone() ? await step(ctx, { say: F.menu, target: AT.menu, ...open }) : await step(ctx, { say: F.more, target: AT.moreEditor, ...open });
		if (who === 'user') await step(ctx, { say: F.choose, target: fixRow, perform: (a) => a.press(fixRow), effect: fixed });
	}
	if (nothing) {
		// The line asks for Undo: using it now is doing what it says, by its button or by its keys.
		const undoing = letThem(ctx, (e) => (e instanceof KeyboardEvent ? e.metaKey || e.ctrlKey || e.key === 'Meta' || e.key === 'Control' : e.target instanceof Element && e.target.closest(UNDO) != null));
		await tell(ctx, { say: F.sample, point: UNDO });
		undoing.stop();
	} else await tell(ctx, { say: F.undo, point: SEL.editor });
});

// Compose's own layout button, on the slide the author is on, and that one alone. Compose hides that button while the page moves, and a fallback to any layout button then found
// the next slide's: the lesson changed a slide nobody was looking at.
const LAYOUT = `${SEL.editor} .cs-slide-active .cs-sb-layout`;
const LOOK = '[role="dialog"] [data-look][aria-pressed="false"]';
/** The layouts that keep this slide's text, when it has any. */
const KEEPS = '[aria-labelledby="lm-keeps"] [role="option"][aria-selected="false"]';
const DONE = named('[role="dialog"] button', 'Done');
const lookNow = (): string => document.querySelector('[role="dialog"] [data-look][aria-pressed="true"]')?.textContent ?? '';

const reshape = lesson(async (ctx, env) => {
	await needsSlide(ctx, env);
	await tell(ctx, { say: R.what });
	await openEditor(ctx);
	const button = element(SEL.reshape);
	if (!composing() && button instanceof HTMLButtonElement) {
		if (button.disabled) await stopHere(ctx, { say: R.unavailable });
		await step(ctx, { say: R.reshape, target: SEL.reshape, perform: (a) => a.press(SEL.reshape), effect: () => on(SEL.reshapeTile) });
		const tile = visible(SEL.reshapeTile)();
		await step(ctx, { say: R.pick, target: SEL.reshapeTile, perform: (a) => a.press(SEL.reshapeTile), effect: () => tile?.getAttribute('aria-pressed') !== 'false' || !tile.isConnected });
	} else {
		if (!composing()) await step(ctx, { say: R.compose, target: AT.composeMode, perform: (a) => a.press(AT.composeMode), effect: () => composing() && on(LAYOUT) });
		await find(ctx, LAYOUT);
		if (element(LAYOUT)?.matches(':disabled')) await stopHere(ctx, { say: R.unavailable });
		await step(ctx, { say: R.press, target: LAYOUT, perform: (a) => a.press(LAYOUT), effect: () => DONE() != null });
		// The looks are drawn after the box opens: wait for them before saying there are none.
		if (!(await settle(ctx, () => on(LOOK), 4000))) await stopHere(ctx, { say: R.unavailable });
		const was = lookNow();
		await step(ctx, { say: R.pick, target: LOOK, perform: (a) => a.press(LOOK), effect: () => lookNow() !== was });
		if (on(KEEPS)) await tell(ctx, { say: R.layouts, point: KEEPS });
		await step(ctx, { say: R.close, target: DONE, perform: (a) => a.press(DONE), effect: () => DONE() == null });
	}
	if (phone()) await showSlide(ctx);
	await tell(ctx, { say: R.done, circle: SEL.preview });
});

const mode = (): string => document.documentElement.dataset.mode || 'light';

const lightDark = lesson(async (ctx, env) => {
	await tell(ctx, { say: M.what });
	const was = mode();
	const changed = () => mode() !== was;
	const other = `[data-demo="mode-${was === 'dark' ? 'light' : 'dark'}"]`;
	const who = await step(ctx, { say: M.menu, target: AT.menu, perform: (a) => a.run('toggle-mode'), effect: () => changed() || on(other) });
	if (who === 'user') {
		const press = { target: other, perform: (a: LessonActions) => a.press(other), effect: changed };
		if (was === 'dark') await step(ctx, { say: M.light, ...press });
		else await step(ctx, { say: M.dark, ...press });
	}
	// The press leaves the menu open, over the slides the next line is about.
	if (on(AT.sheetBack)) await step(ctx, { say: M.back, target: AT.sheetBack, perform: (a) => a.press(AT.sheetBack), effect: () => !on(AT.sheetBack) });
	else ctx.actions.menu(false);
	await showSlide(ctx);
	if (env.ownMode()) await tell(ctx, { say: M.owns, circle: SEL.preview });
	else await tell(ctx, { say: M.follows, circle: SEL.preview });
	await tell(ctx, { say: M.deck });
});

export const POLISH = {
	coach,
	'fix-all': fixAll,
	reshape,
	'light-dark': lightDark,
} as const satisfies Record<string, LessonBuild>;
