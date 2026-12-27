// THE PILL SHEET — what lets Compose draw a pill the way the slide draws it.
//
// Compose lives in the Studio page, and the page does not carry the deck's CSS: the engine's pill
// rules and the theme's tokens live in the PREVIEW frame's stylesheet. To show the real pill in
// the text instead of its grammar (owner, 2026-10-13), this module copies out of that frame, at
// runtime, exactly two things, so there is no second copy of the pill's look to drift:
//
//   1. every rule whose selector names `.fey-pill`, `.fey-spark`, `.fey-avatar`, `.fey-icon`, `.fey-media` or a video part (`.video-embed`, `-poster`, `-play`, `-provider`, `-aside`)
//      (shape geometry, sizes, the icon slot, a spark's frame, marks and dots, an avatar's tile, an icon's frame, a video's
//      poster, frame, finish, tone and play badge), and
//   2. the current value of every custom property those rules read (`--pill-*`, `--cat-N-pale`,
//      `--text-body`, ...), taken from the first slide's computed style.
//
// Both go into ONE constructable stylesheet adopted by the document. The rules sit inside
// `@scope (.cs-pill-scope)` and the tokens on `.cs-pill-scope` itself, so nothing here can restyle
// Compose's own chrome, which uses some of the same token names with the Studio's values.
//
// Until the sheet is ready (no preview frame yet, a browser without constructable stylesheets or
// `@scope`) `pillSheetReady()` is false and Compose keeps showing the grammar with the tag button,
// which is the pill editor's first form. A missing sheet degrades the picture, never the editor.

import { PENDING_ATTR } from './pill-context';

export const PILL_SCOPE = 'cs-pill-scope';

