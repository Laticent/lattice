// The TOUR TOOLKIT — the shared, responsive plumbing every "Show Me" tour composes from.
//
// The Studio has three arrangements, and a tour is written for each (`TourScreen`): a desktop keeps its panels on the
// bar at the left, a tablet keeps them in the ☰ menu, and a phone splits them between the bar at the top and the menu.
// Every panel a tour opens goes through `panel()` and `close`, so each one opens, is explained, and closes before the next.
//
// `first-look` types a deck with these physics:
//   • Desktop / tablet show editor + preview SIDE BY SIDE — type on the left, watch it render on
//     the right, in one beat.
//   • A phone (≤699px) shows ONE swappable pane — so a "build a slide" beat becomes THREE beats:
//     tap Edit → type → tap Preview → reveal.
// The responsive branch lives HERE, in `revealSlide`, so a tour just says "reveal slide k with this
// teach line and this reveal line." Everything is authored to
// the Teaching Beat (`read: true` + a caption sized by `readMs`) so a human has time to digest.
//
// Selectors resolve ROOT-scoped (Vetrina default). The New-Deck item is portalled to <body>, so it
// needs a whole-document thunk.

import { type RunContext, type Step, storyboard, type Walkthrough } from '../../../lib/vetrina/index.js';
import type { StudioActions } from '../studio-actions';

/** `when` is asked as the beat comes up: false skips it, words and all, so a tour never describes what is not there. */
export type TourStep = Step<StudioActions> & { when?: () => boolean };
/** The arrangement of the Studio a run is written for, and whether the visitor has a finger or a keyboard. */
export type TourScreen = { screen: 'phone' | 'tablet' | 'desktop'; touch: boolean };
export type TourBuild = (on: TourScreen) => Walkthrough<StudioActions>;

// ── Canonical slide sources (authored to the shipped layout contracts) ──────────────────────
export const SLIDE = {
	title: '<!-- @meta{title} -->\n\n# Q4 Board Update\n\n`Board · Q4 2026`\n\nGrowth held; spend stayed disciplined.',
	bigNumber: '<!-- @meta{big-number} -->\n\n`Net Revenue Retention`\n\n- 127%\n  - Expansion outran churn every month this quarter.',
	radar:
		'<!-- @meta{radar} -->\n\n`[{Scale, 0..10}]`\n\n## Where the platform bet is paying off.\n\n- This quarter\n  - Coverage `8`\n  - Reliability `9`\n  - Velocity `7`\n  - Cost control `8`\n  - Sentiment `9`\n- A year ago\n  - Coverage `5`\n  - Reliability `6`\n  - Velocity `4`\n  - Cost control `6`\n  - Sentiment `5`',
} as const;

const SEP = '\n\n---\n\n';
/** The cumulative source after the first `k` of `slides` have been typed. */
export const upTo = (slides: string[], k: number): string => slides.slice(0, k).join(SEP);

// ── Selectors ──────────────────────────────────────────────────────────────────────────────────
export const SEL = {
	editor: '#studio-pane-editor',
	preview: '#studio-pane-preview',
	rail: 'nav[aria-label="Slide navigator"]',
	paneEdit: '[data-demo="pane-edit"]',
	panePreview: '[data-demo="pane-preview"]',
	deckSwitcher: '[data-demo="deck-switcher"]',
} as const;
/** The New Deck item lives in a Radix menu portalled to <body> — a whole-document thunk. */
export const newDeckItem = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-demo="new-deck"]');

// ── Readiness gates (parent-DOM; the same signals the e2e trusts) ───────────────────────────────
/** True once the deck has PARSED into ≥ `k` slides — the desktop rail shows one button per slide. */
/** The deck has `k` slides, read from whichever navigator is showing: the pills, or the slide map that replaces them
 *  where it sits beside the slide. The map mounts a window of tiles, so its count is its highest tile's number. */
