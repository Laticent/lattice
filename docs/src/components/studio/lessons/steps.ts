// LESSON STEPS — the helpers every lesson here is written from, on top of the kit's `tell` and `yourTurn`.
//
// A LESSON ENDS IN ONE OF TWO WAYS: every step happened, or it says why it stops. The kit's helpers give up quietly (a
// control that is not on screen, a panel that never opened), and a lesson that returned there was marked done and
// announced "Lesson done". Here the same case throws, Vetrina ends the run with `error`, and the host marks nothing. So a
// lesson whose control was renamed or moved fails lessons-every-device.spec.ts, and a person is told the truth.
// Design record: engineering/decisions/2026-10-05-studio-lessons.md §Every device.

import { readBreakpoint, readLandscapePhone } from '@/lib/use-breakpoint';
import { loadSettings } from '../studio-store';
import { type Aim, aim, tell as kitTell, type LessonActions, type LessonBuild, type LessonCtx, type LessonEnv, letThem, SEL, settle, yourTurn } from './lesson-kit';
import { SHARED_LINES } from './lines';

const S = SHARED_LINES;

type Tell = Parameters<typeof kitTell>[1];
type Turn = Parameters<typeof yourTurn>[1];

/** Thrown to end a lesson that did not finish. Nothing catches it here: the runner turns it into the `error` ending. */
export class LessonStopped extends Error {}

/** How long a person gets to turn a phone upright. */
const TURN_PHONE_MS = 20_000;

/** Controls the kit's `SEL` does not name. */
export const AT = {
	menu: '[data-demo="menu"]',
	composeMode: '[aria-label="Compose — rich editor"]',
	sourceMode: '[aria-label="Markdown source"]',
	previewPane: '[data-demo="pane-preview"]',
	editThisSlide: '[aria-label="Edit this slide"]',
	expandEditor: '[aria-label="Expand editor"]',
	moreEditor: '[aria-label="More editor actions"]',
	craft: '[aria-label="Craft — every panel"]',
	deckSettings: '[aria-label="Slide & deck"]',
	slideScope: '[aria-label="Slide scope"]',
	deckScope: '[aria-label="Deck scope"]',
	/** The start grid's way into the gallery, on a blank deck in Compose. */
	browseAll: '[data-empty-start] > button',
	/** The gallery's cards, all of them. */
	cards: '[data-demo="picker-cards"]',
	/** A phone's sheets cover the slide, and this is their way back to it. */
	sheetBack: '[role="dialog"] button[aria-label^="Back to"]',
} as const satisfies Record<string, Aim>;

export const phone = (): boolean => readBreakpoint() === 'mobile';
export const tablet = (): boolean => readBreakpoint() === 'tablet';
export const composing = (): boolean => loadSettings().editMode === 'compose';

export const element = (target: Aim): HTMLElement | null => {
	const t = aim(target);
	const el = typeof t === 'function' ? t() : t;
	return el instanceof HTMLElement ? el : null;
};
export const on = (target: Aim): boolean => element(target) != null;

/** The first usable element matching `selector` that is called `name`: its label when it has one, otherwise its text (a
 *  menu row's shortcut may follow the name). */
export function named(selector: string, name: string): () => HTMLElement | null {
	return () => {
		for (const el of document.querySelectorAll<HTMLElement>(selector)) if ((el.getAttribute('aria-label') ?? el.textContent ?? '').trim().startsWith(name) && shown(el)) return el;
		return null;
	};
}

function shown(el: HTMLElement): boolean {
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.height > 0 && !el.closest('[inert], [aria-hidden="true"]');
}

/** A line, then the end: the lesson did not finish, and the person knows why. */
export async function stopHere(ctx: LessonCtx, beat: Tell): Promise<never> {
	await kitTell(ctx, beat);
	throw new LessonStopped();
}

/** A slide with a few looks, for a lesson that needs a slide and finds a blank deck. */
const SAMPLE_SLIDE = '<!-- @meta{title} -->\n\n# Your first idea\n\nOne line that says why it matters.';

/** This lesson needs a slide. On a blank deck it brings one, and says so. */
export async function needsSlide(ctx: LessonCtx, env: LessonEnv): Promise<void> {
	if (!env.blank()) return;
	await tell(ctx, { say: S.blank, act: (a) => a.appendSlide(SAMPLE_SLIDE) });
	await settle(ctx, () => !env.blank());
}

