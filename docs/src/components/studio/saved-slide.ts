// THE SAVED SLIDE: the slide a returning author left on, painted before the Studio's code loads (#3644).
//
// The Studio's startup draws its shell first (studio.astro: the chrome and a Nacre placeholder at the preview box's
// stored rect), then loads about 750 KB of app code, then the slide engine, then renders. The author waits a second for a
// slide they have already seen. This module keeps a COPY of that slide (its markup and only the style rules it uses)
// in localStorage, and the shell paints it in its own placeholder box: shell first, nothing moves, the slide fades in
// over the placeholder as soon as it is ready, and the live slide fades in over the copy when the engine has rendered.
// Measured on desktop Chromium: the correct slide fully in at about 0.6 s, against 1.0 s without it.
//
// A FIRST VISIT has nothing in localStorage, so the build makes its copy (scripts/bake-studio-first-slide.mjs) and the page
// head fetches it (engineering/decisions/2026-12-27-studio-first-visit-slide.md). The painting and the hand-over are the same.
//
// THE OWNER'S RULE (2026-12-01, engineering/decisions/2026-12-01-studio-saved-slide-first.md): the shell appears
// first, nothing moves, and everything is revealed as it is ready with a slight fade. It replaces the July rule
// "only one picture in the slide box" (2026-07-21-studio-preview-one-skeleton.md) with a narrower one: only one
// picture in the slide box AT A TIME, and only in the box the live slide will use. The copy therefore lives INSIDE
// the shell's `#ssr-slidebox`, so every guard the shell already has covers it: StudioShell dismisses the shell (and
// the copy with it) once the live slide has faded in over the app's own Nacre, when the shell's box and the app's box
// disagree (a collapsed pane, another posture), when the preview shows its failure card, and at a 60 s backstop (8 s without a
// copy).
//
// THREE PARTS:
//   paintSavedSlide   runs in the page head, before any module: takes the stored record, or the build's on a first
//                     visit, paints it, fades it in. It is
//                     serialized into studio.astro with toString(), so it closes over nothing.
//   saveSavedSlide    runs in the Studio after a slide is shown: copies the live frame and trims its stylesheet in
//                     small idle slices (trimming the 1.4 MB preview sheet takes 80-100 ms on desktop in one go).
//   dropStaleSavedSlide  runs in the Studio once the deck is loaded: fades the copy out if the deck changed since
//                     it was saved (another tab, another device), so an old slide never stays up.

import { sanitizeStyleText } from '../../../../lib/core/sanitize-style-text.mjs';
import { showCss } from '../../../../lib/runtime/glow-apply.mjs';
import { SAVED_SLIDE_KEY, SAVED_SLIDE_MAX, type SavedSlide } from './saved-slide-core';

export * from './saved-slide-core';

declare global {
	interface Window {
		/** The build's copy of the first slide, fetched by studio.astro's head on a first visit. */
		__studioFirstSlide?: Promise<SavedSlide | null>;
	}
}

// Pseudo-classes that depend on interaction or state the copy never has, and pseudo-elements, which querySelector
// cannot match: removed before a selector is tested, so a rule like `a:hover` is kept when `a` is on the slide.
// Structural ones (:is, :where, :not, :has, :nth-child) stay: querySelector understands them, and dropping them would
// keep rules the slide does not use.
const DYNAMIC = /::[a-zA-Z-]+(\([^()]*\))?|:(hover|focus|focus-visible|focus-within|active|visited|target|checked|disabled|enabled|placeholder-shown|autofill|user-invalid|open|popover-open|modal|fullscreen|before|after|first-line|first-letter)(?![\w-])/g;

/** The selector querySelector should test for `selector`, after removing what a static copy can never match. */
export function testableSelector(selector: string): string {
	return (
		selector
			.replace(DYNAMIC, '')
			// A compound emptied by the removal (`a > :hover`, `::before`) becomes `*`. Only where it is truly empty:
			// a relative selector such as `:has(+ h1)` must keep its meaning.
			.replace(/(^|[,(>+~])(\s*)(?=[,)]|$)/g, '$1$2*')
			.replace(/([>+~])(\s*)(?=[>+~])/g, '$1$2*')
	);
}