export const railReady = (k: number) => (): boolean => {
	if (document.querySelectorAll(`${SEL.rail} button`).length >= k) return true;
	let last = 0;
	for (const b of document.querySelectorAll<HTMLElement>('[data-map-rail] button[data-unit]')) last = Math.max(last, Number(b.dataset.unit) + 1);
	return last >= k;
};
/** True once the editor's content node is live (both mobile panes stay mounted, so effectively
 *  always true — a cheap guard kept in case the layout ever reverts to conditional).
 *
 *  EITHER editor, because `editMode` picks which one is mounted and no tour changes it: an author
 *  who switched to Compose and then started a tour was gating every typing beat on a CodeMirror
 *  node that mode does not render. That is not a no-op — an unmet `until` spins to `holdUntil`'s
 *  timeout and advances with a warning, so each beat of a phone tour cost ~15 seconds of nothing.
 *  `#studio-pane-editor` wraps both editors, so `SEL.editor` already resolves in either mode; only
 *  this predicate was shaped for one of them. */
export const editorMounted = (): boolean => !!document.querySelector(`${SEL.editor} .cm-content, ${SEL.editor} .cs-host .ProseMirror`);
/** True once the live preview (a SAME-ORIGIN srcdoc frame) has PAINTED a slide. */
export const previewPainted = (): boolean => {
	const doc = document.querySelector<HTMLIFrameElement>('[aria-label="Live deck preview"] iframe')?.contentDocument;
	const slide = doc?.querySelector('.feybon');
	return !!slide && (slide.textContent ?? '').trim().length > 0;
};
/** True once the phone preview is DISPLAYING slide `k` (its "Slide N / M" header) AND has painted. */
export const previewShowsSlide = (k: number) => (): boolean => {
	const m = document.querySelector(SEL.preview)?.textContent?.match(/Slide\s+(\d+)\s*\/\s*(\d+)/);
	return !!m && Number(m[1]) === k && previewPainted();
};

// ── Lookups the course's tours share ───────────────────────────────────────────────────────────
// A tour points at the REAL control, so these find it the way a person would: by its accessible name
// or its words. Each returns null when the control is not on screen. Vetrina then leaves the cursor where it was and
// still says the line, so a beat whose control can be missing carries a `when`.
/** The first element a selector names, as a lookup a beat can hold (resolved when the beat runs). */
export const q = (sel: string) => (): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const shown = (el: Element): boolean => el.getBoundingClientRect().width > 0;
/** The visible control a selector names: the phone bar, the bar on the left and the header share names, and only one shows. */
export const visible = (sel: string) => (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>(sel)].find(shown) ?? null;
/** A visible button whose whole text is `label` ("Rehearse", "Share"). */
export const buttonLabeled = (label: string) => (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('button')].find((b) => shown(b) && b.textContent?.trim() === label) ?? null;
/** A visible button whose text STARTS with `text` — the Share sheet's rows read "PDFOne slide per page…". */
export const buttonStarting = (text: string) => (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('button')].find((b) => shown(b) && (b.textContent ?? '').trim().startsWith(text)) ?? null;

// ── Panels and the ☰ menu ──────────────────────────────────────────────────────────────────────
const MENU = '[data-demo="menu"]';
/** The open ☰: the phone's drawer or the dropdown, and a row in it by its words. */
const menuRoot = (): HTMLElement | null => visible('[role="menu"]')() ?? [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => shown(d) && d.querySelector('h2')?.textContent?.trim() === 'Menu') ?? null;
export const menuRow = (label: string) => (): HTMLElement | null =>
	[...(menuRoot()?.querySelectorAll<HTMLElement>('button, [role="menuitem"], [role="menuitemradio"]') ?? [])].find((b) => shown(b) && (b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '').startsWith(label)) ?? null;
/** The heading of an open panel, docked or in a sheet. */
export const panelTitle = (title: string | RegExp) => (): HTMLElement | null =>
	[...document.querySelectorAll<HTMLElement>('h2')].find((h) => shown(h) && (typeof title === 'string' ? h.textContent?.trim() === title : title.test(h.textContent ?? ''))) ?? null;