const VAR = /var\(\s*(--[\w-]+)/g;

/** The class names whose rules Compose copies: the inline objects it draws. */
const OBJECT_CLASSES = ['fey-pill', 'fey-spark', 'fey-avatar', 'fey-icon', 'fey-media', 'video-embed', 'video-poster', 'video-play', 'video-provider', 'video-aside'];

/** The pill properties a layout may set from a pill's context (pill-context.ts `CONTEXT_PROPS`). */
const CONTEXT_PROPERTIES = ['--fey-pill-bg', '--fey-pill-edge', '--fey-pill-ink'];

/** What one pass over a sheet finds: the object rules' text, and the context classes (`collectContextClasses`). */
interface Scan {
	rules: string[];
	classes: string[];
}

/**
 * ONE PASS over a rule list, yielding after every rule so a caller can spread it over several tasks.
 *
 * THE WALK ITSELF IS THE COST. The preview frame's sheet holds about 6,450 rules, and touching each one makes the browser
 * build an object and serialize a selector. Done in one go, twice, with the text of whole `@layer` blocks read on the way,
 * it was about 0.4 s of the freeze a phone had just after the Studio looked ready
 * (engineering/decisions/2026-12-27-studio-phone-ready-freeze.md). So: one pass, the cheapest question first, and `cssText`
 * read only for a rule that is kept.
 */
function* scanRules(rules: CSSRuleList, out: string[], classes: Set<string>, keep: boolean): Generator<void> {
	for (const rule of Array.from(rules)) {
		yield;
		// Duck-typed: the preview frame is another realm, so `instanceof CSSStyleRule` is false for its rules.
		if ('selectorText' in rule) {
			const r = rule as CSSStyleRule;
			const selector = r.selectorText;
			if (keep && OBJECT_CLASSES.some((c) => selector.includes(c))) out.push(r.cssText);
			// A pill's CONTEXT: a rule that names a layout, not the pill, and sets a pill color. Asked by property name, never by
			// `style.cssText`, which serializes every declaration.
			if (selector.includes('section.') && !selector.includes('fey-pill') && CONTEXT_PROPERTIES.some((p) => r.style.getPropertyValue(p) !== ''))
				for (const m of selector.matchAll(/section((?:\.[\w-]+)+)/g)) for (const c of m[1].split('.').filter(Boolean)) classes.add(c);
			continue;
		}
		const inner = (rule as unknown as CSSGroupingRule).cssRules;
		if (!inner) continue;
		// Object rules are kept from `@media`, `@supports` and `@container` (they have a `conditionText`), and from no other
		// at-rule (`@layer`, `@scope`); the context classes are read everywhere.
		const nested: string[] = [];
		yield* scanRules(inner, nested, classes, keep && 'conditionText' in rule);
		if (!nested.length) continue;
		const text = rule.cssText;
		if (/^@(media|supports|container)\b/.test(text)) out.push(`${text.slice(0, text.indexOf('{'))}{${nested.join('\n')}}`);
	}
}

/** What each sheet held when it was last scanned. A frame's `<style>` that changes gets a new sheet object; `size` catches
 *  a rule inserted into the old one. */
const scans = new WeakMap<CSSStyleSheet, Scan & { size: number }>();

function* scanSheet(sheet: CSSStyleSheet): Generator<void, Scan> {
	let rules: CSSRuleList;
	try {
		rules = sheet.cssRules;
	} catch {
		return { rules: [], classes: [] }; // a cross-origin sheet: not ours to read
	}
	const size = rules.length;
	const known = scans.get(sheet);
	if (known?.size === size) return known;
	const out: string[] = [];
	const classes = new Set<string>();
	yield* scanRules(rules, out, classes, true);
	const scan = { rules: out, classes: [...classes], size };
	scans.set(sheet, scan);
	return scan;
}

/** Run a scan to its end now. */
function finish(scan: Generator<void, Scan>): Scan {
	let step = scan.next();
	while (!step.done) step = scan.next();
	return step.value;
}

/** The rules of `sheets` that style a pill, spark, avatar or icon, as CSS text, with their `@media`-style wrappers kept. */
export function collectPillRules(sheets: Iterable<CSSStyleSheet>): string[] {
	return Array.from(sheets).flatMap((s) => finish(scanSheet(s)).rules);
}

/**
 * The classes of the layouts that color a pill from its CONTEXT: every `section.<class>` in a rule that sets a pill
 * color and does not name the pill (a kpi row's `section.kpi … > li { --fey-pill-bg: … }`). A Compose slide with
 * one of these classes shows its pills as a neutral filled chip until the preview has shown it (pill-context.ts).
 */
export function collectContextClasses(sheets: Iterable<CSSStyleSheet>): Set<string> {
	return new Set(Array.from(sheets).flatMap((s) => finish(scanSheet(s)).classes));
}

/** The longest a slice of `warmPillSheet` holds the main thread, in ms. */
const SLICE_MS = 8;

/**
 * Scan the preview frame's sheets in short slices, then call `done`, when `syncPillSheet` has only its cached answer to
 * read. For a caller nobody is waiting on: a Compose pane that is hidden, or a frame that has just reloaded. Calls `done`
 * at once when there is nothing to scan. Returns a cancel.
 */
export function warmPillSheet(done: () => void): () => void {
	let timer = 0;
	let work: Generator<void, Scan> | null = null;
	// Asked again after each sheet: the frame may have reloaded between two slices.
	const next = () => {
		const doc = liveFrame()?.contentDocument;
		return doc && doc.readyState !== 'loading' ? Array.from(doc.styleSheets).find((s) => !isScanned(s)) : undefined;
	};
	const slice = () => {
		const until = performance.now() + SLICE_MS;
		for (;;) {
			if (!work) {
				const sheet = next();
				if (!sheet) return done();
				work = scanSheet(sheet);
			}
			for (let i = 0; i < 32; i++) {
				if (work.next().done) {
					work = null;
					break;
				}
			}
			if (performance.now() >= until) break;
		}
		timer = window.setTimeout(slice, 0);
	};
	// Never in the caller's own task, which is building the editor.
	if (next()) timer = window.setTimeout(slice, 0);
	else done();
	return () => window.clearTimeout(timer);
}

function isScanned(sheet: CSSStyleSheet): boolean {
	try {
		return scans.get(sheet)?.size === sheet.cssRules.length;
	} catch {
		return true; // a cross-origin sheet: nothing to scan
	}
}

/** The neutral filled chip such a pill wears meanwhile: the deck's own tokens, so it reads as a chip in every theme. */
export const PENDING_RULE = `.fey-pill[data-shape][${PENDING_ATTR}]{--fey-pill-bg:var(--bg-alt);--fey-pill-edge:var(--border);--fey-pill-ink:var(--text-body)}`;

let contextClassSet: ReadonlySet<string> = new Set();

/** The classes of the layouts that color pills from context, as of the last sheet built. */
export function contextClasses(): ReadonlySet<string> {
	return contextClassSet;
}

/** The custom properties the pill rules read, in first-use order. */
export function tokenNames(rules: readonly string[]): string[] {
	const seen = new Set<string>();
	for (const r of rules) for (const m of r.matchAll(VAR)) seen.add(m[1]);
	return [...seen];
}

/**
 * The sheet text: tokens on the scope, then the pill rules inside `@scope`.
 *
 * `scheme` is the preview frame's own `color-scheme`. The deck's tokens are `light-dark(a, b)`, a string
 * that is the same in both modes and resolves from the `color-scheme` of the element it is used on. The
 * Studio page themes through `data-mode`, so its own `color-scheme` stays `light` and the pill came out
 * light on a dark deck. Measured on the real Studio with the real mode toggle: the preview's pill was
 * rgb(0, 114, 37) and Compose's rgb(210, 220, 189). Setting the frame's scheme on the scope makes
 * `light-dark()` resolve here exactly as it does in the slide.
 */
export function buildSheetText(rules: readonly string[], tokens: Readonly<Record<string, string>>, scheme = ''): string {
	const decls = Object.entries(tokens)
		.filter(([, v]) => v)
		.map(([k, v]) => `${k}:${v}`);
	if (/^(only )?(light|dark)( (light|dark))?( only)?$|^normal$/.test(scheme)) decls.push(`color-scheme:${scheme}`);
	return `.${PILL_SCOPE}{${decls.join(';')}}\n@scope (.${PILL_SCOPE}){${rules.join('\n')}}`;
}

let adopted: CSSStyleSheet | null = null;
let builtKey = '';

/** The live preview frame: the slide the Studio is on, drawn by the engine. */
export function liveFrame(): HTMLIFrameElement | null {
	return document.querySelector<HTMLIFrameElement>('#studio-preview iframe.live') ?? document.querySelector<HTMLIFrameElement>('iframe.live');
}

/** Is there a pill sheet to draw with? */
export function pillSheetReady(): boolean {
	return adopted !== null;
}

/**
 * Rebuild the sheet from the preview frame if what it was built from has changed. Cheap when it
 * has not (a few reads), so callers can ask often. Returns whether the sheet is ready, and calls
 * `onChange` only when a new sheet was adopted.
 */
export function syncPillSheet(onChange?: () => void): boolean {
	try {
		if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in document)) return false;
		const frame = liveFrame();
		const doc = frame?.contentDocument;
		const win = frame?.contentWindow;
		const section = doc?.querySelector('section');
		if (!doc || !win || !section) return adopted !== null;
		// NOT WHILE THE FRAME IS STILL PARSING. Its tokens are not final yet, and reading its computed style forces a style
		// flush in a document the parser has not finished (measured in Firefox 159: the one parent read in a loading
		// preview frame). The frame's `load` schedules the next sync (ComposeView). Gecko's "Layout was forced before the
		// page was fully loaded" warning has a second trigger in Firefox 159-161: the page's ResizeObservers flushing a frame
		// still parsing its <head> (single-slide-render.ts `srcdoc`).
		if (doc.readyState === 'loading') return adopted !== null;
		const sheets = Array.from(doc.styleSheets);
		const rules = collectPillRules(sheets);
		if (!rules.length) return adopted !== null;
		rules.push(PENDING_RULE);
		const classes = collectContextClasses(sheets);
		const cs = win.getComputedStyle(section);
		const tokens: Record<string, string> = {};
		for (const name of tokenNames(rules)) {
			const v = cs.getPropertyValue(name).trim();
			if (v) tokens[name] = v;
		}
		// The DECK's scheme, not its first slide's: a dark title slide (`section.dark`, a finish that declares dark) turned
		// every object in Compose dark in a light deck, a black mat and a caption unreadable on the page (the card grader,
		// WebKit phone, 2026-12-09). Compose draws objects from every slide at once, so it follows the deck.
		const deckScheme = win.getComputedStyle(section.closest('article') ?? doc.documentElement).colorScheme.trim();
		const text = buildSheetText(rules, tokens, deckScheme);
		// The text IS the key, with the context classes: a theme, mode or engine change alters a token or a rule.
		const key = `${text}\n${[...classes].sort().join(' ')}`;
		if (key === builtKey && adopted) return true;
		contextClassSet = classes;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(text);
		// A browser without `@scope` drops the at-rule silently; adopting what is left would style nothing.
		if (!Array.from(sheet.cssRules).some((r) => r.cssText.startsWith('@scope'))) return adopted !== null;
		document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((s) => s !== adopted), sheet];
		adopted = sheet;
		builtKey = key;
		onChange?.();
		return true;
	} catch {
		return adopted !== null;
	}
}

/** Drop the adopted sheet (a test, or the Studio unmounting). */
export function releasePillSheet(): void {
	if (adopted && typeof document !== 'undefined' && 'adoptedStyleSheets' in document) {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== adopted);
	}
	adopted = null;
	builtKey = '';
	contextClassSet = new Set();
}