// A state pseudo-class inside :not() cannot be removed: `:not(:disabled)` would become `:not(*)`, which matches
// nothing, and the rule would be dropped although the static copy, which has no state, matches it.
const STATE_IN_NOT = /:not\([^()]*:(hover|focus|focus-visible|focus-within|active|visited|target|checked|disabled|enabled|placeholder-shown|autofill|user-invalid|open|popover-open|modal|fullscreen)(?![\w-])/;

/** Whether a style rule can apply to `doc`. A selector querySelector cannot parse is kept: losing a rule is worse. */
export function ruleApplies(doc: Document, selector: string): boolean {
	if (STATE_IN_NOT.test(selector)) return true;
	try {
		return !!doc.querySelector(testableSelector(selector));
	} catch {
		return true;
	}
}

// How the engine writes the arm of a layout's rule. The class after it is a layout or a modifier.
const SECTION_ARM = 'article.feybon > section.';

/** What decides whether an arm can match a slide: whether it holds panes, and the classes of its sections. */
export type SlideFacts = { paned: boolean; classes: Set<string> };
export const slideFacts = (doc: Document): SlideFacts => ({
	paned: doc.querySelector('fey-pane') !== null,
	classes: new Set(Array.from(doc.querySelectorAll('section')).flatMap((el) => Array.from(el.classList))),
});

const inName = (selector: string, at: number) => /[\w-]/.test(selector.charAt(at));
const paneAt = (selector: string, at: number) => selector.startsWith('fey-pane', at) && !inName(selector, at + 8);

/** Whether the start of the arm at `from` rules it out: it asks for a pane, or for a section class, the slide does not have. */
function ruledOut(selector: string, from: number, slide: SlideFacts): boolean {
	if (!slide.paned && paneAt(selector, from)) return true;
	if (!selector.startsWith(SECTION_ARM, from)) return false;
	const start = from + SECTION_ARM.length;
	let end = start;
	while (inName(selector, end)) end++;
	// A letter outside ASCII continues the name: leave that arm to querySelector.
	return !(selector.charCodeAt(end) > 127) && !slide.classes.has(selector.slice(start, end));
}

/** Calls `visit` for each comma and space of `selector` outside strings and brackets. False when the brackets do not balance. */
function eachGap(selector: string, visit: (at: number) => void): boolean {
	let depth = 0;
	for (let i = 0; i < selector.length; i++) {
		const c = selector[i];
		if (c === '"') {
			const close = selector.indexOf('"', i + 1);
			if (close < 0) return false;
			i = close;
		} else if (c === '(' || c === '[') depth++;
		else if (c === ')' || c === ']') depth--;
		else if (depth === 0 && (c === ',' || c === ' ')) visit(i);
	}
	return depth === 0;
}

/**
 * `selector` without the arms that cannot match the slide: those for a layout it does not use, and those for a pane when it has
 * none. Empty when no arm is left. The preview's sheet writes most rules twice, for a slide and for a pane (lib/core/pane-css.js),
 * and asking querySelector about every arm took the page 1.7 times as long. This reads `selectorText`, which the browser writes
 * in one form (no comments, double quotes, arms joined by `, `), so it needs no CSS tokenizer; that cost more than it saved. A
 * selector with an escape is left whole.
 */
export function possibleArms(selector: string, slide: SlideFacts): string {
	if (selector.includes('\\')) return selector;
	const kept: string[] = [];
	let from = 0;
	let out = ruledOut(selector, 0, slide);
	const balanced = eachGap(selector, (at) => {
		if (selector[at] === ' ') {
			if (!slide.paned && paneAt(selector, at + 1)) out = true;
			return;
		}
		if (!out) kept.push(selector.slice(from, at));
		from = selector[at + 1] === ' ' ? at + 2 : at + 1;
		out = ruledOut(selector, from, slide);
	});
	if (!balanced) return selector; // not a list this can read: querySelector decides
	if (!out) kept.push(selector.slice(from));
	return kept.join(', ');
}

// Where a slide can hold a `blob:` URL it would load: an element attribute, asked of the copy once a baked glow is dropped (the frame's own
// Content-Security-Policy meta also NAMES `blob:`, as an allowed source, and must not count).
const SESSION_URL_SELECTOR = '[src*="blob:"], [srcset*="blob:"], [poster*="blob:"], [style*="blob:"], a[href*="blob:"], image[href*="blob:"], use[href*="blob:"]';

type Yield = () => Promise<void>;

/** The sheets whose rules the copy must carry: linked and adopted ones. Inline <style> elements stay in the markup. */
export function linkedSheets(doc: Document): CSSStyleSheet[] {
	const adopted = (doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets ?? [];
	return [...Array.from(doc.styleSheets).filter((sh) => (sh.ownerNode as Element | null)?.tagName !== 'STYLE'), ...adopted];
}

/**
 * The style rules of `doc`'s linked and adopted sheets that can apply to it, as CSS text. Grouping rules (@media,
 * @supports, @layer, @container) keep their prelude and only the rules inside that apply; every other at-rule
 * (@font-face, @page, @property, @keyframes, @layer statements) is kept whole. Inline <style> elements are skipped: they stay
 * in the copied markup. `pause` is awaited every ~400 rules so a caller can yield to input.
 */
export async function trimmedCss(doc: Document, pause: Yield = async () => {}, sheets: CSSStyleSheet[] = linkedSheets(doc)): Promise<string> {
	const out: string[] = [];
	let n = 0;
	const slide = slideFacts(doc);
	const walk = async (rules: CSSRuleList, acc: string[]) => {
		for (let i = 0; i < rules.length; i++) {
			if (++n % 400 === 0) await pause();
			const rule = rules[i] as CSSRule & { selectorText?: string; cssRules?: CSSRuleList };
			if (rule.constructor.name === 'CSSStyleRule' && rule.selectorText !== undefined) {
				// A nested rule takes the weight of its parent's heaviest arm, so a rule that holds one keeps every arm.
				const selector = rule.cssRules?.length ? rule.selectorText : possibleArms(rule.selectorText, slide);
				if (selector && ruleApplies(doc, selector)) acc.push(selector + rule.cssText.slice(rule.selectorText.length));
			} else if (rule.cssRules && rule.selectorText === undefined && rule.constructor.name !== 'CSSKeyframesRule') {
				const inner: string[] = [];
				await walk(rule.cssRules, inner);
				if (inner.length) acc.push(`${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{${inner.join('')}}`);
			} else acc.push(rule.cssText);
		}
	};
	for (const sheet of sheets) {
		let rules: CSSRuleList;
		try {
			rules = sheet.cssRules;
		} catch {
			continue; // a cross-origin sheet: the preview has none, and the copy simply goes without it
		}
		await walk(rules, out);
	}
	return out.join('\n');
}

/** The first opaque background among the slide, its body, its root and the frame's host: the copy's ground. */
function slideBackground(frame: HTMLIFrameElement, doc: Document): string {
	const opaque = (c: string) => !!c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
	for (const el of [doc.querySelector('section'), doc.body, doc.documentElement]) {
		const c = el ? (doc.defaultView ?? window).getComputedStyle(el).backgroundColor : '';
		if (opaque(c)) return c;
	}
	const host = frame.parentElement ? getComputedStyle(frame.parentElement).backgroundColor : '';
	return opaque(host) ? host : '';
}

/** The record for the slide `frame` shows: its markup without scripts or stylesheet links, plus the trimmed CSS. */
export async function captureSavedSlide(frame: HTMLIFrameElement, meta: { deckId: string; slideIndex: number; sig: string }, pause?: Yield): Promise<SavedSlide | null> {
	const doc = frame.contentDocument;
	if (!doc?.documentElement) return null;
	const css = await trimmedCss(doc, pause);
	if (frame.contentDocument !== doc) return null; // the frame was rewritten while the CSS was trimmed
	const root = doc.documentElement.cloneNode(true) as HTMLElement;
	// The trimmed rules take the place of the first stylesheet link, so the cascade order around the frame's own
	// <style> elements is the live frame's. Re-serialized CSS goes through the sanitizer like every <style> sink
	// (HARD RULE #22): a `</style>` inside a string or comment must not end the element.
	const style = doc.createElement('style');
	style.textContent = sanitizeStyleText(css);
	const link = root.querySelector('link[rel="stylesheet"]');
	if (link) link.replaceWith(style);
	else {
		const head = root.querySelector('head');
		(head ?? root).insertBefore(style, head ? head.firstChild : root.firstChild);
	}
	for (const el of Array.from(root.querySelectorAll('script, link[rel="stylesheet"], link[rel="preload"], link[rel="modulepreload"]'))) el.remove();
	// A baked finish glow (lib/runtime/glow-apply.mjs) is a blob URL too, but only a faster picture of the CSS glow: the
	// copy goes back to the CSS glow, which the next visit's live slide also shows until its own bake. Without this, a
	// slide whose bake landed before the save was never saved (the 12-25 nightly's webkit-tablet red).
	for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-glow-baked]'))) showCss(el);
	const html = `<!doctype html>${root.outerHTML}`;
	// A Library photo reaches the slide as a `blob:` URL that dies with this session: the copy would show a broken
	// image, then the live slide would put the photo back in one paint. Such a slide is not saved. (Not the stylesheet
	// links: the shared preview sheet is itself a blob, and the copy carries its rules instead.) Read on the copy, so a
	// baked glow dropped above does not count.
	if (html.length > SAVED_SLIDE_MAX || root.querySelector(SESSION_URL_SELECTOR) || css.includes('blob:')) return null;
	return { v: 1, ...meta, w: Number.parseFloat(frame.style.width) || 1280, h: Number.parseFloat(frame.style.height) || 720, bg: slideBackground(frame, doc), html };
}

/** Stores `record`, or nothing if storage is full or off: the Studio then starts as it did before. */
export function storeSavedSlide(record: SavedSlide, storage: Storage = localStorage): void {
	try {
		storage.setItem(SAVED_SLIDE_KEY, JSON.stringify(record));
	} catch {
		try {
			storage.removeItem(SAVED_SLIDE_KEY);
		} catch {}
	}
}

/** A pause that yields to the browser between slices: an idle callback where there is one, else a task. */
export const idlePause: Yield = () =>
	new Promise((resolve) => {
		const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
		if (idle) idle(() => resolve(), { timeout: 500 });
		else setTimeout(resolve, 0);
	});

/**
 * Save the slide `frame` shows, in idle slices. Returns a cancel (a newer slide supersedes an unfinished save) and
 * `done`, which settles to whether a copy was stored. The
 * frame must be revealed (the engine sets a non-zero opacity only once its slide has painted and scaled). `meta` is
 * what the frame painted, taken when it painted; `stillCurrent` is asked again just before the write, so a slide
 * change, a deck switch, an edit or a Delete Everything during the trim stores nothing.
 */
export function saveSavedSlide(frame: HTMLIFrameElement, meta: { deckId: string; slideIndex: number; sig: string }, stillCurrent: () => boolean = () => true): { cancel: () => void; done: Promise<boolean> } {
	let cancelled = false;
	const pause: Yield = async () => {
		await idlePause();
		if (cancelled) throw new Error('superseded');
	};
	const done = (async () => {
		await pause();
		if (!frame.isConnected || !frame.style.opacity || frame.style.opacity === '0') return false;
		const record = await captureSavedSlide(frame, meta, pause);
		if (!record || cancelled || !stillCurrent()) return false;
		storeSavedSlide(record);
		return true;
	})().catch(() => false);
	return {
		cancel: () => {
			cancelled = true;
		},
		done,
	};
}

/**
 * THE HEAD PART, serialized into studio.astro (so it must close over nothing and use no imports). Paints the saved
 * slide in the shell's slide box when the shell placed that box at the app's own stored rect (`data-ssr-rect`), the
 * record is for the deck and slide the Studio will open, and the address names no other deck or slide. A visitor with no
 * deck of their own gets the build's record instead (`__studioFirstSlide`). The copy fades in over the placeholder once its fonts are ready; it never moves.
 */
export function paintSavedSlide(key: string): void {
	try {
		// Claim the preloaded title font for the page before the slide's frame asks for it. The first slide is what uses it,
		// but Firefox counts no use inside a frame, and warned on every visit that the preload was never used.
		document.fonts?.load('700 1em "Playfair Display"').catch(() => {});
		const root = document.documentElement;
		const box = document.getElementById('ssr-slidebox');
		// The address may open this deck: no hash, no param but `?deck=<id>` (this tab's own deck, studio-store setUrlDeck,
		// never a link to another deck or slide), and a `deck=` that names this deck if it names one.
		const addressOpens = (deckId: string) => {
			const named = new URLSearchParams(location.search).get('deck');
			return !location.hash && !location.search.replace(/(^|[?&])deck=[^&]*/, '').replace(/^[?&]+/, '') && (!named || named === deckId);
		};
		if (!box || !root.hasAttribute('data-ssr-rect')) return;
		const stored = (s: Storage, k: string) => JSON.parse(s.getItem(k) || 'null');
		// The deck this tab boots on: its own (a reload), else the deck last used in any tab (studio-store loadBootDeck).
		const active = stored(sessionStorage, 'feybon-studio-tab-deck') || stored(localStorage, 'feybon-studio-active');
		const paint = (c: SavedSlide) => {
			const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
			const f = document.createElement('iframe');
			f.className = 'ssr-saved-slide';
			f.setAttribute('sandbox', 'allow-same-origin');
			f.setAttribute('aria-hidden', 'true');
			f.tabIndex = -1;
			f.dataset.sig = c.sig;
			f.dataset.slide = String(c.slideIndex);
			f.style.cssText = `position:absolute;left:0;top:0;border:0;z-index:1;transform-origin:0 0;opacity:0;width:${c.w}px;height:${c.h}px;background:${c.bg || 'transparent'};transition:${still ? 'none' : 'opacity .18s ease-out'}`;
			// The box's width comes from the seed's `--sb-w` (an inline custom property), then from the observer's own
			// reading. Never from getBoundingClientRect here: a forced layout while the document is still parsing makes
			// Firefox paint the raw, unstyled DOM (ColorSchemeSeed.astro, #1653).
			const scaleTo = (w: number) => {
				if (w > 0) f.style.transform = `scale(${w / c.w})`;
			};
			// Fade in once the copy's fonts are in. `fonts.ready` read at `load` can resolve before layout has asked for any
			// face, so it is read a frame later, after the copy has been laid out.
			f.addEventListener('load', () =>
				requestAnimationFrame(() => {
					const ready = f.contentDocument?.fonts ? f.contentDocument.fonts.ready : Promise.resolve();
					ready.then(() => requestAnimationFrame(() => {
						if (!root.hasAttribute('data-ssr-saved-slide')) return;
						f.style.opacity = '1';
						root.setAttribute('data-ssr-saved-slide', 'shown'); // studio.astro's failure rules read this
					}));
				}),
			);
			f.srcdoc = c.html;
			box.appendChild(f);
			scaleTo(Number.parseFloat(root.style.getPropertyValue('--sb-w')));
			if (window.ResizeObserver) new ResizeObserver((entries) => scaleTo(entries[0].contentRect.width)).observe(box);
			root.setAttribute('data-ssr-saved-slide', '');
		};
		if (active) {
			const c = stored(localStorage, key);
			if (c && c.v === 1 && c.deckId === active.deckId && c.slideIndex === active.slideIndex && addressOpens(c.deckId)) paint(c);
			return;
		}
		// A FIRST VISIT has no copy of its own, so the head fetches the build's (scripts/bake-studio-first-slide.mjs), which
		// leaves this page's origin and the slide's on-screen width to fill in. Once the app has mounted
		// (`data-handoff`, StudioShell) it owns the box, and a copy still on the wire then stays unpainted.
		window.__studioFirstSlide
			?.then((c) => {
				if (!c || !addressOpens(c.deckId) || !box.isConnected || document.getElementById('studio-ssr-shell')?.dataset.handoff) return;
				const width = Number.parseFloat(root.style.getPropertyValue('--sb-w'));
				if (root.dataset.ssrBp === 'wide') root.dataset.late = '1'; // the editor's file goes before the engine (studio-boot.ts)
				paint({ ...c, html: c.html.replaceAll('%O%', location.origin).replace('%K%', String(100 / width)) });
			})
			.catch(() => {});
	} catch {}
}