const sheetOpen = (): boolean => !!visible('[role="dialog"], [role="menu"]')();

/** Open the ☰ menu, as a press on it does. Silent: the line belongs to the row pressed next. */
export const openMenu: TourStep = { point: visible(MENU), click: true, act: (a) => a.setMenu(true), until: () => menuRow('Settings')() !== null, settle: 300 };
/** Close whatever a tour opened, and wait until it has left the screen. */
export const close: TourStep = { instant: true, act: (a) => a.closeAll(), until: () => !sheetOpen(), settle: 300 };
/** The panel is open and has stopped sliding in: a stroke drawn sooner ends where its title was, off the screen. A slide can be
 *  due and not yet running, so the title must also be on screen, and in the same place as when last asked. */
export const arrived = (title: string | RegExp) => {
	let last = '';
	return (): boolean => {
		const el = panelTitle(title)();
		const { left, top, right, bottom } = el?.getBoundingClientRect() ?? new DOMRect();
		const now = el ? `${left} ${top}` : '';
		const still = now !== '' && now === last;
		last = now;
		const inside = left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
		return still && inside && !(el?.closest('[role="dialog"]')?.getAnimations() ?? []).some((a) => a.playState === 'running');
	};
};
/** The words of a panel's title. Its box can run the width of the header, and a stroke under that would leave the cursor far from them. */
export const titleWords = (title: string | RegExp) => () => {
	const el = panelTitle(title)();
	if (!el) return null;
	const words = document.createRange();
	words.selectNodeContents(el);
	return {
		getBoundingClientRect: () => {
			const box = el.getBoundingClientRect();
			const r = words.getBoundingClientRect();
			// A title cut short with an ellipsis still measures its full length.
			return new DOMRect(r.left, r.top, Math.min(r.right, box.right) - r.left, r.height);
		},
	};
};
/** How long a panel stays once its title is underlined, so one that opened late on a slow phone is still seen. */
const SEEN_MS = 1800;
/** Press a panel's own button on the word that names it, then underline the panel's title, and rest
 *  beside it, while the line explains it. Left
 *  out when its button is not there: a tablet turned on its side mid-tour has other rows in its menu. */
export const panel = (say: string, door: () => HTMLElement | null, at: string, title: string): TourStep => ({ say, when: () => door() !== null, point: door, click: true, at, act: (a) => a.press(door), until: arrived(title), gesture: { kind: 'underline', target: titleWords(title) }, settle: SEEN_MS });
/** A beat about a control the header drops on the narrowest tablets (under 768 px), where its row in the ☰ stands in for it. */
export const reach = (find: () => HTMLElement | null, row: string, step: TourStep): TourStep[] => [
	{ ...openMenu, when: () => find() === null },
	{ ...step, point: () => find() ?? menuRow(row)() },
	{ instant: true, when: () => menuRoot() !== null, act: (a) => a.setMenu(false), until: () => menuRoot() === null, settle: 300 },
];

const mkType = (target: string, text: string, cadence: number): TourStep['type'] => ({ target, text, cadence });

// ── Beat builders — every taught beat is a Teaching Beat (read the caption, then act) ────────────

/** A pure narration beat: show a line, draw the eye to it, dwell to read. No action — used for
 *  a scenario opener or a chapter card. `hold` adds a LAND pause after the read dwell. */
export function teachBeat(say: string, hold = 0): TourStep {
	return { say, read: true, settle: hold };
}

/** Open the deck menu and mint the real, persisted "My First Deck" (deduped, blanked). On a phone
 *  it lands on Preview so the fresh editor mints blank on the first swap. Two beats: open, create. */
export function newDeck(mobile: boolean, opener: string, creator: string): TourStep[] {
	return [
		{ say: opener, read: true, point: SEL.deckSwitcher, click: true, act: (a) => a.openDeckMenu(true), settle: 500 },
		{
			say: creator,
			read: true,
			point: newDeckItem,
			click: true,
			act: (a) => {
				a.createFirstDeck();
				a.openDeckMenu(false);
				if (mobile) a.setMobilePane('preview');
			},
			settle: 700,
		},
	];
}

