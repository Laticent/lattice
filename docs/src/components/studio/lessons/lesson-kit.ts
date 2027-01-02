// The LESSON KIT — three beat helpers every Studio lesson is written from.
//
// A lesson answers one question ("How do I export a PDF?") in three to six beats, on the deck the
// user already has open. It never resets the Studio the way a tour does: the point is to learn on
// your own work. Design record: engineering/decisions/2026-10-05-studio-lessons.md.
//
// The three helpers:
//   tell     — say a line, point at something, let it be read. Nobody acts.
//   yourTurn — point at a real control and WAIT for the user to use it. If they do, the real control
//              does its real job. If they wait `TURN_MS`, the lesson says so and does it for them,
//              through `perform`. Either way the lesson moves on. This one helper is what makes a
//              lesson both "walk me through" and "show me" without asking the user to pick.
//   settle   — wait until the app is ready for the next beat (a sheet opened, a slide painted).
//
// Honesty is Vetrina's: the cursor is theater, and every real effect comes from an action the host
// supplied. `press` calls the real control's `click()`, which the browser marks as made by code, so Vetrina's
// guard does not mistake it for the user. Any other press pauses the lesson, or during a turn says where to
// press; it never reaches the deck. A lesson ends when it finishes, on Escape, or on Stop.

import { type RunContext, storyboard, type Target, type Walkthrough, waitFor } from '../../../lib/vetrina/index.js';
import type { StudioCommandId } from '../studio-commands';
import { SHARED_LINES } from './lines';

/** What a lesson may do to the Studio. Every member is bound to real state by `use-studio-lesson`. */
export type LessonActions = {
	/** Run a command from the shared action list, exactly as its palette row would. */
	run: (id: StudioCommandId) => void;
	/** Click a real control. A no-op when the target is not on screen. */
	press: (target: Aim) => void;
	/** Apply a deck theme by palette name. */
	setPalette: (name: string) => void;
	/** Add a slide of Markdown after the last slide, and show it. */
	appendSlide: (markdown: string) => void;
	/** Type into a real text field (a search box) as if the user had. A no-op off screen. */
	type: (target: Aim, text: string) => void;
};

/** What a lesson can read about where it is running, fixed when it starts. */
export type LessonEnv = {
	/** True on a phone (≤699px), where the Studio shows one pane at a time. */
	mobile: boolean;
	/** The deck's palette when the lesson started. */
	palette: string;
	/** Every palette a lesson may switch to. */
	palettes: readonly string[];
	/** Does the action list offer this command right now? (Fix all is listed only with something
	 *  to fix.) Read live, so it answers for the moment a beat asks. */
	can: (id: StudioCommandId) => boolean;
};

export type LessonCtx = RunContext<LessonActions>;
export type LessonBuild = (env: LessonEnv) => Walkthrough<LessonActions>;

/** How long a "your turn" beat waits for the user before doing it for them. Long enough to find a
 *  control the cursor is already resting on; short enough that someone who only wants to watch is
 *  not left staring at a still screen. */
export const TURN_MS = 7000;

/** The line a lesson says when the user waited and it does the step itself. */
export const TAKEOVER_LINE: string = SHARED_LINES.takeover;

/** New slide splits in place into Before | After (2026-10-27-slide-structure-strip.md §5). When the learner opened the
 *  split, take them through After; when the lesson did the step itself, the gallery is already open and this is a no-op. */
export async function chooseAfter(ctx: LessonCtx): Promise<void> {
	if (!(await settle(ctx, () => visible(SEL.addAfter)() != null, 600))) return;
	await yourTurn(ctx, { say: SHARED_LINES.after, target: SEL.addAfter, perform: (a) => a.press(SEL.addAfter) });
}

/** Can a person see and press this element? A box is not enough: the pre-paint skeleton keeps an
 *  exact copy of the header (same label, same box) inside an `inert`, `aria-hidden` layer the
 *  browser does not paint. Measured on the real Studio: a lesson aimed at that copy, so the user's
 *  click on the real Present button read as "other input" and ended the lesson. */
function usable(el: HTMLElement): boolean {
	const r = el.getBoundingClientRect();
	if (r.width === 0 || r.height === 0) return false;
	if (el.closest('[inert], [aria-hidden="true"]')) return false;
	return typeof el.checkVisibility === 'function' ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
}

/** First usable element matching the selectors, tried IN ORDER and searched in the whole document.
 *  Whole-document because Radix portals menus and sheets to `<body>`, outside the Studio root.
 *  In order, so a stable `data-demo` anchor wins over a label fallback. First-usable because the
 *  Studio renders some controls more than once and hides the copies a width does not use (the
 *  phone pane bar's Present vs. the header's). */