async function lost(ctx: LessonCtx, target: Aim, what: string): Promise<never> {
	console.warn(`lesson: ${what}: ${typeof target === 'function' ? 'a control found by name' : JSON.stringify(target)}`);
	return stopHere(ctx, { say: S.stuck });
}

/** A phone on its side is a read-only slide with no controls (`useLandscapePhone`), so every lesson needs it upright. */
async function upright(ctx: LessonCtx): Promise<void> {
	if (!readLandscapePhone()) return;
	await kitTell(ctx, { say: S.upright });
	if (!(await settle(ctx, () => !readLandscapePhone(), TURN_PHONE_MS))) throw new LessonStopped();
}

/** Say a line, then make sure the phone is still upright: what comes next is chosen from the controls on screen, and a
 *  phone turned in the middle of a line has the width of a tablet and none of its controls. */
export async function tell(ctx: LessonCtx, beat: Tell): Promise<void> {
	await kitTell(ctx, beat);
	await upright(ctx);
}

/** Write a lesson: its steps, run only on a screen that has the controls. */
export const lesson =
	(play: (ctx: LessonCtx, env: LessonEnv) => Promise<void>): LessonBuild =>
	(env) =>
	async (ctx) => {
		await upright(ctx);
		await play(ctx, env);
	};

/** Wait for a control, and bring it into view when a scroll area hides it. Ends the lesson when it never appears. */
export async function find(ctx: LessonCtx, target: Aim): Promise<void> {
	await upright(ctx);
	if (!(await settle(ctx, () => on(target), 8000))) await lost(ctx, target, 'no such control on this screen');
	const el = element(target);
	if (!el) return;
	const r = el.getBoundingClientRect();
	const hit = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
	if (!hit || !el.contains(hit)) el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
}

/** A turn whose result is checked. `effect` is what must be true after it, whoever did it. */
export type Step = Omit<Turn, 'missing' | 'perform' | 'done'> & { perform: NonNullable<Turn['perform']>; effect: () => boolean };

/** Point at a control, let the person use it or do it for them, and check that it did its job. */
export async function step(ctx: LessonCtx, beat: Step): Promise<'user' | 'lesson'> {
	await find(ctx, beat.target);
	const who = await yourTurn(ctx, { ...beat, done: beat.effect });
	if (!(await settle(ctx, beat.effect, 8000))) await lost(ctx, beat.target, 'the press changed nothing');
	return who === 'user' ? 'user' : 'lesson';
}

const editorShown = (): boolean => on(SEL.editor);

/** Get the text on screen, by the control this screen has for it. */
export async function openEditor(ctx: LessonCtx): Promise<void> {
	if (editorShown()) return;
	const press = (target: Aim) => ({ target, perform: (a: LessonActions) => a.press(target), effect: editorShown });
	if (phone()) {
		if (composing()) await step(ctx, { say: S.openCompose, ...press(AT.composeMode) });
		else await step(ctx, { say: S.openSource, ...press(AT.sourceMode) });
	} else if (on(AT.editThisSlide)) await step(ctx, { say: S.editSlide, ...press(AT.editThisSlide) });
	else await step(ctx, { say: S.expandEditor, ...press(AT.expandEditor) });
}

/** On a phone the slide and the text take turns; everywhere else the slide is already there. `allow`: what they may still
 *  use before they press Preview. */
export async function showSlide(ctx: LessonCtx, allow?: readonly Aim[]): Promise<void> {
	if (on(SEL.preview)) return;
	await step(ctx, { say: S.openPreview, target: AT.previewPane, allow, perform: (a) => a.press(AT.previewPane), effect: () => on(SEL.preview) });
}

/** Let the person press and type in the editor, until `stop`. */
export const letThemType = (ctx: LessonCtx) =>
	letThem(ctx, (e) => {
		const at = e.type === 'keydown' ? document.activeElement : e.target;
		return at instanceof Node && !!document.querySelector(SEL.editor)?.contains(at);
	});

/** The editor's text as it stands, to tell a change from a press. */
export const editorText = (): string => document.querySelector(`${SEL.editor} [contenteditable="true"]`)?.textContent ?? '';