/** Reveal slide `k` of `slides`, responsively. DESKTOP: read the teach line, type on the left,
 *  wait for the parse, circle the render. PHONE: read the teach line while tapping to Edit, type,
 *  then read the reveal line while tapping to Preview, wait for slide `k` to paint, linger. */
export function revealSlide(
	mobile: boolean,
	slides: string[],
	k: number,
	opts: { teach: string; reveal: string; cadence?: number; wow?: boolean; land?: number },
): TourStep[] {
	const cadence = opts.cadence ?? (mobile ? 9 : 8);
	const src = upTo(slides, k);
	const wow = opts.wow ? { circle: SEL.preview } : {};
	if (mobile) {
		return [
			{ say: opts.teach, read: true, point: SEL.paneEdit, click: true, act: (a) => a.setMobilePane('edit'), until: editorMounted, settle: 250 },
			{ point: SEL.editor, type: mkType(SEL.editor, src, cadence), settle: 300 },
			// Reveal: swap to Preview AND navigate to the slide just typed. The controlled setSource
			// path resets the active slide to 1, so without this the preview would stay on slide 1 —
			// the viewer would never see the new slide, and `previewShowsSlide(k)` would spin to its
			// timeout. gotoSlide(k-1) shows slide k and resolves the gate at once. The reveal caption
			// rides the `land` linger (no separate read-dwell — one read per slide, on the teach line).
			{ say: opts.reveal, point: SEL.panePreview, click: true, act: (a) => { a.setMobilePane('preview'); a.gotoSlide(k - 1); }, until: previewShowsSlide(k), settle: opts.land ?? 1500, ...wow },
		];
	}
	return [
		{ say: opts.teach, read: true, point: SEL.editor, click: true, settle: 200 },
		{ type: mkType(SEL.editor, src, cadence), until: railReady(k), settle: 300 },
		// Typing leaves the preview on the slide it was on, so turn it to the new one before saying what it shows.
		{ say: opts.reveal, point: SEL.preview, act: (a) => a.gotoSlide(k - 1), until: previewShowsSlide(k), settle: opts.land ?? 1500, ...wow },
	];
}

/** Land the tour on the finished preview with a closing line. */
export function landing(mobile: boolean, say: string): TourStep[] {
	return [
		{
			say,
			read: true,
			point: mobile ? SEL.panePreview : SEL.preview,
			click: mobile,
			act: mobile ? (a) => a.setMobilePane('preview') : undefined,
			circle: SEL.preview,
			settle: 2600,
		},
	];
}

const resolved = (point: TourStep['point']): HTMLElement | null => {
	const el = typeof point === 'string' ? document.querySelector(point) : typeof point === 'function' ? point() : null;
	return el instanceof HTMLElement ? el : null;
};
/** Compile a tour's steps into a Walkthrough. A step is left out when its `when` says so, and the caption bar goes to
 *  the edge away from what the line is about: first the control the cursor goes to, then, once the panel it opens is
 *  up, what gets ringed in it. A line about nothing on screen puts the bar back at the bottom. */
export const toWalkthrough = (steps: TourStep[]): Walkthrough<StudioActions> => {
	let clear: StudioActions['clearCaption'] = () => {};
	const beats = steps.map((step) => {
		const { until, circle } = step;
		const beat: TourStep = until && circle != null
			? { ...step, until: (...args) => {
					const up = until(...args);
					if (up) clear(resolved(circle));
					return up;
				} }
			: step;
		return { step, play: storyboard<StudioActions>('', [beat]) };
	});
	return async (ctx: RunContext<StudioActions>) => {
		clear = (target) => ctx.actions.clearCaption(target);
		for (const { step, play } of beats) {
			if (ctx.signal.aborted) return;
			if (step.when && !step.when()) continue;
			if (step.point != null || step.say) clear(resolved(step.point));
			await play(ctx);
		}
	};
};