export function visible(...selectors: string[]): () => HTMLElement | null {
	return () => {
		for (const sel of selectors) {
			for (const el of document.querySelectorAll<HTMLElement>(sel)) if (usable(el)) return el;
		}
		return null;
	};
}

/** A target Vetrina can aim at ANYWHERE in the document. The stage resolves a bare selector inside
 *  the Studio root, which misses every portalled menu and sheet, so a selector becomes a
 *  `visible()` thunk first. */
export function aim(target: Aim): Target {
	if (Array.isArray(target)) return visible(...target);
	return typeof target === 'string' ? visible(target) : (target as Target);
}

function resolve(target: Aim): Element | null {
	const t = aim(target);
	const r = typeof t === 'function' ? t() : t;
	return r instanceof Element ? r : null;
}

/** Where a beat points: a selector, a list of selectors tried in order, or any Vetrina target. */
export type Aim = Target | readonly string[];

/** Keys that move through a menu or a list. */
const MOVE_KEYS = new Set(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const TYPED = 'textarea, [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"]';

/** Did this real event use `el`? A press inside it; Enter or Space with the focus in it; or typing, when the focus is
 *  in a text field there. */
export function aimsAt(el: Element, e: Event): boolean {
	if (e.type !== 'keydown') return e.target instanceof Node && el.contains(e.target);
	const k = e as KeyboardEvent;
	const focus = document.activeElement;
	if (!(focus instanceof Element) || !el.contains(focus)) return false;
	if (focus.closest(TYPED)) return !k.ctrlKey && !k.metaKey && (k.key.length === 1 || k.key === 'Enter' || k.key === 'Process');
	return k.key === 'Enter' || k.key === ' ';
}

/** Is this event a step on the way to `el`: an arrow key in the same menu or list? It reaches the app, and the turn
 *  goes on. Enter does not count: on the way to "New deck" it would choose a different item. */
export function movesToward(el: Element, e: Event): boolean {
	if (e.type !== 'keydown' || !MOVE_KEYS.has((e as KeyboardEvent).key)) return false;
	const focus = document.activeElement;
	return el.closest('[role="menu"], [role="listbox"], [role="tablist"], [role="grid"]')?.contains(focus) ?? false;
}

/** What to call a control when saying where to press: its own words, or its label. Short, or nothing. */
export function nameOf(el: Element): string {
	const shown = (el as HTMLElement).innerText?.trim().replace(/\s+/g, ' ') ?? '';
	const label = (el.getAttribute('aria-label') ?? '').replace(/ — .*$|,.*$/, '').trim();
	const name = shown && shown.length <= 24 ? shown : label;
	return name.length <= 40 ? name : '';
}

/** What a lesson says to a wrong press. */
export const hintFor = (el: Element | null): string => {
	const name = el ? nameOf(el) : '';
	return name ? `Not that one. Press ${name}, where I'm pointing.` : "Not that one. Press where I'm pointing.";
};

/** Say a line and point at something. Nobody acts; the beat holds long enough to read. With `yours` the app is the
 *  user's meanwhile: a line that invites them to write must not keep their typing from the deck. */
export async function tell(ctx: LessonCtx, beat: { say: string; point?: Aim; circle?: Aim; act?: (a: LessonActions) => void; yours?: boolean }): Promise<void> {
	const point = beat.point && resolve(beat.point) ? aim(beat.point) : undefined;
	const circle = beat.circle && resolve(beat.circle) ? aim(beat.circle) : undefined;
	const say = () => storyboard<LessonActions>('', [{ say: beat.say, read: true, point, circle, act: beat.act, settle: 400 }])(ctx);
	await (beat.yours ? ctx.handOver(say) : say());
}

/**
 * Point at a real control and wait for the user to use it; if they wait, do it for them.
 *
 * `keep` leaves the app with the user once they have acted (they started typing), until a `yours` line ends.
 *
 * Resolves to who acted: `'user'` when their own press matched, `'lesson'` when the lesson ran
 * `perform`, and `'nobody'` when nothing happened — the beat has no `perform` (a step the lesson
 * deliberately leaves to the user, like a download), or its control is not on screen and the beat
 * gave no `missing` line.
 *
 * A control that is not on screen skips the wait, because the lesson cannot ask anyone to press
 * what is not there. It performs only when the beat says, in `missing`, what it is doing instead:
 * performing under the beat's own "Click X" line would edit the user's deck while telling them it
 * was their turn. (Found by review: "How do I write a slide?" at the Read stop, where the editor is
 * inert, added a slide to the real deck without a turn.)
 */
export async function yourTurn(
	ctx: LessonCtx,
	beat: { say: string; target: Aim; perform?: (a: LessonActions) => void | Promise<void>; missing?: string; turnMs?: number; keep?: boolean },
): Promise<'user' | 'lesson' | 'nobody'> {
	/** Nothing to press. Do the step only when the beat has words for doing it another way. */
	const withoutIt = async (): Promise<'lesson' | 'nobody'> => {
		if (!beat.perform || !beat.missing) return 'nobody';
		await storyboard<LessonActions>('', [{ say: beat.missing, read: true, act: beat.perform, settle: 300 }])(ctx);
		return 'lesson';
	};
	const el = resolve(beat.target);
	if (!el) return withoutIt();
	const target = aim(beat.target);
	// LISTEN BEFORE POINTING. The caption goes up as the cursor sets off, and a reader who acts on it presses the
	// control while the cursor is still traveling. Armed first, the press resolves the turn whenever it lands.
	//
	// THE TURN'S TIME STARTS WHEN THE CURSOR ARRIVES (`from`), so the travel does not come out of the user's seconds.
	//
	// The control is looked up again for every press: a menu or a strip may redraw it while the user reads.
	const live = () => resolve(beat.target);
	let there: () => void = () => {};
	const arrived = new Promise<void>((r) => {
		there = r;
	});
	const turn = ctx.awaitUser({
		match: (e) => {
			const now = live();
			return !!now && aimsAt(now, e);
		},
		allow: (e) => {
			const now = live();
			return !!now && movesToward(now, e);
		},
		target,
		hint: hintFor(el),
		from: arrived,
		timeout: beat.turnMs ?? TURN_MS,
		onTimeout: 'resume',
		alive: () => live() != null,
		keep: beat.keep,
	});
	turn.catch(() => {}); // an abort rejects both; the theater's rejection is the one that propagates
	await storyboard<LessonActions>('', [{ say: beat.say, point: target }])(ctx);
	there();
	const ev = await turn;
	if (ev.type === 'vetrina:gone') return withoutIt();
	if (ev.type !== 'vetrina:timeout') return 'user';
	if (!beat.perform) return 'nobody';
	await storyboard<LessonActions>('', [{ say: TAKEOVER_LINE, point: target, click: true, act: beat.perform, settle: 300 }])(ctx);
	return 'lesson';
}

/** A gallery card by layout name. The label is `Insert <name> — <summary>`, and a search that
 *  ranks the card below the top result adds a note BEFORE the dash (`Insert bar, 87% as close a
 *  match as the top result — …`), so both shapes are listed. The dash or comma right after the
 *  name is what keeps `bar` from matching `bar-…`. */
export const card = (name: string): readonly string[] => [`[aria-label^="Insert ${name} —"]`, `[aria-label^="Insert ${name},"]`];

/** A tab by its visible name inside a tab list — Radix tabs carry no stable id. */
export function tabNamed(list: string, name: string): () => HTMLElement | null {
	return () => {
		for (const el of document.querySelectorAll<HTMLElement>(`${list} [role="tab"]`)) if (el.textContent?.trim() === name && usable(el)) return el;
		return null;
	};
}

/** Hold until the app is ready for the next beat. Gives up quietly after `timeout` and returns
 *  false, so a slow surface costs a pause rather than a stuck lesson. */
export async function settle(ctx: LessonCtx, ready: () => boolean, timeout = 4000): Promise<boolean> {
	await waitFor(ctx, ready, { timeout });
	try {
		return ready();
	} catch {
		return false;
	}
}

/** Selectors lessons share. `data-demo` anchors are the Studio's stable tour hooks. */
export const SEL = {
	editor: '#studio-pane-editor',
	preview: '#studio-pane-preview',
	deckSwitcher: '[data-demo="deck-switcher"]',
	newDeck: '[data-demo="new-deck"]',
	addSlide: '[aria-label="New slide"]',
	addAfter: '[aria-label="New slide after"]',
	pickerBlank: '[data-demo="picker-blank"]',
	theme: '[data-demo="theme"]',
	present: ['[data-demo="present"]', '[aria-label="Present"]'],
	share: ['[data-demo="share"]', '[aria-label="Share"]'],
	sharePdf: '[data-demo="share-pdf"]',
	pdfDownload: '[data-demo="pdf-download"]',
	sharePptx: '[data-demo="share-pptx"]',
	pptxDownload: '[data-demo="pptx-download"]',
	shareHtml: '[data-demo="share-html"]',
	htmlDownload: '[data-demo="html-download"]',
	pickerSearch: 'input[aria-label="Search slides"]',
	coach: '[aria-label="Toggle Coach"]',
	coachRead: '[data-demo="coach-read"]',
	fixAll: '[aria-label="Fix all issues"]',
	reshape: '[aria-label="Reshape slide"]',
	reshapeTile: '[aria-label^="Reshape to"][aria-pressed="false"]',
	mode: '[data-demo="mode"]',
	slideSettings: '[aria-label="Slide settings"]',
	notesField: '[aria-label="Speaker notes for this slide"]',
} as const satisfies Record<string, Aim>;
